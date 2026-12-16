if (typeof window !== 'undefined') {
  throw new Error('lib/openai-responses.ts is server-only and cannot be imported in client components.');
}

export interface ResponsesInputMessage {
  role: 'developer' | 'user' | 'assistant';
  content:
    | string
    | Array<
        | { type: 'input_text'; text: string }
        | { type: 'input_image'; image_url: string }
        | { type: 'input_file'; filename: string; file_data: string }
      >;
}

export interface ResponsesJsonSchemaFormat {
  name: string;
  strict: boolean;
  schema: Record<string, unknown>;
}

export interface ResponsesTokenUsage {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
}

export interface ResponsesCallResult {
  responseId: string | null;
  outputText: string;
  usage: ResponsesTokenUsage;
  latencyMs: number;
}

export interface ResponsesLifecycleEvent {
  type: 'response_created' | 'reasoning' | 'writing_output' | 'output_text_done';
  itemType?: string;
}

export type StructuredJsonStreamSection =
  | 'summary'
  | 'blocks'
  | 'findings'
  | 'explanations'
  | 'missingItems'
  | 'preselectionPatch'
  | 'catalogSearchTerms'
  | 'disclaimer';

export interface OpenAiResponsesRequestOptions {
  apiKey: string;
  model: string;
  input: ResponsesInputMessage[];
  jsonSchema?: ResponsesJsonSchemaFormat;
  maxOutputTokens?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
  onTextDelta?: (delta: string) => void;
  onSummaryDelta?: (delta: string) => void;
  onLifecycleEvent?: (event: ResponsesLifecycleEvent) => void;
  onSectionChange?: (section: StructuredJsonStreamSection) => void;
}

// Track active in-flight requests per (userId:quoteId:boardId) to prevent duplicate concurrent AI calls
const inFlightRequests = new Map<string, number>();
const IN_FLIGHT_STALE_MS = 120_000;

export function acquireInFlightAiRequest(key: string): boolean {
  const now = Date.now();
  const existing = inFlightRequests.get(key);
  if (existing !== undefined && now - existing < IN_FLIGHT_STALE_MS) {
    return false;
  }
  inFlightRequests.set(key, now);
  return true;
}

export function releaseInFlightAiRequest(key: string): void {
  inFlightRequests.delete(key);
}

/**
 * Bounds multi-turn conversation history to a maximum turn count and per-message
 * character cap to keep token usage predictable and prevent context overflow.
 */
export function boundConversationHistory(
  turns: Array<{ role: 'user' | 'assistant'; content: string }>,
  maxTurns: number,
  maxCharsPerTurn = 1200
): Array<{ role: 'user' | 'assistant'; content: string }> {
  const safeMaxTurns = Math.max(0, Math.min(24, Math.floor(maxTurns)));
  if (safeMaxTurns === 0) return [];
  return turns.slice(-safeMaxTurns).map((turn) => ({
    role: turn.role,
    content:
      turn.content.length > maxCharsPerTurn
        ? `${turn.content.slice(0, maxCharsPerTurn)}...`
        : turn.content,
  }));
}

/**
 * Safely extracts the partial `"summary"` string value from a streaming JSON payload
 * so the UI can stream readable prose in real time while still enforcing strict JSON Schema.
 */
export function extractPartialSummaryFromJsonStream(rawJsonSoFar: string): string {
  const keyIdx = rawJsonSoFar.indexOf('"summary"');
  if (keyIdx === -1) return '';
  const colonIdx = rawJsonSoFar.indexOf(':', keyIdx + 9);
  if (colonIdx === -1) return '';
  const firstQuote = rawJsonSoFar.indexOf('"', colonIdx + 1);
  if (firstQuote === -1) return '';

  let out = '';
  let i = firstQuote + 1;
  while (i < rawJsonSoFar.length) {
    const ch = rawJsonSoFar[i];
    if (ch === '\\') {
      if (i + 1 >= rawJsonSoFar.length) break; // Incomplete escape sequence at chunk boundary
      const next = rawJsonSoFar[i + 1];
      if (next === '"') out += '"';
      else if (next === '\\') out += '\\';
      else if (next === 'n') out += '\n';
      else if (next === 'r') out += '\r';
      else if (next === 't') out += '\t';
      else if (next === '/') out += '/';
      else if (next === 'u') {
        if (i + 5 >= rawJsonSoFar.length) break;
        const hex = rawJsonSoFar.slice(i + 2, i + 6);
        if (/^[0-9a-fA-F]{4}$/.test(hex)) {
          out += String.fromCharCode(parseInt(hex, 16));
          i += 4;
        }
      } else {
        out += next;
      }
      i += 2;
      continue;
    }
    if (ch === '"') break;
    out += ch;
    i += 1;
  }
  return out;
}

/**
 * Detects which top-level field of the structured JSON response is currently being
 * streamed so the UI can surface truthful, real-time progress once summary text finishes.
 */
export function detectJsonStreamSection(
  rawJsonSoFar: string
): StructuredJsonStreamSection | null {
  const keys: StructuredJsonStreamSection[] = [
    'summary',
    'blocks',
    'findings',
    'explanations',
    'missingItems',
    'preselectionPatch',
    'catalogSearchTerms',
    'disclaimer',
  ];
  let latestKey: StructuredJsonStreamSection | null = null;
  let latestIdx = -1;
  for (const key of keys) {
    const token = `"${key}"`;
    const idx = rawJsonSoFar.lastIndexOf(token);
    if (idx > latestIdx) {
      const afterKey = rawJsonSoFar.slice(idx + token.length);
      if (/^\s*:/.test(afterKey)) {
        latestIdx = idx;
        latestKey = key;
      }
    }
  }
  return latestKey;
}

function buildCombinedSignal(timeoutMs: number, externalSignal?: AbortSignal): AbortSignal {
  const timeoutSignal = AbortSignal.timeout(Math.max(1000, timeoutMs));
  if (!externalSignal) return timeoutSignal;
  if (typeof AbortSignal.any === 'function') {
    return AbortSignal.any([externalSignal, timeoutSignal]);
  }
  return externalSignal;
}

function parseUsage(raw: any): ResponsesTokenUsage {
  const inputTokens = Number(raw?.input_tokens ?? raw?.prompt_tokens ?? 0) || 0;
  const outputTokens = Number(raw?.output_tokens ?? raw?.completion_tokens ?? 0) || 0;
  const totalTokens = Number(raw?.total_tokens ?? inputTokens + outputTokens) || 0;
  return { inputTokens, outputTokens, totalTokens };
}

function extractOutputTextFromResponseObject(payload: any): string {
  if (typeof payload?.output_text === 'string' && payload.output_text.length > 0) {
    return payload.output_text;
  }
  if (Array.isArray(payload?.output)) {
    const chunks: string[] = [];
    for (const item of payload.output) {
      if (item?.type === 'message' && Array.isArray(item.content)) {
        for (const part of item.content) {
          if (part?.type === 'output_text' && typeof part.text === 'string') {
            chunks.push(part.text);
          }
        }
      }
    }
    return chunks.join('');
  }
  return '';
}

function buildRequestBody(options: OpenAiResponsesRequestOptions, stream: boolean) {
  const body: Record<string, unknown> = {
    model: options.model,
    store: false, // Never persist confidential quote data on OpenAI servers
    stream,
    input: options.input,
  };
  if (options.maxOutputTokens) {
    body.max_output_tokens = options.maxOutputTokens;
  }
  if (options.jsonSchema) {
    body.text = {
      format: {
        type: 'json_schema',
        name: options.jsonSchema.name,
        strict: options.jsonSchema.strict,
        schema: options.jsonSchema.schema,
      },
    };
  }
  return body;
}

export async function callOpenAiResponses(
  options: OpenAiResponsesRequestOptions
): Promise<ResponsesCallResult> {
  const started = Date.now();
  const fetchFn = options.fetchImpl || fetch;
  const signal = buildCombinedSignal(options.timeoutMs ?? 30000, options.signal);

  const res = await fetchFn('https://api.openai.com/v1/responses', {
    method: 'POST',
    signal,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${options.apiKey.trim()}`,
    },
    body: JSON.stringify(buildRequestBody(options, false)),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    const err = new Error(`OpenAI Responses API HTTP ${res.status}: ${errText.slice(0, 200)}`);
    (err as any).status = res.status;
    throw err;
  }

  const data = await res.json();
  return {
    responseId: typeof data?.id === 'string' ? data.id : null,
    outputText: extractOutputTextFromResponseObject(data),
    usage: parseUsage(data?.usage),
    latencyMs: Date.now() - started,
  };
}

export async function streamOpenAiResponses(
  options: OpenAiResponsesRequestOptions
): Promise<ResponsesCallResult> {
  const started = Date.now();
  const fetchFn = options.fetchImpl || fetch;
  const signal = buildCombinedSignal(options.timeoutMs ?? 30000, options.signal);

  const res = await fetchFn('https://api.openai.com/v1/responses', {
    method: 'POST',
    signal,
    headers: {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
      Authorization: `Bearer ${options.apiKey.trim()}`,
    },
    body: JSON.stringify(buildRequestBody(options, true)),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    const err = new Error(`OpenAI Responses API HTTP ${res.status}: ${errText.slice(0, 200)}`);
    (err as any).status = res.status;
    throw err;
  }

  if (!res.body) {
    throw new Error('OpenAI Responses API returned an empty stream body');
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let accumulatedText = '';
  let emittedSummaryLen = 0;
  let emittedCreated = false;
  let emittedReasoning = false;
  let emittedWriting = false;
  let emittedOutputDone = false;
  let lastSection: StructuredJsonStreamSection | null = null;
  let responseId: string | null = null;
  let usage: ResponsesTokenUsage = { inputTokens: 0, outputTokens: 0, totalTokens: 0 };

  const emitSummaryProgress = () => {
    if (!options.onSummaryDelta) return;
    const currentSummary = extractPartialSummaryFromJsonStream(accumulatedText);
    if (currentSummary.length > emittedSummaryLen) {
      const summaryChunk = currentSummary.slice(emittedSummaryLen);
      emittedSummaryLen = currentSummary.length;
      options.onSummaryDelta(summaryChunk);
    }
  };

  const processEventBlock = (block: string) => {
    const dataLines = block
      .split(/\r?\n/)
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trim());
    if (dataLines.length === 0) return;

    const payloadStr = dataLines.join('\n');
    if (!payloadStr || payloadStr === '[DONE]') return;

    let event: any;
    try {
      event = JSON.parse(payloadStr);
    } catch {
      return;
    }

    const eventType = event?.type;

    if (eventType === 'response.created' || eventType === 'response.in_progress') {
      if (!emittedCreated) {
        emittedCreated = true;
        options.onLifecycleEvent?.({ type: 'response_created' });
      }
    } else if (eventType === 'response.output_item.added') {
      const itemType = typeof event?.item?.type === 'string' ? event.item.type : undefined;
      if (itemType === 'reasoning' && !emittedReasoning) {
        emittedReasoning = true;
        options.onLifecycleEvent?.({ type: 'reasoning', itemType });
      } else if (itemType === 'message' && !emittedWriting) {
        emittedWriting = true;
        options.onLifecycleEvent?.({ type: 'writing_output', itemType });
      }
    } else if (eventType === 'response.output_text.delta' && typeof event.delta === 'string') {
      if (!emittedWriting) {
        emittedWriting = true;
        options.onLifecycleEvent?.({ type: 'writing_output', itemType: 'message' });
      }
      accumulatedText += event.delta;
      options.onTextDelta?.(event.delta);
      emitSummaryProgress();

      if (options.onSectionChange) {
        const nextSection = detectJsonStreamSection(accumulatedText);
        if (nextSection && nextSection !== lastSection) {
          lastSection = nextSection;
          options.onSectionChange(nextSection);
        }
      }
    } else if (eventType === 'response.output_text.done') {
      if (!emittedOutputDone) {
        emittedOutputDone = true;
        options.onLifecycleEvent?.({ type: 'output_text_done' });
      }
    } else if (eventType === 'response.completed' && event.response) {
      if (typeof event.response.id === 'string') responseId = event.response.id;
      if (event.response.usage) usage = parseUsage(event.response.usage);
      if (!accumulatedText) {
        accumulatedText = extractOutputTextFromResponseObject(event.response);
        emitSummaryProgress();
      }
    } else if (eventType === 'response.failed' || eventType === 'error') {
      const msg =
        event?.response?.error?.message ||
        event?.error?.message ||
        'OpenAI streaming response failed';
      throw new Error(msg);
    }
  };

  try {
    while (true) {
      if (signal.aborted) {
        const abortErr = new Error('Stream aborted');
        abortErr.name = 'AbortError';
        throw abortErr;
      }

      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const parts = buffer.split(/\r?\n\r?\n/);
      buffer = parts.pop() || '';
      for (const part of parts) {
        processEventBlock(part);
      }
    }

    if (buffer.trim()) {
      processEventBlock(buffer);
    }
  } finally {
    try {
      await reader.cancel();
    } catch {
      // Ignore reader cancel errors
    }
  }

  return {
    responseId,
    outputText: accumulatedText,
    usage,
    latencyMs: Date.now() - started,
  };
}
