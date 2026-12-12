export interface EmbeddingProvider {
  model: string;
  dimensions: number;
  embed(texts: string[], signal?: AbortSignal): Promise<{ vectors: number[][]; tokens: number }>;
}

interface ProviderOptions { model: string; dimensions: number; fetchImpl?: typeof fetch }

async function post<T>(url: string, body: unknown, headers: Record<string, string>, fetchImpl: typeof fetch, signal?: AbortSignal): Promise<T> {
  const response = await fetchImpl(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body), signal });
  if (!response.ok) throw new Error(`Embedding request failed with status ${response.status}`);
  return await response.json() as T;
}

function checked(vectors: number[][], count: number, dimensions: number): number[][] {
  if (vectors.length !== count || vectors.some(vector => vector.length !== dimensions)) throw new Error('Embedding response has unexpected count or dimensions');
  return vectors;
}

/** Sends text to OpenAI. Only for content that is permitted to leave the organisation. */
export function openAiProvider(options: ProviderOptions & { apiKey: string }): EmbeddingProvider {
  const { apiKey, model, dimensions, fetchImpl = fetch } = options;
  return {
    model, dimensions,
    async embed(texts, signal) {
      const body = await post<{ data: { index: number; embedding: number[] }[]; usage: { total_tokens: number } }>(
        'https://api.openai.com/v1/embeddings', { model, input: texts, dimensions }, { Authorization: `Bearer ${apiKey}` }, fetchImpl, signal);
      const vectors = [...body.data].sort((a, b) => a.index - b.index).map(entry => entry.embedding);
      return { vectors: checked(vectors, texts.length, dimensions), tokens: body.usage.total_tokens };
    },
  };
}

/** A model served on the same network; text does not leave it. */
export function ollamaProvider(options: ProviderOptions & { baseUrl?: string }): EmbeddingProvider {
  const { model, dimensions, baseUrl = 'http://127.0.0.1:11434', fetchImpl = fetch } = options;
  return {
    model, dimensions,
    async embed(texts, signal) {
      const body = await post<{ embeddings: number[][]; prompt_eval_count?: number }>(`${baseUrl}/api/embed`, { model, input: texts }, {}, fetchImpl, signal);
      return { vectors: checked(body.embeddings, texts.length, dimensions), tokens: body.prompt_eval_count ?? 0 };
    },
  };
}
