import { runPreview } from './reconciliation';
import type { PreviewSnapshot } from './reconciliation';
import { parseReferences } from './references';
import { SupplierApiError } from './schneider-response';
import type { SupplierProductDetail } from './schneider-response';

const required = [
  'SCHNEIDER_API_BASE_URL', 'SCHNEIDER_CLIENT_ID', 'SCHNEIDER_CLIENT_SECRET', 'SCHNEIDER_SUPPLIER_ID',
  'SCHNEIDER_SUPPLIER_ID_TYPE', 'SCHNEIDER_CUSTOMER_ID', 'SCHNEIDER_CUSTOMER_ID_TYPE',
] as const;
const batchSize = 5;

/** Reports setting names and the target environment only. Values never leave the server. */
export function schneiderStatus(env: Readonly<Record<string, string | undefined>> = process.env) {
  const missing: string[] = required.filter(name => !env[name]?.trim());
  const environment = env.SCHNEIDER_API_BASE_URL?.includes('api.qa.se.com') ? 'QA'
    : env.SCHNEIDER_API_BASE_URL?.includes('api.se.com') ? 'Production' : 'Not recognised';
  return { configured: missing.length === 0, missing, environment, settings: required.length };
}

export function describeSupplierError(error: unknown): { code: string; status?: number; message: string } {
  if (!(error instanceof SupplierApiError)) {
    return { code: 'PREVIEW_FAILED', message: 'The preview could not be completed. Nothing was changed.' };
  }
  const message = {
    INVALID_CONFIG: 'Schneider settings are missing or invalid on the server.',
    INVALID_REQUEST: 'Schneider rejected the shape of the request.',
    INVALID_RESPONSE: 'Schneider returned a response Q2C could not read.',
    BUYER_UNAUTHORIZED: 'Schneider does not authorise this supplier and buyer combination. Check the buyer identifier.',
    HTTP_ERROR: error.status === 429 ? 'Schneider is rate limiting requests. Wait before trying again.'
      : error.status === 401 || error.status === 403 ? 'Schneider refused the credentials.'
        : 'Schneider returned an error.',
    TIMEOUT: 'Schneider did not respond in time.',
    NETWORK_ERROR: 'Q2C could not reach Schneider.',
    CANCELLED: 'The request was cancelled.',
    PRICE_UNAVAILABLE: 'Schneider returned no usable price for this product.',
    BUDGET_EXHAUSTED: 'Q2C’s daily Schneider request allowance is used up.',
  }[error.code];
  return { code: error.code, status: error.status, message };
}

export interface PreviewRunSummary {
  requested: number;
  returned: number;
  matched: number;
  stopReason: string | null;
  complete: boolean;
}

interface Dependencies {
  getClient: () => { getProducts(references: readonly string[], signal?: AbortSignal): Promise<SupplierProductDetail[]> };
  readSnapshot: (references: readonly string[]) => Promise<{ manufacturerId: string; snapshot: PreviewSnapshot }>;
  previewMetadata?: (preview: ReturnType<typeof import('./reconciliation').makePreview>, products: readonly SupplierProductDetail[]) => unknown;
  issueTicket?: (actorId: string, preview: ReturnType<typeof import('./reconciliation').makePreview>, products: readonly SupplierProductDetail[]) => string | undefined;
  record: (summary: PreviewRunSummary, actorId: string) => Promise<void>;
}

const problem = (status: number, code: string, message: string) => Response.json({ code, message }, { status });

/** Streams newline-delimited JSON: `progress` events, then one `result` or `error`. Reads only. */
export function createPreviewHandler({ getClient, readSnapshot, record, issueTicket, previewMetadata }: Dependencies) {
  let running = false;

  return async function preview(request: Request, actorId: string): Promise<Response> {
    const body: unknown = await request.json().catch(() => null);
    const input = (body as { references?: unknown } | null)?.references;
    if (!Array.isArray(input) || input.some(value => typeof value !== 'string')) {
      return problem(400, 'INVALID_REQUEST', 'Send a list of product references.');
    }
    const { references, error } = parseReferences(input.join('\n'));
    if (error) return problem(400, 'INVALID_REQUEST', error);
    let client: ReturnType<Dependencies['getClient']>;
    try {
      client = getClient();
    } catch (failure) {
      return Response.json(describeSupplierError(failure), { status: 503 });
    }
    if (running) return problem(409, 'PREVIEW_RUNNING', 'Another preview is running. Try again when it finishes.');
    running = true;

    const controller = new AbortController();
    const abort = () => controller.abort();
    request.signal.addEventListener('abort', abort, { once: true });
    const encoder = new TextEncoder();

    const stream = new ReadableStream<Uint8Array>({
      start(output) {
        const send = (event: object) => {
          if (!controller.signal.aborted) output.enqueue(encoder.encode(JSON.stringify(event) + '\n'));
        };
        const run = async () => {
          send({ type: 'progress', attempted: 0, planned: Math.ceil(references.length / batchSize) });
          const baseline = await readSnapshot(references);
          let evidence: readonly SupplierProductDetail[] = [];
          const result = await runPreview(references, client, async scope => {
            const latest = await readSnapshot(scope);
            if (latest.manufacturerId !== baseline.manufacturerId) throw new Error('MANUFACTURER_IDENTITY_CHANGED');
            return latest.snapshot;
          }, {
            manufacturerId: baseline.manufacturerId, batchSize, signal: controller.signal,
            onEvidence: products => { evidence = products; },
            onProgress: (attempted, planned) => send({ type: 'progress', attempted, planned }),
          });
          const { requested, returned, matched, stopReason, complete } = result.summary;
          await record({ requested, returned, matched, stopReason, complete }, actorId);
          const ticket = !controller.signal.aborted && complete ? issueTicket?.(actorId, result, evidence) : undefined;
          send({ type: 'result', preview: result, ticket, metadata: previewMetadata?.(result, evidence) });
        };
        void run()
          .catch(failure => {
            console.error('Supplier preview failed', failure instanceof SupplierApiError ? failure.code : (failure as Error)?.name);
            send({ type: 'error', ...describeSupplierError(failure) });
          })
          .finally(() => {
            running = false;
            request.signal.removeEventListener('abort', abort);
            if (!controller.signal.aborted) output.close();
          });
      },
      cancel: abort,
    });

    return new Response(stream, {
      headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  };
}
