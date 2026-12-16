'use client';

import React, { useState, useEffect, useMemo } from 'react';
import {
  AlertTriangle,
  Check,
  Database,
  FileText,
  Layers,
  Plus,
  SlidersHorizontal,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Separator } from '@/components/ui/separator';
import { formatCurrency } from '@/lib/utils';
import type { AiPreselectionPatch, GroundedCatalogSuggestion } from '@/lib/ai-assistant';
import type {
  SldConfidenceStatus,
  SldExtractedBoard,
  SldExtractionDocument,
  SldMatchedCatalogProduct,
} from '@/lib/sld-requirements-model';

interface SldExtractionReviewCardProps {
  extraction: SldExtractionDocument;
  cached?: boolean;
  targetBoardName: string;
  onApplyPreselectionPatch: (patch: AiPreselectionPatch) => Promise<void>;
  onAddCatalogItem: (item: GroundedCatalogSuggestion, quantity: number) => Promise<void>;
  onApproveSldBoard?: (sldBoard: SldExtractedBoard, sourceFilename: string) => Promise<void>;
}

const CONFIDENCE_STYLES: Record<SldConfidenceStatus, { label: string; className: string }> = {
  explicit: {
    label: 'Explicit',
    className: 'border-emerald-200 dark:border-emerald-800/60 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300',
  },
  inferred: {
    label: 'Inferred',
    className: 'border-blue-200 dark:border-blue-800/60 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300',
  },
  ambiguous: {
    label: 'Ambiguous',
    className: 'border-amber-200 dark:border-amber-800/60 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300',
  },
  missing: {
    label: 'Missing',
    className: 'border-border bg-muted text-muted-foreground',
  },
};

function initEditableFields(board: SldExtractedBoard): Record<string, string> {
  const r = board.requirements;
  // Pre-fill ONLY explicit values; never pre-fill missing or ambiguous guesses
  const pick = (field: { value: string | null; status: SldConfidenceStatus }) =>
    field.status === 'explicit' && field.value ? field.value : '';
  return {
    location: pick(r.location),
    enclosureType: pick(r.enclosureType),
    ipRating: pick(r.ipRating),
    form: pick(r.form),
    faultRating: pick(r.faultRating),
    currentRating: pick(r.currentRating),
    ctMetering: pick(r.ctMetering),
    spd: pick(r.spd),
  };
}

export default function SldExtractionReviewCard({
  extraction,
  cached,
  targetBoardName,
  onApplyPreselectionPatch,
  onAddCatalogItem,
  onApproveSldBoard,
}: SldExtractionReviewCardProps) {
  const [selectedBoardIdx, setSelectedBoardIdx] = useState(0);
  const selectedBoard = extraction.boards[selectedBoardIdx] || extraction.boards[0] || null;

  const [draftFields, setDraftFields] = useState<Record<string, string>>(() =>
    selectedBoard ? initEditableFields(selectedBoard) : {}
  );
  const [applyingSetup, setApplyingSetup] = useState(false);
  const [appliedBoards, setAppliedBoards] = useState<Record<string, boolean>>({});
  const [deviceQty, setDeviceQty] = useState<Record<string, number>>({});
  const [selectedProductByDevice, setSelectedProductByDevice] = useState<Record<string, string>>({});
  const [addingDeviceId, setAddingDeviceId] = useState<string | null>(null);
  const [addedDeviceIds, setAddedDeviceIds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!selectedBoard) return;
    setDraftFields(initEditableFields(selectedBoard));
    const nextQty: Record<string, number> = {};
    const nextProd: Record<string, string> = {};
    for (const dev of selectedBoard.devices) {
      nextQty[dev.id] = dev.quantity || 1;
      if (dev.matchedCatalogProducts[0]) {
        nextProd[dev.id] = dev.matchedCatalogProducts[0].id;
      }
    }
    setDeviceQty(nextQty);
    setSelectedProductByDevice(nextProd);
  }, [selectedBoard]);

  const approvedPatch = useMemo<AiPreselectionPatch | null>(() => {
    const out: AiPreselectionPatch = {};
    if (draftFields.location === 'Indoor' || draftFields.location === 'Outdoor') {
      out.location = draftFields.location;
    }
    if (draftFields.enclosureType === 'Custom' || draftFields.enclosureType === 'Cubic') {
      out.enclosureType = draftFields.enclosureType;
    }
    if (draftFields.ipRating?.trim()) out.ipRating = draftFields.ipRating.trim().toUpperCase();
    if (draftFields.form?.trim()) out.form = draftFields.form.replace(/^Form\s*/i, '').trim();
    if (draftFields.faultRating?.trim()) out.faultRating = draftFields.faultRating.replace(/\s+/g, '');
    if (draftFields.currentRating?.trim()) {
      out.currentRating = draftFields.currentRating.replace(/\s+/g, '').toUpperCase();
    }
    if (draftFields.ctMetering === 'Yes' || draftFields.ctMetering === 'No') {
      out.ctMetering = draftFields.ctMetering;
    }
    if (draftFields.spd === 'Yes' || draftFields.spd === 'No') {
      out.spd = draftFields.spd;
    }
    return Object.keys(out).length > 0 ? out : null;
  }, [draftFields]);

  if (!selectedBoard) {
    return (
      <div className="rounded-lg border border-border bg-muted/50 p-3 text-xs text-muted-foreground">
        No switchboards were identified in {extraction.filename}.
      </div>
    );
  }

  const handleConfirmApplySetup = async () => {
    if (!approvedPatch || applyingSetup) return;
    setApplyingSetup(true);
    try {
      await onApplyPreselectionPatch(approvedPatch);
      if (onApproveSldBoard) {
        await onApproveSldBoard(selectedBoard, extraction.filename);
      }
      setAppliedBoards((prev) => ({ ...prev, [selectedBoard.boardKey]: true }));
    } finally {
      setApplyingSetup(false);
    }
  };

  const handleConfirmAddDevice = async (
    deviceId: string,
    product: SldMatchedCatalogProduct
  ) => {
    const qty = Math.max(1, Math.round(Number(deviceQty[deviceId]) || 1));
    setAddingDeviceId(deviceId);
    try {
      await onAddCatalogItem(
        {
          id: product.id,
          partNumber: product.partNumber,
          description: product.description,
          category: product.category,
          subcategory: product.subcategory,
          unitPrice: product.unitPrice,
          labourHours: product.labourHours,
          reason: product.matchReasons.join(' · ') || `Matched from ${extraction.filename}`,
        },
        qty
      );
      setAddedDeviceIds((prev) => ({ ...prev, [deviceId]: true }));
    } finally {
      setAddingDeviceId(null);
    }
  };

  const fieldDefs: Array<{
    key: keyof SldExtractedBoard['requirements'];
    label: string;
    placeholder: string;
    options?: string[];
  }> = [
    { key: 'location', label: 'Location', placeholder: 'Indoor / Outdoor', options: ['', 'Indoor', 'Outdoor'] },
    { key: 'enclosureType', label: 'Enclosure', placeholder: 'Custom / Cubic', options: ['', 'Custom', 'Cubic'] },
    { key: 'currentRating', label: 'Current Rating', placeholder: 'e.g. 800A' },
    { key: 'faultRating', label: 'Fault Rating', placeholder: 'e.g. 36kA' },
    { key: 'ipRating', label: 'IP Rating', placeholder: 'e.g. IP42' },
    { key: 'form', label: 'Form', placeholder: 'e.g. 3b' },
    { key: 'ctMetering', label: 'CT Metering', placeholder: 'Yes / No', options: ['', 'Yes', 'No'] },
    { key: 'spd', label: 'SPD', placeholder: 'Yes / No', options: ['', 'Yes', 'No'] },
  ];

  const isBoardApplied = Boolean(appliedBoards[selectedBoard.boardKey]);

  return (
    <div className="rounded-xl border border-border bg-card p-3 space-y-3 font-sans">
      {/* Header + Document metadata */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <FileText className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
          <span className="text-xs font-semibold text-foreground truncate">
            Editable Extraction Review
          </span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {cached && (
            <Badge
              variant="outline"
              className="text-[10px] font-medium px-1.5 py-0 border-emerald-200 dark:border-emerald-800/60 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300"
            >
              Cached
            </Badge>
          )}
          <Badge
            variant="outline"
            className="text-[10px] font-medium px-1.5 py-0 border-amber-200 dark:border-amber-800/60 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300"
          >
            Review &amp; Confirm
          </Badge>
        </div>
      </div>

      {/* Multi-board selector tabs */}
      {extraction.boards.length > 1 && (
        <div className="flex flex-wrap gap-1.5">
          {extraction.boards.map((b, idx) => (
            <button
              key={b.boardKey}
              type="button"
              onClick={() => setSelectedBoardIdx(idx)}
              className={`px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors tabular-nums ${
                idx === selectedBoardIdx
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-muted/50 text-foreground/85 border-border hover:bg-muted'
              }`}
            >
              {b.boardName}
              {b.sourcePages.length > 0 ? ` (p.${b.sourcePages.join(',')})` : ''}
            </button>
          ))}
        </div>
      )}

      {/* Conflicts Banner */}
      {selectedBoard.conflicts.length > 0 && (
        <div className="rounded-lg border border-amber-200 dark:border-amber-800/60 bg-amber-50/80 dark:bg-amber-950/40 p-2.5 space-y-1">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-900 dark:text-amber-300">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
            <span>Conflicting requirements detected</span>
          </div>
          {selectedBoard.conflicts.map((c, idx) => (
            <p key={idx} className="text-[11px] text-amber-800 dark:text-amber-300 leading-snug">
              <strong className="font-semibold">{c.field}:</strong> {c.detail}
              {c.sourcePages.length > 0 ? ` (p.${c.sourcePages.join(', ')})` : ''}
            </p>
          ))}
        </div>
      )}

      {/* Editable Board Setup Requirements */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-foreground/85">
            <SlidersHorizontal className="w-3 h-3 text-muted-foreground" />
            <span>Board Setup ({selectedBoard.boardName} → {targetBoardName})</span>
          </span>
          <span className="text-[10px] text-muted-foreground">
            Only explicit values pre-filled
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2">
          {fieldDefs.map((def) => {
            const field = selectedBoard.requirements[def.key];
            const style = CONFIDENCE_STYLES[field.status];
            return (
              <div key={def.key} className="space-y-1">
                <div className="flex items-center justify-between gap-1">
                  <label className="text-[11px] font-medium text-foreground/85">{def.label}</label>
                  <Badge
                    variant="outline"
                    className={`text-[9px] font-medium px-1 py-0 ${style.className}`}
                  >
                    {style.label}
                    {field.sourcePage ? ` · p.${field.sourcePage}` : ''}
                  </Badge>
                </div>
                {def.options ? (
                  <select
                    value={draftFields[def.key] || ''}
                    onChange={(e) =>
                      setDraftFields((prev) => ({ ...prev, [def.key]: e.target.value }))
                    }
                    className="w-full h-7 px-2 rounded-md border border-input bg-card text-xs text-foreground"
                  >
                    {def.options.map((opt) => (
                      <option key={opt || 'none'} value={opt}>
                        {opt || '— Not set —'}
                      </option>
                    ))}
                  </select>
                ) : (
                  <Input
                    value={draftFields[def.key] || ''}
                    onChange={(e) =>
                      setDraftFields((prev) => ({ ...prev, [def.key]: e.target.value }))
                    }
                    placeholder={def.placeholder}
                    className="h-7 px-2 text-xs"
                  />
                )}
                {field.evidence && (
                  <p className="text-[10px] text-muted-foreground truncate" title={field.evidence}>
                    {field.evidence}
                  </p>
                )}
              </div>
            );
          })}
        </div>

        <div className="flex items-center justify-between gap-2 pt-1">
          <span className="text-[10px] text-muted-foreground">
            Preserves existing items; re-syncs automation on confirm.
          </span>
          <Button
            type="button"
            size="sm"
            disabled={!approvedPatch || applyingSetup || isBoardApplied}
            onClick={handleConfirmApplySetup}
            className={
              isBoardApplied
                ? 'h-7 px-2.5 text-xs bg-emerald-600 text-white hover:bg-emerald-600'
                : 'h-7 px-2.5 text-xs bg-primary text-primary-foreground hover:bg-[var(--brand-action-hover)]'
            }
          >
            {isBoardApplied ? (
              <>
                <Check className="w-3 h-3 mr-1" />
                Applied
              </>
            ) : applyingSetup ? (
              'Applying...'
            ) : (
              'Apply Approved Setup'
            )}
          </Button>
        </div>
      </div>

      {/* Extracted Devices & Verified Catalogue Matches */}
      {selectedBoard.devices.length > 0 && (
        <>
          <Separator />
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-foreground/85">
                <Database className="w-3.5 h-3.5 text-emerald-600" />
                <span>Extracted Devices ({selectedBoard.devices.length})</span>
              </span>
              <Badge
                variant="outline"
                className="text-[10px] font-medium px-1.5 py-0 border-emerald-200 dark:border-emerald-800/60 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300"
              >
                Verified Catalogue
              </Badge>
            </div>

            <div className="space-y-2">
              {selectedBoard.devices.map((dev) => {
                const chosenId = selectedProductByDevice[dev.id] || dev.matchedCatalogProducts[0]?.id;
                const chosenProduct =
                  dev.matchedCatalogProducts.find((p) => p.id === chosenId) ||
                  dev.matchedCatalogProducts[0] ||
                  null;
                const isAdded = Boolean(addedDeviceIds[dev.id]);
                const qty = deviceQty[dev.id] ?? dev.quantity ?? 1;
                const specLine = [
                  dev.deviceType,
                  dev.ratingAmps ? `${dev.ratingAmps}A` : null,
                  dev.poles,
                  dev.breakingCapacityKa ? `${dev.breakingCapacityKa}kA` : null,
                  dev.tripUnit === 'ELECT' ? 'Electronic' : dev.tripUnit === 'TM' ? 'TM' : null,
                ]
                  .filter(Boolean)
                  .join(' · ');

                return (
                  <div
                    key={dev.id}
                    className="rounded-lg border border-border bg-muted/50 p-2.5 space-y-1.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-xs font-semibold text-foreground">{dev.label}</span>
                          <Badge
                            variant="outline"
                            className="text-[9px] font-medium px-1.5 py-0 border-border bg-card text-muted-foreground"
                          >
                            {dev.role.replace(/_/g, ' ')}
                          </Badge>
                          {dev.sourcePage && (
                            <span className="text-[10px] text-muted-foreground tabular-nums">
                              p.{dev.sourcePage}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-muted-foreground tabular-nums">
                          {specLine}
                          {dev.evidence ? ` — ${dev.evidence}` : ''}
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <span className="text-[10px] text-muted-foreground">Qty</span>
                        <Input
                          type="number"
                          min={1}
                          value={qty}
                          onChange={(e) => {
                            const val = parseInt(e.target.value, 10);
                            if (!Number.isNaN(val) && val > 0) {
                              setDeviceQty((prev) => ({ ...prev, [dev.id]: val }));
                            }
                          }}
                          className="w-12 h-6 px-1.5 text-center text-xs tabular-nums bg-card"
                        />
                      </div>
                    </div>

                    {chosenProduct ? (
                      <div className="bg-card border border-emerald-200/80 dark:border-emerald-800/60 rounded-md p-2 flex items-center justify-between gap-2">
                        <div className="min-w-0 flex-1 space-y-0.5">
                          {dev.matchedCatalogProducts.length > 1 ? (
                            <select
                              value={chosenProduct.id}
                              onChange={(e) =>
                                setSelectedProductByDevice((prev) => ({
                                  ...prev,
                                  [dev.id]: e.target.value,
                                }))
                              }
                              className="w-full h-6 px-1.5 rounded border border-border bg-card text-[11px] font-medium text-foreground"
                            >
                              {dev.matchedCatalogProducts.map((opt) => (
                                <option key={opt.id} value={opt.id}>
                                  {opt.partNumber} — {opt.description} ({formatCurrency(opt.unitPrice)})
                                </option>
                              ))}
                            </select>
                          ) : (
                            <div className="text-[11px] font-semibold text-foreground truncate">
                              {chosenProduct.description}
                            </div>
                          )}
                          <div className="text-[10px] text-muted-foreground tabular-nums flex flex-wrap items-center gap-1.5">
                            <span>
                              {chosenProduct.partNumber} · {formatCurrency(chosenProduct.unitPrice)} ·{' '}
                              {chosenProduct.labourHours}h
                            </span>
                            {chosenProduct.isComposite && (
                              <span className="inline-flex items-center gap-0.5 text-blue-700 dark:text-blue-300 font-medium">
                                <Layers className="w-2.5 h-2.5" />
                                Composite
                              </span>
                            )}
                            {chosenProduct.pairedBasePartNumber && (
                              <span className="text-muted-foreground">
                                · Pairs with {chosenProduct.pairedBasePartNumber}
                              </span>
                            )}
                            {chosenProduct.matchStatus === 'review' && (
                              <span role="note" title={chosenProduct.matchReasons.join(' · ')} className="text-amber-800 dark:text-amber-300 font-medium">
                                · Needs review: {chosenProduct.matchReasons.filter((reason) => /^(Differs|Not stated|Review|Manufacturer and)/.test(reason)).join(' · ')}
                              </span>
                            )}
                            {chosenProduct.lifecycleWarning && (
                              <span role="note" className="text-amber-800 dark:text-amber-300 font-medium">· {chosenProduct.lifecycleWarning}</span>
                            )}
                          </div>
                        </div>

                        <Button
                          type="button"
                          size="sm"
                          disabled={isAdded || addingDeviceId === dev.id}
                          onClick={() => handleConfirmAddDevice(dev.id, chosenProduct)}
                          className={
                            isAdded
                              ? 'h-7 px-2.5 text-xs bg-emerald-600 text-white hover:bg-emerald-600 shrink-0'
                              : 'h-7 px-2.5 text-xs bg-primary text-primary-foreground hover:bg-[var(--brand-action-hover)] shrink-0'
                          }
                        >
                          {isAdded ? (
                            <>
                              <Check className="w-3 h-3 mr-1" />
                              Added
                            </>
                          ) : (
                            <>
                              <Plus className="w-3 h-3 mr-1" />
                              Add
                            </>
                          )}
                        </Button>
                      </div>
                    ) : (
                      <div className="text-[11px] text-muted-foreground bg-card border border-dashed border-border rounded-md px-2 py-1.5">
                        No verified catalogue match found for &ldquo;{dev.searchQuery}&rdquo;. Search manually in Smart Catalogue.
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
