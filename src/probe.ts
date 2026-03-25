import type {
  ProbeConfig,
  ProbePrompt,
  ProbeResult,
  SuccessfulProbeResult,
  FailedProbeResult,
  ProbeId,
  ISOTimestamp,
} from './types.js';

interface OpenAICompatibleResponse {
  readonly choices?: ReadonlyArray<{
    readonly message?: { readonly content?: string };
    readonly finish_reason?: string;
  }>;
  readonly usage?: { readonly total_tokens?: number };
}

function generateISOTimestamp(): ISOTimestamp {
  return new Date().toISOString() as ISOTimestamp;
}

async function executeSingleProbe(
  config: ProbeConfig,
  probe: ProbePrompt
): Promise<ProbeResult> {
  const startTime = Date.now();
  const timestamp = generateISOTimestamp();
  const timeoutMs = config.timeoutMs ?? 60000;
  
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const requestBody = {
      model: config.model,
      messages: [{ role: 'user', content: probe.text }],
      temperature: probe.temperature ?? 0.7,
      max_tokens: probe.maxTokens ?? 1024,
    };

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {}),
      ...(config.headers ?? {}),
    };

    const response = await fetch(config.endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(requestBody),
      signal: controller.signal,
    });

    clearTimeout(timeoutId);
    const latencyMs = Date.now() - startTime;

    if (!response.ok) {
      const errorText = await response.text();
      return {
        type: 'error',
        probeId: probe.id,
        prompt: probe.text,
        error: `HTTP ${response.status}: ${errorText}`,
        timestamp,
        latencyMs,
      } satisfies FailedProbeResult;
    }

    const data = (await response.json()) as OpenAICompatibleResponse;
    const choice = data.choices?.[0];
    const content = choice?.message?.content ?? '';
    const finishReason = choice?.finish_reason ?? undefined;
    const tokenCount = data.usage?.total_tokens ?? undefined;

    return {
      type: 'success',
      probeId: probe.id,
      prompt: probe.text,
      response: content,
      latencyMs,
      timestamp,
      tokenCount,
      finishReason,
    } satisfies SuccessfulProbeResult;

  } catch (error) {
    clearTimeout(timeoutId);
    const latencyMs = Date.now() - startTime;
    
    if (error instanceof Error && error.name === 'AbortError') {
      return {
        type: 'error',
        probeId: probe.id,
        prompt: probe.text,
        error: `Request timeout after ${timeoutMs}ms`,
        timestamp,
        latencyMs,
      } satisfies FailedProbeResult;
    }

    const errorMessage = error instanceof Error ? error.message : String(error);
    return {
      type: 'error',
      probeId: probe.id,
      prompt: probe.text,
      error: errorMessage,
      timestamp,
      latencyMs,
    } satisfies FailedProbeResult;
  }
}

/**
 * Executes a configured set of probe prompts against an OpenAI-compatible HTTP endpoint.
 * Each probe runs independently with individual timeout handling. Errors are captured
 * per-probe without aborting the entire batch. Results are returned in the same order
 * as the input probes array.
 * 
 * @param config - Configuration including endpoint URL, model name, API credentials, and probe definitions
 * @returns Array of probe results maintaining input order
 * @throws {Error} If config.probes is empty, or if endpoint/model are missing/empty
 * @example
 * const results = await runProbes({
 *   endpoint: 'https://api.openai.com/v1/chat/completions',
 *   model: 'gpt-4',
 *   apiKey: process.env.OPENAI_API_KEY,
 *   timeoutMs: 30000,
 *   probes: [
 *     { id: 'math-001' as ProbeId, text: 'Calculate 2+2', temperature: 0, maxTokens: 50 }
 *   ]
 * });
 */
export async function runProbes(config: ProbeConfig): Promise<readonly ProbeResult[]> {
  if (config.probes.length === 0) {
    throw new Error('Probe configuration must contain at least one probe');
  }

  if (!config.endpoint || config.endpoint.trim().length === 0) {
    throw new Error('Endpoint URL is required and cannot be empty');
  }

  if (!config.model || config.model.trim().length === 0) {
    throw new Error('Model name is required and cannot be empty');
  }

  const results = await Promise.all(
    config.probes.map(probe => executeSingleProbe(config, probe))
  );

  return results;
}