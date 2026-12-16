/**
 * Client-safe presentation rules for ChadGPT. Model identifiers, API names,
 * token counts and timings stay in persisted telemetry and are never worded into conversations.
 */
import type { AiActivityEvent, AiAssistIntent } from './ai-assistant';

export type AiActivityStep = AiActivityEvent;

export function activityTitle(step: AiActivityStep): string {
  if (step.kind === 'model_streaming') {
    if (step.state === 'completed') return 'Prepared response';
    if (step.state === 'error') return 'AI response unavailable';
    if (step.state === 'aborted') return 'Response stopped';
    if (step.label.startsWith('Reasoning')) return 'Analysing requirements';
    if (step.label.startsWith('Streaming')) return 'Writing response';
    if (step.label.startsWith('Structuring')) return 'Structuring findings';
    if (step.label.startsWith('Preparing catalogue')) return 'Preparing catalogue search';
    return 'Preparing response';
  }
  if (step.kind === 'catalog_search') {
    if (step.state === 'running') return 'Searching catalogue';
    if (step.state === 'completed') return 'Searched catalogue';
    return step.state === 'error' ? 'Catalogue search failed' : 'Catalogue search stopped';
  }
  return step.label;
}

export function activityDetail(step: AiActivityStep): string | undefined {
  // Model-step details carry provider, token and latency text.
  if (step.kind === 'model_streaming' || !step.detail) return undefined;
  const detail = step.detail
    .split(' · ')
    .filter((part) => !/\btokens?\b|\b\d+\s?ms\b/i.test(part))
    .join(' · ')
    // The extraction step ends "... with <configured model>...", whatever the model is called.
    .replace(step.kind === 'attachment_extract' ? / with \S+?\.{3}$/ : /$^/, '');
  return detail ? friendlyAssistantError(detail) : undefined;
}

export function friendlyAssistantError(message: string): string {
  return /openai|responses api|gpt-|\bHTTP \d{3}\b|api key/i.test(message)
    ? 'ChadGPT could not complete this request. Please retry.'
    : message;
}

/** Incremental server-sent event parser: emits each event as soon as its block is complete. */
// Event payloads are untyped JSON; callers narrow them by event name.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function createSseParser(onEvent: (event: string, data: any) => void) {
  let buffer = '';

  const emit = (block: string) => {
    let event = 'message';
    const data: string[] = [];
    for (const line of block.split(/\r?\n/)) {
      if (line.startsWith('event:')) event = line.slice(6).trim();
      else if (line.startsWith('data:')) data.push(line.slice(5).trim());
    }
    if (data.length === 0) return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(data.join('\n'));
    } catch {
      return;
    }
    onEvent(event, parsed);
  };

  return {
    push(chunk: string) {
      buffer += chunk;
      const blocks = buffer.split(/\r?\n\r?\n/);
      buffer = blocks.pop() || '';
      blocks.forEach(emit);
    },
    flush() {
      if (buffer.trim()) emit(buffer);
      buffer = '';
    },
  };
}

/**
 * Prompt to resend for an assistant turn restored from history. Attachment turns return
 * nothing because the file is not stored and cannot be resent.
 */
export function retryPromptFor(
  turns: Array<{ role: 'user' | 'assistant'; text?: string; attachmentName?: string }>,
  assistantIndex: number
): string | undefined {
  const previous = turns[assistantIndex - 1];
  if (!previous || previous.role !== 'user' || previous.attachmentName) return undefined;
  return previous.text || undefined;
}

const PRODUCT_WORDS = /\b(recommend|suggest|find|search|show me|compare|alternatives?|options?|equivalent|replacement|which|need|looking for|select|add)\b/i;
const DEVICE_WORDS = /\b(mccb|mcb|acb|ats|rcbo|rcd|isolator|main switch|changeover|meter|contactor|spd|surge|current transformer|cts?|fuse|busbar|enclosure|breaker|trip unit|nsx\w*|product|part)\b|\b\d+\s?(a|ka)\b/i;

/** Whether the estimator is asking for a catalogue product, rather than about the board. */
export function isProductRequest(prompt: string, intent: AiAssistIntent): boolean {
  if (intent === 'cost_breakdown' || intent === 'explain') return false;
  return PRODUCT_WORDS.test(prompt) && DEVICE_WORDS.test(prompt);
}

const SPEC_VALUES = [/\bIP\d{2}\b/i, /\bForm\s*\d/i, /\b\d+\s*kA\b/i, /\b\d+\s*A\b/i, /\b(outdoor|indoor)\b/i, /\b(cubic|custom)\b/i];

/** Intent of a typed message. Suggestion buttons state theirs explicitly. */
export function intentFor(prompt: string): AiAssistIntent {
  if (/\b(extract|SLD)\b/i.test(prompt)) return 'extract_spec';
  if (/\b(change|set|update|convert|switch|apply)\b.*\b(to|as)\b/i.test(prompt) && SPEC_VALUES.some((p) => p.test(prompt))) {
    return 'extract_spec';
  }
  if (isProductRequest(prompt, 'general')) return 'general';
  if (/\b(cost|price|pricing|margin|sell|total|how much|labour)\b/i.test(prompt)) return 'cost_breakdown';
  if (/\b(review|check|compatib\w*|incompatib\w*|conflict\w*|missing|omission\w*)\b/i.test(prompt)) return 'compatibility';
  // Several ratings and no question reads as pasted specification text.
  if (!prompt.includes('?') && SPEC_VALUES.filter((p) => p.test(prompt)).length >= 3) return 'extract_spec';
  return 'general';
}

export function buildSuggestions({
  boardName,
  itemCount,
  missingItemCount,
}: {
  boardName: string;
  itemCount: number;
  missingItemCount: number;
}): Array<{ label: string; prompt: string; intent: AiAssistIntent }> {
  if (itemCount === 0) {
    return [
      { label: "What's needed?", prompt: `What is needed to start estimating ${boardName}?`, intent: 'missing_items' },
      { label: 'Explain setup', prompt: `Explain the board setup on ${boardName}`, intent: 'explain' },
    ];
  }

  const suggestions: Array<{ label: string; prompt: string; intent: AiAssistIntent }> = [
    { label: 'Review board', prompt: `Review ${boardName} configuration, compatibility and possible omissions`, intent: 'compatibility' },
    { label: 'Cost breakdown', prompt: `Break down the cost, uplift, labour and margin on ${boardName}`, intent: 'cost_breakdown' },
    { label: 'Auto items', prompt: `Explain the automatic items and dependencies on ${boardName}`, intent: 'explain' },
  ];
  if (missingItemCount > 0) {
    suggestions.unshift({ label: 'Missing items', prompt: `Explain the missing items on ${boardName}`, intent: 'missing_items' });
  }
  return suggestions.slice(0, 3);
}
