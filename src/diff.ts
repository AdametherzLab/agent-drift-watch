import type { Snapshot, ProbeResult, SuccessfulProbeResult, DriftThresholds, DriftReport, ProbeComparison, ProbeId, ISOTimestamp } from './types.js';

function isSuccess(result: ProbeResult): result is SuccessfulProbeResult {
  return result.type === 'success';
}

function tokenize(text: string): string[] {
  return text.toLowerCase().replace(/[^\w\s]/g, ' ').split(/\s+/).filter(t => t.length > 0);
}

function cosineSimilarity(textA: string, textB: string): number {
  const tokensA = tokenize(textA);
  const tokensB = tokenize(textB);
  if (tokensA.length === 0 && tokensB.length === 0) return 1;
  if (tokensA.length === 0 || tokensB.length === 0) return 0;
  
  const freqA = new Map<string, number>();
  const freqB = new Map<string, number>();
  tokensA.forEach(t => freqA.set(t, (freqA.get(t) || 0) + 1));
  tokensB.forEach(t => freqB.set(t, (freqB.get(t) || 0) + 1));
  
  const terms = new Set([...freqA.keys(), ...freqB.keys()]);
  let dotProduct = 0;
  let magnitudeA = 0;
  let magnitudeB = 0;
  
  for (const term of terms) {
    const a = freqA.get(term) || 0;
    const b = freqB.get(term) || 0;
    dotProduct += a * b;
    magnitudeA += a * a;
    magnitudeB += b * b;
  }
  
  return magnitudeA === 0 || magnitudeB === 0 ? 0 : dotProduct / (Math.sqrt(magnitudeA) * Math.sqrt(magnitudeB));
}

function keywordOverlap(baseline: string, current: string, keywords: readonly string[]): { score: number; missing: string[] } {
  const baseLower = baseline.toLowerCase();
  const currLower = current.toLowerCase();
  const missing: string[] = [];
  let matches = 0;
  
  for (const kw of keywords) {
    const kwLower = kw.toLowerCase();
    const hasCurrent = currLower.includes(kwLower);
    if (hasCurrent) {
      matches++;
    } else if (baseLower.includes(kwLower)) {
      missing.push(kw);
    }
  }
  
  return { 
    score: keywords.length > 0 ? matches / keywords.length : 1, 
    missing 
  };
}

/**
 * Compare two snapshots and generate a drift report.
 * @param baseline - The baseline snapshot to compare against
 * @param current - The current snapshot to evaluate
 * @param thresholds - Configuration thresholds for drift detection
 * @returns A comprehensive drift report with similarity scores and alerts
 * @throws {Error} If snapshots are incompatible (different models)
 * @example
 * const report = compareDrifts(baseline, current, { similarityThreshold: 0.9 });
 */
export function compareDrifts(baseline: Snapshot, current: Snapshot, thresholds: DriftThresholds): DriftReport {
  if (baseline.model !== current.model) {
    throw new Error(`Model mismatch: baseline="${baseline.model}" vs current="${current.model}"`);
  }

  const baselineMap = new Map<ProbeId, ProbeResult>();
  baseline.probeResults.forEach(r => baselineMap.set(r.probeId, r));
  
  const comparisons: ProbeComparison[] = [];
  const alerts: string[] = [];
  let totalSimilarity = 0;
  let driftCount = 0;
  const requiredKeywords = thresholds.requiredKeywords ?? [];
  const similarityThreshold = thresholds.similarityThreshold;
  const keywordThreshold = thresholds.keywordOverlapThreshold ?? 0.5;
  const latencyThreshold = thresholds.maxLatencyIncreasePercent ?? 100;

  for (const currResult of current.probeResults) {
    const baseResult = baselineMap.get(currResult.probeId);
    if (!baseResult) {
      alerts.push(`New probe detected: ${currResult.probeId}`);
      continue;
    }

    if (!isSuccess(baseResult) || !isSuccess(currResult)) {
      if (isSuccess(baseResult) && !isSuccess(currResult)) {
        alerts.push(`Probe ${currResult.probeId} regressed: ${currResult.error}`);
        driftCount++;
      } else if (!isSuccess(baseResult) && isSuccess(currResult)) {
        alerts.push(`Probe ${currResult.probeId} recovered from previous error`);
      }
      continue;
    }

    const similarity = cosineSimilarity(baseResult.response, currResult.response);
    const keywords = keywordOverlap(baseResult.response, currResult.response, requiredKeywords);
    const latencyDelta = currResult.latencyMs - baseResult.latencyMs;
    const latencyIncreasePercent = baseResult.latencyMs > 0 
      ? (latencyDelta / baseResult.latencyMs) * 100 
      : 0;
    
    const hasDrift = similarity < similarityThreshold || 
      keywords.score < keywordThreshold || 
      latencyIncreasePercent > latencyThreshold || 
      keywords.missing.length > 0;
    
    if (hasDrift) {
      driftCount++;
      if (similarity < similarityThreshold) {
        alerts.push(`Low similarity in ${currResult.probeId}: ${(similarity * 100).toFixed(1)}%`);
      }
      if (keywords.missing.length > 0) {
        alerts.push(`Missing keywords in ${currResult.probeId}: ${keywords.missing.join(', ')}`);
      }
      if (latencyIncreasePercent > latencyThreshold) {
        alerts.push(`Latency regression in ${currResult.probeId}: +${latencyIncreasePercent.toFixed(1)}%`);
      }
    }

    comparisons.push({
      probeId: currResult.probeId,
      baselineResponse: baseResult.response,
      currentResponse: currResult.response,
      similarityScore: similarity,
      keywordOverlapScore: keywords.score,
      latencyDeltaMs: latencyDelta,
      latencyIncreasePercent,
      missingKeywords: keywords.missing,
      driftDetected: hasDrift
    } satisfies ProbeComparison);
    
    totalSimilarity += similarity;
  }

  const currentIds = new Set(current.probeResults.map(r => r.probeId));
  baseline.probeResults.forEach(b => {
    if (!currentIds.has(b.probeId)) {
      alerts.push(`Probe removed in current: ${b.probeId}`);
    }
  });

  const overallSimilarityScore = comparisons.length > 0 ? totalSimilarity / comparisons.length : 1;

  return {
    baselineSnapshotId: baseline.id,
    currentSnapshotId: current.id,
    generatedAt: new Date().toISOString() as ISOTimestamp,
    model: baseline.model,
    comparisons,
    overallSimilarityScore,
    totalDriftDetected: driftCount,
    alerts,
    thresholds
  } satisfies DriftReport;
}

function formatText(report: DriftReport): string {
  return [
    `Drift Report: ${report.baselineSnapshotId} → ${report.currentSnapshotId}`,
    `Model: ${report.model} | Similarity: ${(report.overallSimilarityScore * 100).toFixed(1)}% | Drifts: ${report.totalDriftDetected}`,
    '',
    'Alerts:',
    ...report.alerts.map(a => `  ⚠ ${a}`),
    '',
    'Probe Details:',
    ...report.comparisons.map(c => 
      `  ${c.probeId}: ${(c.similarityScore * 100).toFixed(0)}% sim, ${(c.keywordOverlapScore * 100).toFixed(0)}% kw${c.driftDetected ? ' [DRIFT]' : ''}`
    )
  ].join('\n');
}

function formatMarkdown(report: DriftReport): string {
  return [
    '# Drift Report',
    '',
    `**Baseline:** \`${report.baselineSnapshotId}\` → **Current:** \`${report.currentSnapshotId}\``,
    `**Model:** ${report.model} | **Overall Similarity:** ${(report.overallSimilarityScore * 100).toFixed(1)}%`,
    '',
    '## Alerts',
    '',
    ...report.alerts.map(a => `- ⚠️ ${a}`),
    '',
    '## Comparisons',
    '',
    '| Probe | Similarity | Keywords | Latency Δ | Status |',
    '|-------|------------|----------|-----------|--------|',
    ...report.comparisons.map(c => 
      `| ${c.probeId} | ${(c.similarityScore * 100).toFixed(0)}% | ${(c.keywordOverlapScore * 100).toFixed(0)}% | ${c.latencyDeltaMs > 0 ? '+' : ''}${c.latencyDeltaMs}ms | ${c.driftDetected ? '🔴 DRIFT' : '🟢 OK'} |`
    )
  ].join('\n');
}

/**
 * Format a drift report for display.
 * @param report - The drift report to format
 * @param format - Output format: 'json', 'text', or 'markdown'
 * @returns Formatted string representation
 * @throws {RangeError} If format is not supported
 * @example
 * const output = formatDriftReport(report, 'markdown');
 */
export function formatDriftReport(report: DriftReport, format: 'json' | 'text' | 'markdown'): string {
  if (format === 'json') return JSON.stringify(report, null, 2);
  if (format === 'text') return formatText(report);
  if (format === 'markdown') return formatMarkdown(report);
  throw new RangeError(`Unsupported format: ${format}. Must be 'json', 'text', or 'markdown'`);
}

/**
 * Check if the drift report exceeds the configured threshold.
 * @param report - The drift report to evaluate
 * @returns True if drift exceeds threshold (indicating test failure)
 * @example
 * if (checkDriftThreshold(report)) process.exit(1);
 */
export function checkDriftThreshold(report: DriftReport): boolean {
  return report.totalDriftDetected > 0 || report.overallSimilarityScore < report.thresholds.similarityThreshold;
}