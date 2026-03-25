import * as path from "path";
import * as fs from "fs";
import * as os from "os";
import type { CLIOptions, SnapshotId, ProbeConfig } from "./types.js";
import { ExitCode } from "./types.js";
import { loadConfig, executeProbes } from "./probe-runner.js";
import { saveSnapshot, loadSnapshot, listSnapshots, getLatestSnapshot } from "./snapshot-store.js";
import { generateDriftReport } from "./diff-engine.js";
import { formatOutput } from "./formatter.js";

interface ParsedCommand {
  readonly command: string;
  readonly options: CLIOptions & {
    readonly current?: string;
    readonly output?: string;
  };
}

/**
 * Parse command line arguments into structured command and options.
 * Maps CLI flags to CLIOptions property names (e.g., --config -> configPath).
 * @param args - Raw command line arguments (excluding node and script paths)
 * @returns Parsed command and options
 * @example
 * const { command, options } = parseArgs(['run', '--config', './config.json']);
 */
export function parseArgs(args: readonly string[]): ParsedCommand {
  const [command, ...rest] = args;
  const options: Record<string, string | boolean> = {};
  
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i];
    if (arg === '--help' || arg === '-h') {
      options.help = true;
    } else if (arg.startsWith('--')) {
      const key = arg.slice(2);
      const next = rest[i + 1];
      if (next && !next.startsWith('-')) {
        const mappedKey = key === 'config' ? 'configPath' 
          : key === 'baseline' ? 'baselineSnapshot'
          : key === 'data-dir' ? 'dataDir'
          : key === 'format' ? 'outputFormat'
          : key.replace(/-([a-z])/g, (_, char: string) => char.toUpperCase());
        options[mappedKey] = next;
        i++;
      } else {
        options[key] = true;
      }
    }
  }
  
  return {
    command: command ?? '',
    options: options as unknown as ParsedCommand['options']
  };
}

/**
 * Resolve the data directory for snapshot storage.
 * Defaults to ~/.agent-drift-watch if not specified.
 * @param customPath - Optional custom path from CLI options
 * @returns Absolute path to data directory
 */
export function resolveDataDir(customPath?: string): string {
  const dir = customPath ?? path.join(os.homedir(), ".agent-drift-watch");
  return path.resolve(dir);
}

/**
 * Execute the 'run' command: load config, run probes, save snapshot.
 * @param options - Parsed CLI options
 * @param dataDir - Resolved data directory path
 * @returns Exit code indicating success or failure type
 */
export async function executeRun(
  options: ParsedCommand['options'],
  dataDir: string
): Promise<ExitCode> {
  if (!options.configPath) {
    console.error("Error: --config is required for 'run' command");
    return ExitCode.ConfigurationError;
  }
  
  const configPath = path.resolve(options.configPath);
  if (!fs.existsSync(configPath)) {
    console.error(`Error: Config file not found: ${configPath}`);
    return ExitCode.ConfigurationError;
  }
  
  try {
    const config: ProbeConfig = loadConfig(configPath);
    const results = await executeProbes(config);
    const snapshot = saveSnapshot(dataDir, results, config);
    const output = formatOutput(snapshot, options.outputFormat ?? 'json');
    
    if (options.output) {
      fs.writeFileSync(path.resolve(options.output), output, 'utf-8');
    } else {
      console.log(output);
    }
    
    return ExitCode.Success;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`Error executing probes: ${message}`);
    return ExitCode.NetworkError;
  }
}

/**
 * Execute the 'diff' command: compare two snapshots and report drift.
 * Exits with code 1 (DriftDetected) if drift threshold is exceeded.
 * @param options - Parsed CLI options including baselineSnapshot
 * @param dataDir - Resolved data directory path
 * @returns Exit code (DriftDetected if threshold exceeded, Success otherwise)
 */
export async function executeDiff(
  options: ParsedCommand['options'],
  dataDir: string
): Promise<ExitCode> {
  if (!options.baselineSnapshot) {
    console.error("Error: --baseline is required for 'diff' command");
    return ExitCode.ConfigurationError;
  }
  
  try {
    const baselineId = options.baselineSnapshot as SnapshotId;
    const baseline = loadSnapshot(dataDir, baselineId);
    
    const current = options.current 
      ? loadSnapshot(dataDir, options.current as SnapshotId)
      : getLatestSnapshot(dataDir);
      
    if (!current) {
      console.error("Error: No current snapshot specified or found");
      return ExitCode.FileSystemError;
    }
    
    const report = generateDriftReport(baseline, current);
    const output = formatOutput(report, options.outputFormat ?? 'table');
    
    if (options.output) {
      fs.writeFileSync(path.resolve(options.output), output, 'utf-8');
    } else {
      console.log(output);
    }
    
    return report.totalDriftDetected > 0 ? ExitCode.DriftDetected : ExitCode.Success;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`Error comparing snapshots: ${message}`);
    return ExitCode.FileSystemError;
  }
}

/**
 * Execute the 'report' command: list all snapshots with summary statistics.
 * @param options - Parsed CLI options
 * @param dataDir - Resolved data directory path
 * @returns Exit code indicating success or failure
 */
export async function executeReport(
  options: ParsedCommand['options'],
  dataDir: string
): Promise<ExitCode> {
  try {
    const snapshots = listSnapshots(dataDir);
    const output = formatOutput(snapshots, options.outputFormat ?? 'table');
    
    if (options.output) {
      fs.writeFileSync(path.resolve(options.output), output, 'utf-8');
    } else {
      console.log(output);
    }
    
    return ExitCode.Success;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`Error generating report: ${message}`);
    return ExitCode.FileSystemError;
  }
}

/**
 * Main entry point for the CLI application.
 * Parses arguments, resolves paths, and delegates to appropriate command handler.
 * @param args - Command line arguments
 * @returns Promise resolving to exit code
 * @example
 * const exitCode = await main(process.argv.slice(2));
 * process.exit(exitCode);
 */
export async function main(args: readonly string[]): Promise<ExitCode> {
  if (args.length === 0 || args[0] === '--help' || args[0] === '-h') {
    console.log(`agent-drift-watch <command> [options]

Commands:
  run     Execute probes and save snapshot
  diff    Compare two snapshots and report drift
  report  List all snapshots with statistics

Options:
  --config <path>       Config file path (required for run)
  --baseline <id>       Baseline snapshot ID (required for diff)
  --current <id>        Current snapshot ID (diff, defaults to latest)
  --data-dir <path>     Data directory (default: ~/.agent-drift-watch)
  --format <type>       Output format: json, table, html
  --output <path>       Output file (default: stdout)
  --verbose             Enable verbose logging
  -h, --help            Show help`);
    return ExitCode.Success;
  }
  
  const { command, options } = parseArgs(args);
  const dataDir = resolveDataDir(options.dataDir);
  
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
  
  switch (command) {
    case 'run':
      return executeRun(options, dataDir);
    case 'diff':
      return executeDiff(options, dataDir);
    case 'report':
      return executeReport(options, dataDir);
    default:
      console.error(`Unknown command: ${command}`);
      return ExitCode.ConfigurationError;
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main(process.argv.slice(2)).then(code => process.exit(code));
}