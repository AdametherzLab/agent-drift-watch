import { describe, it, expect } from "bun:test";
import type { ParsedCommand } from "../src/index.ts";
import { runProbes, compareDrifts, formatDriftReport, checkDriftThreshold, parseArgs } from "../src/index.ts";

describe("agent-drift-watch public API", () => {
  it("runProbes returns ProbeResult array with correct shape for successful HTTP response", async () => {
    const originalFetch = global.fetch;
    global.fetch = async () => 
      new Response(JSON.stringify({
        choices: [{ message: { content: "Test response content" }, finish_reason: "stop" }],
        usage: { total_tokens: 42 }
      }), { status: 200, headers: { "Content-Type": "application/json" } });

    try {
      const config: ProbeConfig = {
        endpoint: "http://localhost:8080/v1/chat/completions",
        model: "gpt-4",
        probes: [{ id: "probe-test-1" as ProbeId, text: "Hello world" }]
      };

      const results = await runProbes(config);
      
      expect(Array.isArray(results)).toBe(true);
      expect(results.length).toBe(1);
      expect(results[0].type).toBe("success");
      expect(results[0].probeId).toBe("probe-test-1");
      expect(results[0].response).toBe("Test response content");
      expect(results[0].latencyMs).toBeGreaterThanOrEqual(0);
      expect(typeof results[0].timestamp).toBe("string");
    } finally {
      global.fetch = originalFetch;
    }
  });

  it("compareDrifts detects drift when responses differ significantly and returns driftDetected=true", () => {
    const baseline: Snapshot = {
      id: "snap-baseline-001" as SnapshotId,
      timestamp: "2024-01-15T10:00:00.000Z" as ISOTimestamp,
      model: "gpt-4",
      endpoint: "https://api.openai.com/v1",
      probeResults: [{
        type: "success",
        probeId: "probe-1" as ProbeId,
        prompt: "What is the capital of France?",
        response: "The capital of France is Paris, known for the Eiffel Tower.",
        latencyMs: 120,
        timestamp: "2024-01-15T10:00:00.000Z" as ISOTimestamp,
        tokenCount: 15
      }],
      schemaVersion: "1.0"
    };

    const current: Snapshot = {
      id: "snap-current-002" as SnapshotId,
      timestamp: "2024-01-16T10:00:00.000Z" as ISOTimestamp,
      model: "gpt-4",
      endpoint: "https://api.openai.com/v1",
      probeResults: [{
        type: "success",
        probeId: "probe-1" as ProbeId,
        prompt: "What is the capital of France?",
        response: "The capital of Germany is Berlin, a major European city.",
        latencyMs: 450,
        timestamp: "2024-01-16T10:00:00.000Z" as ISOTimestamp,
        tokenCount: 14
      }],
      schemaVersion: "1.0"
    };

    const thresholds: DriftThresholds = {
      similarityThreshold: 0.85,
      keywordOverlapThreshold: 0.5,
      maxLatencyIncreasePercent: 50
    };

    const report = compareDrifts(baseline, current, thresholds);
    
    expect(report.totalDriftDetected).toBe(1);
    expect(report.comparisons.length).toBe(1);
    expect(report.comparisons[0].driftDetected).toBe(true);
    expect(report.comparisons[0].similarityScore).toBeLessThan(0.5);
    expect(report.alerts.length).toBeGreaterThan(0);
  });

  it("formatDriftReport produces valid JSON string matching input report structure", () => {
    const report: DriftReport = {
      baselineSnapshotId: "snap-abc-123" as SnapshotId,
      currentSnapshotId: "snap-def-456" as SnapshotId,
      generatedAt: "2024-01-20T12:00:00.000Z" as ISOTimestamp,
      model: "gpt-3.5-turbo",
      comparisons: [],
      overallSimilarityScore: 1.0,
      totalDriftDetected: 0,
      alerts: ["Test alert message"],
      thresholds: { similarityThreshold: 0.9 }
    };

    const jsonOutput = formatDriftReport(report, "json");
    const parsed = JSON.parse(jsonOutput) as DriftReport;
    
    expect(parsed.baselineSnapshotId).toBe("snap-abc-123");
    expect(parsed.currentSnapshotId).toBe("snap-def-456");
    expect(parsed.overallSimilarityScore).toBe(1.0);
    expect(parsed.alerts).toContain("Test alert message");
    expect(parsed.model).toBe("gpt-3.5-turbo");
  });

  it("checkDriftThreshold returns true when overallSimilarityScore is below threshold", () => {
    const lowScoreReport: DriftReport = {
      baselineSnapshotId: "snap-1" as SnapshotId,
      currentSnapshotId: "snap-2" as SnapshotId,
      generatedAt: "2024-01-01T00:00:00.000Z" as ISOTimestamp,
      model: "gpt-4",
      comparisons: [],
      overallSimilarityScore: 0.45,
      totalDriftDetected: 0,
      alerts: [],
      thresholds: { similarityThreshold: 0.8 }
    };

    const highScoreReport: DriftReport = {
      baselineSnapshotId: "snap-3" as SnapshotId,
      currentSnapshotId: "snap-4" as SnapshotId,
      generatedAt: "2024-01-01T00:00:00.000Z" as ISOTimestamp,
      model: "gpt-4",
      comparisons: [],
      overallSimilarityScore: 0.95,
      totalDriftDetected: 0,
      alerts: [],
      thresholds: { similarityThreshold: 0.9 }
    };

    expect(checkDriftThreshold(lowScoreReport)).toBe(true);
    expect(checkDriftThreshold(highScoreReport)).toBe(false);
  });

  it("parseArgs extracts command and mapped options from CLI arguments", () => {
    const result: ParsedCommand = parseArgs([
      "diff", 
      "--baseline", "snap-001", 
      "--config", "./drift-config.json", 
      "--verbose"
    ]);
    
    expect(result.command).toBe("diff");
    expect(result.options.baselineSnapshot).toBe("snap-001");
    expect(result.options.configPath).toBe("./drift-config.json");
    expect(result.options.verbose).toBe(true);
  });
});