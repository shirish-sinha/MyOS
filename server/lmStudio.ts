/**
 * LM Studio API Client for LifeOS Intelligence
 * 
 * Communicates with local LM Studio OpenAI-compatible endpoint.
 * Strict local-only operation: http://127.0.0.1:1234
 */

export interface LmStudioConfig {
  baseUrl: string;
  defaultModel: string;
  timeoutMs: number;
}

export const DEFAULT_CONFIG: LmStudioConfig = {
  baseUrl: 'http://127.0.0.1:1234',
  defaultModel: 'qwen/qwen3-8b',
  timeoutMs: 30000,
};

export interface ModelInfo {
  id: string;
  object: string;
  owned_by?: string;
}

/**
 * Check if LM Studio is running and list loaded models.
 */
export async function checkLmStudioConnection(baseUrl: string = DEFAULT_CONFIG.baseUrl): Promise<{
  connected: boolean;
  models: ModelInfo[];
  latencyMs: number;
  error?: string;
}> {
  const startTime = Date.now();
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 6000);

  try {
    const sanitizedBase = baseUrl.replace(/\/+$/, '');
    const res = await fetch(`${sanitizedBase}/v1/models`, {
      method: 'GET',
      headers: { 'Accept': 'application/json' },
      signal: controller.signal,
    });

    clearTimeout(timeoutId);
    const latencyMs = Date.now() - startTime;

    if (!res.ok) {
      return {
        connected: false,
        models: [],
        latencyMs,
        error: `LM Studio returned HTTP ${res.status}: ${res.statusText}`,
      };
    }

    const data = await res.json() as { data?: ModelInfo[] };
    const models = Array.isArray(data.data) ? data.data : [];

    return {
      connected: true,
      models,
      latencyMs,
    };
  } catch (err: unknown) {
    clearTimeout(timeoutId);
    const latencyMs = Date.now() - startTime;
    const msg = err instanceof Error ? err.message : String(err);

    let friendlyError = 'Could not reach LM Studio.';
    if (msg.includes('abort') || msg.includes('timeout')) {
      friendlyError = 'Connection timed out. Check if LM Studio is running.';
    } else if (msg.includes('ECONNREFUSED') || msg.includes('fetch failed')) {
      friendlyError = `LM Studio server is not running on ${baseUrl}. Start the local server in LM Studio.`;
    } else {
      friendlyError = msg;
    }

    return {
      connected: false,
      models: [],
      latencyMs,
      error: friendlyError,
    };
  }
}

/**
 * Send a quick test completion to verify model responsiveness.
 */
export async function testModelInference(
  baseUrl: string,
  model: string
): Promise<{ success: boolean; message: string; latencyMs: number }> {
  const startTime = Date.now();
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 15000);

  try {
    const sanitizedBase = baseUrl.replace(/\/+$/, '');
    const res = await fetch(`${sanitizedBase}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        messages: [
          { role: 'user', content: 'Connection test. Respond with: "LifeOS Intelligence is operational."' },
        ],
        max_tokens: 30,
        temperature: 0.1,
      }),
      signal: controller.signal,
    });

    clearTimeout(timeoutId);
    const latencyMs = Date.now() - startTime;

    if (!res.ok) {
      const errText = await res.text();
      return {
        success: false,
        message: `Inference failed (HTTP ${res.status}): ${errText}`,
        latencyMs,
      };
    }

    const data = await res.json() as { choices?: Array<{ message?: { content?: string } }> };
    const reply = data.choices?.[0]?.message?.content || 'Model responded successfully.';

    return {
      success: true,
      message: reply,
      latencyMs,
    };
  } catch (err: unknown) {
    clearTimeout(timeoutId);
    const msg = err instanceof Error ? err.message : String(err);
    return {
      success: false,
      message: `Test failed: ${msg}`,
      latencyMs: Date.now() - startTime,
    };
  }
}
