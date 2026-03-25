/**
 * agent-drift-watch
 * 
 * Programmatic API for detecting LLM model drift through probe snapshots
 * and differential analysis.
 * 
 * @module agent-drift-watch
 */

export type {
  ProbeConfig,
  ProbeResult,
  SuccessfulProbeResult,
  Snapshot,
  DriftThresholds,
  DriftReport,
  ProbeComparison,
  ProbeId,
  ISOTimestamp,
  CLIOptions,
  SnapshotId,
  ExitCode,
} from './types.js';

export type { ParsedCommand } from './cli.js';

/**
 * Execute a set of probes against an LLM endpoint and collect results.
 * @param config - Probe configuration including endpoint, model, and probe definitions
 * @returns Array of probe results with responses and metadata
 * @throws {Error} If configuration is invalid or endpoint is unreachable
 * @example
 * const results = await runProbes({
 *   endpoint: 'https://api.openai.com/v1/chat/completions',
 *   model: 'gpt-4',
 *   probes: [{ id: 'test-1', prompt: 'Hello' }]
 * });
 */
export { runProbes } from './probe.js';

/**
 * Compare two snapshots to detect model drift.
 * @param baseline - Historical snapshot serving as truth
 * @param current - New snapshot to evaluate
 * @param thresholds - Drift detection thresholds
 * @returns Detailed drift report with similarity scores and alerts
 * @throws {Error} If snapshots are incompatible (different models)
 * @example
 * const report = compareDrifts(baseline, current, {
 *   similarityThreshold: 0.9,
 *   requiredKeywords: ['important']
 * });
 */
export { compareDrifts } from './diff.js';

/**
 * Format a drift report as JSON, text, or Markdown.
 * @param report - Drift report to format
 * @param format - Output format selector
 * @returns Formatted string representation
 * @throws {RangeError} If format is not supported
 * @example
 * const text = formatDriftReport(report, 'markdown');
 */
export { formatDriftReport } from './diff.js';

/**
 * Check if a drift report exceeds configured thresholds.
 * @param report - Drift report to evaluate
 * @returns True if drift exceeds acceptable limits
 * @example
 * if (checkDriftThreshold(report)) {
 *   process.exit(1);
 * }
 */
export { checkDriftThreshold } from './diff.js';

/**
 * Parse command line arguments into structured options.
 * @param args - Raw command line arguments (excluding node/bun path)
 * @returns Parsed command and options
 * @example
 * const { command, options } = parseArgs(['run', '--config', 'cfg.json']);
 */
export { parseArgs } from './cli.js';

/**
 * Resolve the data directory path.
 * @param customPath - Optional custom path, defaults to ~/.agent-drift-watch
 * @returns Absolute path to data directory
 * @example
 * const dir = resolveDataDir('./my-data');
 */
export { resolveDataDir } from './cli.js';

/**
 * Execute the 'run' command to capture a new snapshot.
 * @param options - CLI options including config path
 * @param dataDir - Resolved data directory path
 * @returns Exit code indicating success or failure
 * @example
 * const code = await executeRun({ configPath: 'config.json' }, '/data');
 */
export { executeRun } from './cli.js';

/**
 * Execute the 'diff' command to compare snapshots.
 * @param options - CLI options including baseline and current snapshot IDs
 * @param dataDir - Resolved data directory path
 * @returns Exit code indicating success or failure
 * @example
 * const code = await executeDiff({ baselineSnapshot: 'abc', currentSnapshot: 'def' }, '/data');
 */
export { executeDiff } from './cli.js';

/**
 * Execute the 'report' command to list snapshots.
 * @param options - CLI options
 * @param dataDir - Resolved data directory path
 * @returns Exit code indicating success or failure
 * @example
 * const code = await executeReport({}, '/data');
 */
export { executeReport } from './cli.js';

/**
 * Main CLI entry point.
 * @param args - Command line arguments
 * @returns Process exit code
 * @example
 * process.exit(await main(process.argv.slice(2)));
 */
export { main } from './cli.js';