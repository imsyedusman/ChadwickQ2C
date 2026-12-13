/**
 * Pure, browser-safe structured SLD & specification requirements model.
 * Designed for:
 * 1. Editable estimator review before mutating Board Setup or Estimating items
 * 2. Multi-board, multi-page PDF / drawing extraction with page evidence & uncertainty
 * 3. Canonical structured requirements input for future drawing generation
 */
import type { AiPreselectionPatch } from '@/lib/ai-assistant';

export type SldConfidenceStatus = 'explicit' | 'inferred' | 'ambiguous' | 'missing';

export interface SldExtractedField<T = string> {
  value: T | null;
  status: SldConfidenceStatus;
  sourcePage: number | null;
  evidence: string | null;
  note?: string | null;
}

export interface SldMatchedCatalogProduct {
  id: string;
  partNumber: string;
  description: string;
  category: string;
  subcategory: string;
  unitPrice: number;
  labourHours: number;
  matchReasons: string[];
  /** 'review' when the product does not settle every specification of the device. */
  matchStatus?: 'confirmed' | 'review';
  dependencies: string[];
  isComposite: boolean;
  pairedBasePartNumber: string | null;
  /** Set when the manufacturer has discontinued the product. */
  lifecycleWarning?: string;
  /** Specifications backed by reviewed manufacturer data: 'verified' or 'conflicting'. */
  verifiedSpecs?: string[];
}

export type SldDeviceRole =
  | 'incomer'
  | 'outgoing_feeder'
  | 'bus_coupler'
  | 'metering'
  | 'spd'
  | 'ats'
  | 'accessory'
  | 'other';

export interface SldExtractedDevice {
  id: string;
  role: SldDeviceRole;
  label: string;
  deviceType: string;
  ratingAmps: number | null;
  poles: '1P' | '2P' | '3P' | '4P' | null;
  breakingCapacityKa: number | null;
  tripUnit: 'TM' | 'ELECT' | null;
  quantity: number;
  quantityStatus: SldConfidenceStatus;
  brand: string | null;
  specifiedPartNumber: string | null;
  status: SldConfidenceStatus;
  sourcePage: number | null;
  evidence: string | null;
  searchQuery: string;
  matchedCatalogProducts: SldMatchedCatalogProduct[];
}

export interface SldRequirementConflict {
  field: string;
  detail: string;
  sourcePages: number[];
}

export interface SldExtractedBoardRequirements {
  location: SldExtractedField<'Indoor' | 'Outdoor'>;
  enclosureType: SldExtractedField<'Custom' | 'Cubic'>;
  ipRating: SldExtractedField<string>;
  form: SldExtractedField<string>;
  faultRating: SldExtractedField<string>;
  currentRating: SldExtractedField<string>;
  ctMetering: SldExtractedField<'Yes' | 'No'>;
  spd: SldExtractedField<'Yes' | 'No'>;
}

export interface SldExtractedBoard {
  boardKey: string;
  boardName: string;
  boardType: string | null;
  sourcePages: number[];
  requirements: SldExtractedBoardRequirements;
  devices: SldExtractedDevice[];
  conflicts: SldRequirementConflict[];
  missingSpecifications: string[];
  notes: string[];
}

export interface SldExtractionDocument {
  documentHash: string;
  filename: string;
  mimeType: string;
  pageCountEstimate: number | null;
  summary: string;
  boards: SldExtractedBoard[];
  uncertainties: string[];
  conflicts: Array<SldRequirementConflict & { boardKey: string | null }>;
  disclaimer: string;
}

export const SLD_MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB
export const SLD_ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
  'text/plain',
]);

/**
 * Validates actual file magic bytes against the declared MIME type so spoofed
 * executables, HTML scripts, or corrupt binaries are rejected before processing.
 */
export function validateUploadFileHeader(
  bytes: Uint8Array,
  declaredMime: string
): { valid: boolean; reason?: string } {
  if (!SLD_ALLOWED_MIME_TYPES.has(declaredMime)) {
    return {
      valid: false,
      reason: 'Unsupported file type. Upload a PDF, PNG, JPEG, WebP, or plain text file.',
    };
  }
  if (!bytes || bytes.length === 0) {
    return { valid: false, reason: 'Uploaded file is empty.' };
  }
  if (bytes.length > SLD_MAX_UPLOAD_BYTES) {
    return { valid: false, reason: 'Uploaded file exceeds the 10 MB limit.' };
  }

  if (declaredMime === 'application/pdf') {
    // Allow optional leading whitespace/BOM before %PDF-
    const head = Buffer.from(bytes.subarray(0, 16)).toString('latin1');
    if (!head.includes('%PDF-')) {
      return { valid: false, reason: 'File header does not match a valid PDF document.' };
    }
    return { valid: true };
  }

  if (declaredMime === 'image/png') {
    const isPng =
      bytes.length >= 8 &&
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a;
    return isPng
      ? { valid: true }
      : { valid: false, reason: 'File header does not match a valid PNG image.' };
  }

  if (declaredMime === 'image/jpeg') {
    const isJpeg = bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    return isJpeg
      ? { valid: true }
      : { valid: false, reason: 'File header does not match a valid JPEG image.' };
  }

  if (declaredMime === 'image/webp') {
    const riff = Buffer.from(bytes.subarray(0, 4)).toString('latin1');
    const webp = Buffer.from(bytes.subarray(8, 12)).toString('latin1');
    return bytes.length >= 12 && riff === 'RIFF' && webp === 'WEBP'
      ? { valid: true }
      : { valid: false, reason: 'File header does not match a valid WebP image.' };
  }

  if (declaredMime === 'text/plain') {
    // Reject binary payloads containing NUL bytes
    const sampleLen = Math.min(bytes.length, 4096);
    for (let i = 0; i < sampleLen; i++) {
      if (bytes[i] === 0x00) {
        return { valid: false, reason: 'Text file appears to contain binary data.' };
      }
    }
    return { valid: true };
  }

  return { valid: false, reason: 'Unsupported file type.' };
}

/**
 * Builds a sanitized AiPreselectionPatch from an extracted SLD board.
 * By default ONLY `explicit` fields are included — never guesses missing,
 * ambiguous, or unapproved inferred values.
 */
export function buildPreselectionPatchFromSldBoard(
  board: SldExtractedBoard,
  options?: { includeInferred?: boolean }
): AiPreselectionPatch | null {
  const allowStatus = (status: SldConfidenceStatus) =>
    status === 'explicit' || (Boolean(options?.includeInferred) && status === 'inferred');

  const r = board.requirements;
  const patch: AiPreselectionPatch = {};

  if (allowStatus(r.location.status) && (r.location.value === 'Indoor' || r.location.value === 'Outdoor')) {
    patch.location = r.location.value;
  }
  if (
    allowStatus(r.enclosureType.status) &&
    (r.enclosureType.value === 'Custom' || r.enclosureType.value === 'Cubic')
  ) {
    patch.enclosureType = r.enclosureType.value;
  }
  if (patch.location === 'Outdoor' && patch.enclosureType === 'Cubic') {
    // Do not auto-apply contradictory Outdoor + Cubic
    delete patch.enclosureType;
  }
  if (allowStatus(r.ipRating.status) && r.ipRating.value && /^IP\d{2}$/i.test(r.ipRating.value.trim())) {
    patch.ipRating = r.ipRating.value.trim().toUpperCase();
  }
  if (allowStatus(r.form.status) && r.form.value && r.form.value.trim()) {
    patch.form = r.form.value.replace(/^Form\s*/i, '').trim();
  }
  if (allowStatus(r.faultRating.status) && r.faultRating.value && /^\d+\s*kA$/i.test(r.faultRating.value.trim())) {
    patch.faultRating = r.faultRating.value.replace(/\s+/g, '');
  }
  if (allowStatus(r.currentRating.status) && r.currentRating.value && /^\d+\s*A$/i.test(r.currentRating.value.trim())) {
    patch.currentRating = r.currentRating.value.replace(/\s+/g, '').toUpperCase();
  }
  if (allowStatus(r.ctMetering.status) && (r.ctMetering.value === 'Yes' || r.ctMetering.value === 'No')) {
    patch.ctMetering = r.ctMetering.value;
  }
  if (allowStatus(r.spd.status) && (r.spd.value === 'Yes' || r.spd.value === 'No')) {
    patch.spd = r.spd.value;
  }

  return Object.keys(patch).length > 0 ? patch : null;
}

export function createEmptySldField<T = string>(): SldExtractedField<T> {
  return {
    value: null,
    status: 'missing',
    sourcePage: null,
    evidence: null,
    note: null,
  };
}
