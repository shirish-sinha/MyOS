import type { AiSettings } from '../types';

export interface LmStudioStatus {
  connected: boolean;
  models: Array<{ id: string; object: string }>;
  latencyMs: number;
  error?: string;
}

export interface StreamCallbacks {
  onContent: (chunk: string) => void;
  onReasoning?: (chunk: string) => void;
  onError: (error: string) => void;
  onDone: () => void;
}

/**
 * Check backend and LM Studio connection status
 */
export async function fetchAiStatus(serverUrl?: string): Promise<LmStudioStatus> {
  try {
    const url = serverUrl
      ? `/api/status?serverUrl=${encodeURIComponent(serverUrl)}`
      : '/api/status';

    const res = await fetch(url, { method: 'GET' });
    if (!res.ok) {
      return {
        connected: false,
        models: [],
        latencyMs: 0,
        error: `Backend error (HTTP ${res.status}): ${res.statusText}`,
      };
    }
    const data = await res.json();
    return (
      data.lmStudio || {
        connected: false,
        models: [],
        latencyMs: 0,
        error: 'Invalid response from backend',
      }
    );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      connected: false,
      models: [],
      latencyMs: 0,
      error: `Could not reach local backend: ${msg}. Make sure the server is running.`,
    };
  }
}

/**
 * Fetch available models from LM Studio
 */
export async function fetchAvailableModels(serverUrl?: string): Promise<string[]> {
  try {
    const url = serverUrl
      ? `/api/models?serverUrl=${encodeURIComponent(serverUrl)}`
      : '/api/models';
    const res = await fetch(url);
    if (!res.ok) return [];
    const data = await res.json();
    if (Array.isArray(data.models)) {
      return data.models.map((m: { id: string }) => m.id);
    }
    return [];
  } catch {
    return [];
  }
}

/**
 * Test Connection with specific model and server URL
 */
export async function testAiConnection(
  serverUrl: string,
  model: string
): Promise<{ success: boolean; message: string; latencyMs: number }> {
  try {
    const res = await fetch('/api/test-connection', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ serverUrl, model }),
    });
    const data = await res.json();
    return {
      success: !!data.success,
      message: data.message || 'No response',
      latencyMs: data.latencyMs || 0,
    };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      success: false,
      message: `Connection test failed: ${msg}`,
      latencyMs: 0,
    };
  }
}

/**
 * Stream a chat completion with LifeOS Intelligence
 */
export async function streamAiChat(
  messages: Array<{ role: 'user' | 'assistant' | 'system'; content: string }>,
  context: string,
  settings: AiSettings,
  callbacks: StreamCallbacks,
  signal?: AbortSignal
): Promise<void> {
  try {
    const res = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages,
        context,
        serverUrl: settings.serverUrl,
        model: settings.model,
        stream: true,
      }),
      signal,
    });

    if (!res.ok) {
      const errText = await res.text();
      let errorMsg = `Server returned ${res.status}`;
      try {
        const parsed = JSON.parse(errText);
        if (parsed.error) errorMsg = parsed.error;
      } catch {
        errorMsg = errText || errorMsg;
      }
      callbacks.onError(errorMsg);
      return;
    }

    if (!res.body) {
      callbacks.onError('Response stream is empty.');
      return;
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;

        if (trimmed === 'data: [DONE]') {
          callbacks.onDone();
          return;
        }

        if (trimmed.startsWith('data: ')) {
          try {
            const data = JSON.parse(trimmed.slice(6));
            if (data.error) {
              callbacks.onError(data.error);
              return;
            }
            if (data.reasoning && callbacks.onReasoning) {
              callbacks.onReasoning(data.reasoning);
            }
            if (data.content) {
              callbacks.onContent(data.content);
            }
          } catch {
            // Ignore malformed SSE lines
          }
        }
      }
    }

    callbacks.onDone();
  } catch (err: unknown) {
    if (signal?.aborted) {
      callbacks.onDone();
      return;
    }
    const msg = err instanceof Error ? err.message : String(err);
    callbacks.onError(`Inference stream interrupted: ${msg}`);
  }
}
