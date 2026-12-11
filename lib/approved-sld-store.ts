/**
 * Pure, browser-safe persistence helpers for explicitly approved SLD requirements
 * per board (stored in `Board.descriptionOptions.approvedSldRequirements`).
 *
 * Unreviewed AI extractions are NEVER stored here and NEVER treated as confirmed
 * electrical topology until the estimator explicitly approves them.
 */
import type { Board } from '@/context/QuoteContext';
import type { SldExtractedBoard } from '@/lib/sld-requirements-model';

export interface ApprovedSldRecord {
  approvedAt: string;
  sourceFilename: string;
  board: SldExtractedBoard;
}

function parseOpts(raw: Board['descriptionOptions']): Record<string, unknown> {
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

export function getApprovedSldRequirements(
  board: Pick<Board, 'descriptionOptions'> | null | undefined
): ApprovedSldRecord | null {
  if (!board) return null;
  const opts = parseOpts(board.descriptionOptions);
  const raw = opts.approvedSldRequirements;
  if (!raw || typeof raw !== 'object') return null;
  const rec = raw as Record<string, unknown>;
  if (!rec.board || typeof rec.board !== 'object') return null;
  return {
    approvedAt: typeof rec.approvedAt === 'string' ? rec.approvedAt : '',
    sourceFilename: typeof rec.sourceFilename === 'string' ? rec.sourceFilename : 'Approved SLD',
    board: rec.board as SldExtractedBoard,
  };
}

export function withApprovedSldRequirements(
  board: Pick<Board, 'descriptionOptions'>,
  sldBoard: SldExtractedBoard,
  sourceFilename: string
): Record<string, unknown> {
  const opts = parseOpts(board.descriptionOptions);
  const record: ApprovedSldRecord = {
    approvedAt: new Date().toISOString(),
    sourceFilename: sourceFilename || 'Approved SLD',
    board: sldBoard,
  };
  return {
    ...opts,
    approvedSldRequirements: record,
  };
}

export function withoutApprovedSldRequirements(
  board: Pick<Board, 'descriptionOptions'>
): Record<string, unknown> {
  const opts = parseOpts(board.descriptionOptions);
  const next = { ...opts };
  delete next.approvedSldRequirements;
  return next;
}
