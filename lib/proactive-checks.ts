/**
 * Pure, browser-safe consolidated proactive estimating checks engine.
 * Reuses `buildBoardEngineeringContext` (which itself consolidates guided
 * validation, Custom/Cubic compatibility, and deterministic pricing) to avoid
 * duplicate rule engines. Supports:
 * - Confirmed conflicts, possible omissions, insufficient information & passed checks
 * - Targeted per-check data fingerprints for automatic acknowledgement invalidation
 * - Board-state fingerprinting for on-demand AI review caching & staleness detection
 * - Persistence inside `Board.descriptionOptions` (preserving existing keys)
 */
import type { Board } from '@/context/QuoteContext';
import {
  buildBoardEngineeringContext,
  DEFAULT_COMMERCIAL_SETTINGS,
  type AiEngineeringFinding,
  type EngineeringFindingBasis,
  type EstimatingNavigationTarget,
  type QuoteCommercialContext,
  type QuoteCommercialSettings,
} from '@/lib/ai-engineering-context';
import type { EstimatingCategoryId } from '@/lib/estimating-sheet-model';

export type ProactiveCheckStatus =
  | 'confirmed_conflict'
  | 'possible_omission'
  | 'insufficient_information'
  | 'passed';

export interface CheckAcknowledgementRecord {
  reason: string;
  fingerprint: string;
  acknowledgedAt: string;
}

export interface ProactiveCheckItem {
  id: string;
  status: ProactiveCheckStatus;
  title: string;
  detail: string;
  basis: EngineeringFindingBasis;
  categoryId?: EstimatingCategoryId;
  navigation?: EstimatingNavigationTarget | null;
  fingerprint: string;
  acknowledged: boolean;
  acknowledgement: CheckAcknowledgementRecord | null;
}

export interface CachedAiReviewRecord {
  fingerprint: string;
  generatedAt: string;
  model: string;
  summary: string;
  findings: AiEngineeringFinding[];
  disclaimer: string;
  totalTokens?: number;
}

export interface ProactiveBoardCheckReport {
  boardId: string;
  boardName: string;
  boardFingerprint: string;
  checks: ProactiveCheckItem[];
  counts: {
    confirmedConflicts: number;
    possibleOmissions: number;
    insufficientInfo: number;
    passed: number;
    acknowledged: number;
    activeAttention: number;
  };
  activeByCategory: Record<EstimatingCategoryId, number>;
}

function stableHash(input: string): string {
  // Fast deterministic FNV-1a 32-bit hash (browser + Node safe, zero crypto dependency)
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

function parseDescriptionOptions(
  raw: Board['descriptionOptions']
): Record<string, unknown> {
  if (!raw) return {};
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }
  return typeof raw === 'object' ? { ...(raw as Record<string, unknown>) } : {};
}

export function computeBoardStateFingerprint(
  board: Pick<Board, 'id' | 'config' | 'items' | 'isOptional'>,
  settings?: Partial<QuoteCommercialSettings> | null
): string {
  const s = { ...DEFAULT_COMMERCIAL_SETTINGS, ...(settings || {}) };
  const itemsSig = (board.items || [])
    .map((it) =>
      [
        it.id,
        it.partNumber || it.name,
        it.category,
        it.subcategory || '',
        Number(it.quantity) || 0,
        Number(it.unitPrice) || 0,
        Number(it.labourHours) || 0,
        Boolean(it.isSheetmetal),
        Boolean(it.isSystemManaged),
      ].join('|')
    )
    .sort()
    .join(';');

  const configSig =
    typeof board.config === 'string'
      ? board.config
      : JSON.stringify(board.config || {});

  const settingsSig = [
    s.labourRate,
    s.consumablesPct,
    s.overheadPct,
    s.engineeringPct,
    s.targetMarginPct,
    s.gstPct,
    s.roundingIncrement,
    s.minMarginAlertPct ?? 0.05,
    s.copperPricePerKg,
  ].join('|');

  return stableHash(`${board.id}::${Boolean(board.isOptional)}::${configSig}::${itemsSig}::${settingsSig}`);
}

export function getPersistedCheckAcknowledgements(
  board: Pick<Board, 'descriptionOptions'>
): Record<string, CheckAcknowledgementRecord> {
  const opts = parseDescriptionOptions(board.descriptionOptions);
  const raw = opts.checkAcknowledgements;
  if (!raw || typeof raw !== 'object') return {};

  const out: Record<string, CheckAcknowledgementRecord> = {};
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    if (!val || typeof val !== 'object') continue;
    const rec = val as Record<string, unknown>;
    if (
      typeof rec.reason === 'string' &&
      rec.reason.trim().length > 0 &&
      typeof rec.fingerprint === 'string' &&
      rec.fingerprint.length > 0
    ) {
      out[key] = {
        reason: rec.reason.trim(),
        fingerprint: rec.fingerprint,
        acknowledgedAt:
          typeof rec.acknowledgedAt === 'string'
            ? rec.acknowledgedAt
            : new Date(0).toISOString(),
      };
    }
  }
  return out;
}

export function withCheckAcknowledgement(
  board: Pick<Board, 'descriptionOptions'>,
  checkId: string,
  fingerprint: string,
  reason: string
): Record<string, unknown> {
  const cleanReason = reason.trim();
  if (!cleanReason) {
    throw new Error('An acknowledgement reason is required.');
  }
  const opts = parseDescriptionOptions(board.descriptionOptions);
  const existing = getPersistedCheckAcknowledgements(board);
  return {
    ...opts,
    checkAcknowledgements: {
      ...existing,
      [checkId]: {
        reason: cleanReason.slice(0, 300),
        fingerprint,
        acknowledgedAt: new Date().toISOString(),
      },
    },
  };
}

export function withoutCheckAcknowledgement(
  board: Pick<Board, 'descriptionOptions'>,
  checkId: string
): Record<string, unknown> {
  const opts = parseDescriptionOptions(board.descriptionOptions);
  const existing = getPersistedCheckAcknowledgements(board);
  const next = { ...existing };
  delete next[checkId];
  return {
    ...opts,
    checkAcknowledgements: next,
  };
}

export function getCachedAiReview(
  board: Pick<Board, 'descriptionOptions'>,
  currentBoardFingerprint: string
): { cache: CachedAiReviewRecord | null; isStale: boolean } {
  const opts = parseDescriptionOptions(board.descriptionOptions);
  const raw = opts.aiReviewCache;
  if (!raw || typeof raw !== 'object') {
    return { cache: null, isStale: false };
  }
  const rec = raw as Record<string, unknown>;
  if (typeof rec.fingerprint !== 'string' || typeof rec.summary !== 'string') {
    return { cache: null, isStale: false };
  }
  const cache: CachedAiReviewRecord = {
    fingerprint: rec.fingerprint,
    generatedAt: typeof rec.generatedAt === 'string' ? rec.generatedAt : '',
    model: typeof rec.model === 'string' ? rec.model : 'reasoning',
    summary: rec.summary,
    findings: Array.isArray(rec.findings) ? (rec.findings as AiEngineeringFinding[]) : [],
    disclaimer:
      typeof rec.disclaimer === 'string'
        ? rec.disclaimer
        : 'Advisory only. Does not modify quotation data or certify engineering compliance.',
    totalTokens: typeof rec.totalTokens === 'number' ? rec.totalTokens : undefined,
  };
  return {
    cache,
    isStale: cache.fingerprint !== currentBoardFingerprint,
  };
}

export function withCachedAiReview(
  board: Pick<Board, 'descriptionOptions'>,
  entry: CachedAiReviewRecord
): Record<string, unknown> {
  const opts = parseDescriptionOptions(board.descriptionOptions);
  return {
    ...opts,
    aiReviewCache: entry,
  };
}

function isInformationalRuleNote(finding: AiEngineeringFinding): boolean {
  // Purely informational pricing/auto-rule confirmations (uplift, price adjustment, auto-managed item)
  // belong under Passed Checks rather than Confirmed Conflicts!
  return (
    finding.status === 'confirmed' &&
    (/sheetmetal uplift|cubic modular pricing|price adjustment applied|auto-managed:/i.test(
      finding.title
    ))
  );
}

function buildCheckIdAndFingerprint(
  finding: AiEngineeringFinding,
  board: Board,
  boardFingerprint: string
): { id: string; fingerprint: string } {
  if (finding.navigation?.itemId) {
    const item = (board.items || []).find((i) => i.id === finding.navigation?.itemId);
    const itemSig = item
      ? `${item.id}:${item.partNumber || item.name}:${Number(item.quantity)}:${Number(item.unitPrice)}:${item.subcategory || ''}:${typeof board.config === 'string' ? board.config : JSON.stringify(board.config || {})}`
      : boardFingerprint;
    return {
      id: `item:${finding.navigation.itemId}:${stableHash(finding.title.toLowerCase())}`,
      fingerprint: stableHash(itemSig),
    };
  }
  const slug = finding.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
  return {
    id: `rule:${slug}`,
    fingerprint: boardFingerprint,
  };
}

export function evaluateProactiveBoardChecks(params: {
  board: Board;
  quoteContext?: QuoteCommercialContext | null;
  settings?: Partial<QuoteCommercialSettings> | null;
}): ProactiveBoardCheckReport {
  const { board, quoteContext } = params;
  const effectiveSettings: QuoteCommercialSettings = {
    ...DEFAULT_COMMERCIAL_SETTINGS,
    ...(quoteContext?.settings || {}),
    ...(params.settings || {}),
  };

  const resolvedQuoteContext: QuoteCommercialContext = quoteContext || {
    quoteId: board.quoteId,
    boardCount: 1,
    optionalBoardCount: board.isOptional ? 1 : 0,
    settings: effectiveSettings,
  };

  const boardFingerprint = computeBoardStateFingerprint(board, effectiveSettings);
  const engCtx = buildBoardEngineeringContext({
    board,
    quoteContext: resolvedQuoteContext,
  });

  const savedAcks = getPersistedCheckAcknowledgements(board);
  const checks: ProactiveCheckItem[] = [];
  const seenIds = new Set<string>();

  for (const f of engCtx.findings) {
    const status: ProactiveCheckStatus = isInformationalRuleNote(f)
      ? 'passed'
      : f.status === 'confirmed'
      ? 'confirmed_conflict'
      : f.status === 'possible_omission'
      ? 'possible_omission'
      : 'insufficient_information';

    const { id, fingerprint } = buildCheckIdAndFingerprint(f, board, boardFingerprint);
    if (seenIds.has(id)) continue;
    seenIds.add(id);

    const ackRecord = savedAcks[id] || null;
    // Automatically invalidate acknowledgement if the check's data fingerprint changed!
    const isAckValid =
      status !== 'passed' &&
      Boolean(ackRecord) &&
      ackRecord?.fingerprint === fingerprint;

    checks.push({
      id,
      status,
      title: f.title,
      detail: f.detail,
      basis: f.basis,
      categoryId: f.navigation?.categoryId,
      navigation: f.navigation || null,
      fingerprint,
      acknowledged: isAckValid,
      acknowledgement: isAckValid ? ackRecord : null,
    });
  }

  // Add explicit Passed Checks where rules evaluated cleanly (zero conflicts / clear state)
  const hasIncompleteSetup = checks.some(
    (c) =>
      c.status === 'insufficient_information' &&
      /incomplete board setup|historical quotation/i.test(c.title)
  );
  if (!hasIncompleteSetup) {
    checks.push({
      id: 'passed:board-setup-complete',
      status: 'passed',
      title: 'Board Setup specifications complete',
      detail: `${board.name} has enclosure type, current rating, fault rating, IP rating and form of segregation populated.`,
      basis: 'board_data',
      navigation: { stage: 'setup', label: 'View Board Setup' },
      fingerprint: boardFingerprint,
      acknowledged: false,
      acknowledgement: null,
    });
  }

  const hasEnclosureConflict = checks.some(
    (c) => c.status === 'confirmed_conflict' && /incompatible|outdoor location/i.test(c.title)
  );
  if (!engCtx.isHistoricalQuotation && engCtx.enclosureType && !hasEnclosureConflict) {
    checks.push({
      id: 'passed:enclosure-compatibility',
      status: 'passed',
      title: `${engCtx.enclosureType} enclosure & item compatibility clear`,
      detail: `No conflicting Custom/Cubic enclosure or busbar items detected on ${board.name}.`,
      basis: 'q2c_rule',
      navigation: { stage: 'estimating', categoryId: 'basics', label: 'View Basics' },
      fingerprint: boardFingerprint,
      acknowledged: false,
      acknowledgement: null,
    });
  }

  const hasLowMargin = checks.some(
    (c) => c.status === 'confirmed_conflict' && /margin/i.test(c.title)
  );
  if (engCtx.costBreakdown.summary.sellPriceRounded > 0 && !hasLowMargin) {
    checks.push({
      id: 'passed:commercial-margin',
      status: 'passed',
      title: 'Commercial margin within threshold',
      detail: `Effective margin is ${(engCtx.costBreakdown.summary.effectiveMarginPct * 100).toFixed(1)}%, above the ${((effectiveSettings.minMarginAlertPct ?? 0.05) * 100).toFixed(1)}% alert threshold.`,
      basis: 'pricing_calc',
      navigation: { stage: 'review', label: 'Open Review & Export' },
      fingerprint: boardFingerprint,
      acknowledged: false,
      acknowledgement: null,
    });
  }

  const activeByCategory: Record<EstimatingCategoryId, number> = {
    basics: 0,
    circuit_breakers: 0,
    special_circuit_breakers: 0,
    miscellaneous: 0,
    switches: 0,
    busbars: 0,
  };

  let confirmedConflicts = 0;
  let possibleOmissions = 0;
  let insufficientInfo = 0;
  let passed = 0;
  let acknowledged = 0;

  for (const c of checks) {
    if (c.status === 'passed') {
      passed++;
      continue;
    }
    if (c.acknowledged) {
      acknowledged++;
      continue;
    }
    if (c.status === 'confirmed_conflict') confirmedConflicts++;
    else if (c.status === 'possible_omission') possibleOmissions++;
    else if (c.status === 'insufficient_information') insufficientInfo++;

    if (
      c.categoryId &&
      (c.status === 'confirmed_conflict' || c.status === 'possible_omission')
    ) {
      activeByCategory[c.categoryId] = (activeByCategory[c.categoryId] || 0) + 1;
    }
  }

  return {
    boardId: board.id,
    boardName: board.name,
    boardFingerprint,
    checks,
    counts: {
      confirmedConflicts,
      possibleOmissions,
      insufficientInfo,
      passed,
      acknowledged,
      activeAttention: confirmedConflicts + possibleOmissions,
    },
    activeByCategory,
  };
}
