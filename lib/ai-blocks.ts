/**
 * Client-safe contract for ChadGPT's structured responses. A block only says which view to show (and, for findings,
 * which validated ids). Every value it displays comes from the deterministic data on the same response.
 */
import type { AiEngineeringFinding, BoardCostSummary, EngineeringFindingSeverity } from './ai-engineering-context';
import type { AiAssistIntent, AiCitation, AiMissingItemSuggestion, GroundedCatalogSuggestion } from './ai-assistant';

export const BLOCK_TYPES = ['metrics', 'cost_breakdown', 'findings', 'product_comparison', 'sources'] as const;
export type ResponseBlockType = (typeof BLOCK_TYPES)[number];

export type ResponseBlock =
  | { type: 'metrics' | 'cost_breakdown' | 'product_comparison' | 'sources' }
  | { type: 'findings'; findingIds: string[] };

export interface BoardCostView {
  groups: Array<{ key: string; label: string; materialCost: number; labourHours: number }>;
  topItems: Array<{ name: string; partNumber: string | null; quantity: number; cost: number }>;
}

export interface BlockData {
  findings?: AiEngineeringFinding[];
  costSummary?: BoardCostSummary | null;
  costBreakdown?: BoardCostView | null;
  groundedCatalogSuggestions?: GroundedCatalogSuggestion[];
  citations?: AiCitation[];
}

const PROBLEMS: ReadonlySet<EngineeringFindingSeverity> = new Set(['conflict', 'warning', 'missing_info']);
export const isProblem = (finding: AiEngineeringFinding) => PROBLEMS.has(finding.severity);

const hasData: Record<ResponseBlockType, (data: BlockData) => boolean> = {
  metrics: (d) => Boolean(d.costSummary && d.costSummary.sellPriceRounded > 0),
  cost_breakdown: (d) => Boolean(d.costBreakdown?.groups.some((g) => g.materialCost > 0)),
  findings: (d) => Boolean(d.findings?.length),
  product_comparison: (d) => Boolean(d.groundedCatalogSuggestions?.length),
  sources: (d) => Boolean(d.citations?.length),
};

/** Fixed reading order, whatever order was requested. */
const ORDER: ResponseBlockType[] = ['findings', 'metrics', 'cost_breakdown', 'product_comparison', 'sources'];

/**
 * Turns requested blocks into ones backed by data. Unknown types, unknown finding ids, duplicates and empty blocks
 * are dropped. Findings about the question itself (`guard:`) and conflicts cannot be left out by the model.
 */
export function resolveBlocks(requested: unknown, data: BlockData): ResponseBlock[] {
  const wanted = new Map<ResponseBlockType, string[]>();
  for (const raw of Array.isArray(requested) ? requested : []) {
    const type = (raw as { type?: unknown })?.type as ResponseBlockType;
    if (!BLOCK_TYPES.includes(type)) continue;
    const ids = (raw as { findingIds?: unknown }).findingIds;
    wanted.set(type, [...(wanted.get(type) ?? []), ...(Array.isArray(ids) ? ids.filter((id) => typeof id === 'string') : [])]);
  }

  const findings = data.findings ?? [];
  const guards = findings.filter((f) => f.id.startsWith('guard:'));
  if (wanted.has('findings') || guards.length) {
    const chosen = new Set(wanted.get('findings') ?? []);
    const asked = wanted.has('findings');
    const ids = findings
      .filter((f) => chosen.has(f.id) || f.id.startsWith('guard:') || (asked && f.severity === 'conflict'))
      .map((f) => f.id);
    if (ids.length) wanted.set('findings', ids);
    else wanted.delete('findings');
  }

  return ORDER.filter((type) => wanted.has(type) && hasData[type](data)).map((type) =>
    type === 'findings' ? { type, findingIds: wanted.get(type)! } : { type }
  );
}

/** The blocks a request calls for when no model chooses them. */
export function defaultBlocks(intent: AiAssistIntent, data: BlockData): ResponseBlock[] {
  const findings = data.findings ?? [];
  const ids = (keep: (f: AiEngineeringFinding) => boolean) => findings.filter(keep).map((f) => f.id);
  const request: Array<{ type: ResponseBlockType; findingIds?: string[] }> = [];
  if (intent === 'cost_breakdown') request.push({ type: 'metrics' }, { type: 'cost_breakdown' });
  else if (intent === 'compatibility' || intent === 'missing_items') {
    request.push({ type: 'findings', findingIds: ids((f) => isProblem(f) || f.severity === 'pass') });
  } else if (intent === 'explain') {
    request.push({ type: 'findings', findingIds: ids((f) => f.severity !== 'pass') });
  }
  request.push({ type: 'product_comparison' }, { type: 'sources' });
  return resolveBlocks(request, data);
}

/** Stored titles that only ever stated a rule. Everything else confirmed is treated as something to check. */
const STORED_INFO = /sheetmetal uplift|cubic modular pricing|price adjustment applied|auto-managed:/i;

/** Replies stored before findings carried a severity. Anything unrecognised is never shown as fine. */
function withSeverity(finding: Partial<AiEngineeringFinding>, index: number): AiEngineeringFinding {
  const severity: EngineeringFindingSeverity = finding.severity
    ?? (finding.status === 'insufficient_information' ? 'missing_info'
      : finding.status === 'possible_omission' ? 'warning'
      : /conflict|incompatible|discrepancy|exceeds/i.test(finding.title ?? '') ? 'conflict'
      : STORED_INFO.test(finding.title ?? '') ? 'info' : 'warning');
  return { ...(finding as AiEngineeringFinding), id: finding.id ?? `stored:${index}`, severity };
}

export interface ResponseView {
  findings: AiEngineeringFinding[];
  blocks: ResponseBlock[];
}

/** Validates a response (live or restored from history) for rendering. */
export function responseView(
  data: Omit<BlockData, 'findings'> & {
    blocks?: unknown;
    findings?: Array<Partial<AiEngineeringFinding>>;
    missingItems?: AiMissingItemSuggestion[];
  }
): ResponseView {
  const findings = (data.findings ?? []).map(withSeverity);
  if (Array.isArray(data.blocks)) return { findings, blocks: resolveBlocks(data.blocks, { ...data, findings }) };

  // Older replies kept omissions in a separate list; show the unmatched ones with the findings.
  for (const [index, item] of (data.missingItems ?? []).entries()) {
    if (findings.some((f) => f.title === item.title)) continue;
    findings.push({
      id: `stored:missing:${index}`, severity: 'warning', status: 'possible_omission',
      title: item.title, detail: item.reason, basis: 'board_data', navigation: null,
    });
  }
  const blocks = resolveBlocks(
    [{ type: 'findings', findingIds: findings.map((f) => f.id) }, { type: 'product_comparison' }, { type: 'sources' }],
    { ...data, findings }
  );
  return { findings, blocks };
}

/** The reply as plain text, including what its views show, for copying. */
export function responseText(data: BlockData & { summary: string }, view: ResponseView): string {
  const money = (value: number) =>
    `$${value.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const parts = [data.summary];
  for (const block of view.blocks) {
    if (block.type === 'findings') {
      parts.push(view.findings
        .filter((f) => block.findingIds.includes(f.id))
        .map((f) => `- ${f.title}${isProblem(f) ? `: ${f.detail}` : ''}`)
        .join('\n'));
    } else if (block.type === 'metrics') {
      const cost = data.costSummary!;
      parts.push([
        `Sell ex GST: ${money(cost.sellPriceRounded)}`,
        `Sell inc GST: ${money(cost.sellPriceIncGst)}`,
        `Effective margin: ${(cost.effectiveMarginPct * 100).toFixed(1)}%`,
        `Material: ${money(cost.materialCost)}`,
        `Labour: ${money(cost.labourCost)} (${cost.labourHours.toFixed(1)} h)`,
      ].join('\n'));
    } else if (block.type === 'cost_breakdown') {
      parts.push(data.costBreakdown!.groups.map((g) => `- ${g.label}: ${money(g.materialCost)}`).join('\n'));
    } else if (block.type === 'product_comparison') {
      parts.push(data.groundedCatalogSuggestions!
        .map((p) => `- ${p.partNumber}: ${p.description}, ${money(p.unitPrice)}${p.matchStatus === 'review' ? ' (needs review)' : ''}`)
        .join('\n'));
    }
  }
  return parts.filter(Boolean).join('\n\n');
}
