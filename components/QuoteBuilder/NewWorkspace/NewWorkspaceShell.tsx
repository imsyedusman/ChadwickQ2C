'use client';

import React, { useState, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import {
  Sparkles,
  Plus,
  X,
  Check,
  Loader2,
  AlertCircle,
  GitCompare,
  ArrowLeft,
} from 'lucide-react';
import { toast } from 'sonner';
import { useQuote } from '@/context/QuoteContext';
import { buildVisualBoardModel } from '@/lib/visual-board-model';
import type { WorkspaceMode } from '@/lib/workspace-preference';
import type { AiMissingItemSuggestion } from '@/lib/ai-assistant';
import { formatCurrency } from '@/lib/utils';
import PreSelectionWizard from '@/components/QuoteBuilder/PreSelectionWizard';
import ItemSelection from '@/components/QuoteBuilder/ItemSelection';
import QuoteCostingOverrides from '@/components/QuoteBuilder/QuoteCostingOverrides';
import CostingView from '@/components/QuoteBuilder/CostingView';
import GrandTotalView from '@/components/QuoteBuilder/GrandTotalView';
import BoardComparisonModal from '@/components/QuoteBuilder/BoardComparisonModal';
import RevisionSelector from '@/components/QuoteBuilder/RevisionSelector';
import BoardVisualCanvas from './BoardVisualCanvas';
import SelectedElementInspector from './SelectedElementInspector';
import ReviewExportView from './ReviewExportView';
import AiAssistantDrawer from './AiAssistantDrawer';

interface NewWorkspaceShellProps {
  workspaceMode: WorkspaceMode;
  onSwitchWorkspace: (mode: WorkspaceMode) => void;
}

export default function NewWorkspaceShell({
  workspaceMode,
  onSwitchWorkspace,
}: NewWorkspaceShellProps) {
  const router = useRouter();
  const {
    quoteId,
    revisionGroupId,
    formattedQuoteNumber,
    clientName,
    clientCompany,
    projectRef,
    pipedriveOwnerName,
    status,
    projectStatus,
    saving,
    boards,
    selectedBoardId,
    setSelectedBoardId,
    totals,
    allBoardTotals,
    grandTotals,
    effectiveSettings,
    addBoard,
    addItemToBoard,
    updateItem,
    removeItem,
    updateBoardConfig,
    updateMetadata,
    updateStatus,
    updateProjectStatus,
  } = useQuote();

  const [mode, setMode] = useState<'build' | 'review'>('build');
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);

  // Overlays & Drawers
  const [preselectionOpen, setPreselectionOpen] = useState(false);
  const [preselectionMode, setPreselectionMode] = useState<'create' | 'edit'>('create');
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [catalogCat, setCatalogCat] = useState<'Basics' | 'Switchboard' | 'Busbar' | undefined>('Switchboard');
  const [catalogL1, setCatalogL1] = useState<string | undefined>(undefined);
  const [catalogL2, setCatalogL2] = useState<string | undefined>(undefined);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [validationOpen, setValidationOpen] = useState(false);
  const [quoteDetailsOpen, setQuoteDetailsOpen] = useState(false);
  const [compareOpen, setCompareOpen] = useState(false);
  const [revisionsOpen, setRevisionsOpen] = useState(false);
  const [creatingRevision, setCreatingRevision] = useState(false);

  const activeBoard = useMemo(
    () => boards.find((b) => b.id === selectedBoardId) || boards[0] || null,
    [boards, selectedBoardId]
  );

  const activeBoardTotals = activeBoard ? allBoardTotals[activeBoard.id] || totals : totals;

  const visualModel = useMemo(
    () => (activeBoard ? buildVisualBoardModel(activeBoard, activeBoardTotals, effectiveSettings) : null),
    [activeBoard, activeBoardTotals, effectiveSettings]
  );

  const allChecks = useMemo(() => {
    return boards.flatMap((b) => {
      const m = buildVisualBoardModel(b, allBoardTotals[b.id], effectiveSettings);
      return m.continuousChecks.map((check) => ({ board: b, check }));
    });
  }, [boards, allBoardTotals, effectiveSettings]);

  const selectedItem = useMemo(() => {
    if (!activeBoard) return null;
    return activeBoard.items.find((i) => i.id === selectedItemId) || activeBoard.items[0] || null;
  }, [activeBoard, selectedItemId]);

  const grossMarginPct =
    grandTotals.sellPriceRounded > 0
      ? (grandTotals.profit / grandTotals.sellPriceRounded) * 100
      : 0;

  const handleOpenCatalog = (
    cat?: 'Basics' | 'Switchboard' | 'Busbar',
    l1?: string,
    l2?: string
  ) => {
    setCatalogCat(cat || 'Switchboard');
    setCatalogL1(l1);
    setCatalogL2(l2);
    setCatalogOpen(true);
  };

  const handlePreselectionConfirm = async (config: any) => {
    if (preselectionMode === 'create') {
      await addBoard({
        name: config.name || `Board ${boards.length + 1}`,
        type: config.type || 'Main Switchboard (MSB)',
        config,
        internalNotes: config.internalNotes || '',
      });
      toast.success(`Created ${config.name || 'new board'}`);
    } else if (activeBoard) {
      await updateBoardConfig(activeBoard.id, config);
      toast.success(`Updated ${activeBoard.name} specification`);
    }
    setPreselectionOpen(false);
  };

  const handleCreateRevision = async () => {
    if (!quoteId || creatingRevision) return;
    setCreatingRevision(true);
    try {
      const res = await fetch(`/api/quotes/${quoteId}/revision`, { method: 'POST' });
      if (!res.ok) {
        toast.error('Failed to create revision');
        return;
      }
      const created = await res.json();
      toast.success(`Created revision ${created.quoteNumber || ''}`);
      if (created.id) {
        router.push(`/quote/${created.id}`);
      }
    } catch {
      toast.error('Error creating revision');
    } finally {
      setCreatingRevision(false);
    }
  };

  const handleAiSuggestionBrowse = (suggestion: AiMissingItemSuggestion) => {
    setAiOpen(false);
    handleOpenCatalog(suggestion.suggestedCategory);
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900 font-sans">
      {/* TOP BAR: Single primary action, Inter exclusively, existing assets, NO Share Links */}
      <header className="sticky top-0 z-30 h-14 bg-white border-b border-slate-200 px-5 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <button
            onClick={() => router.push('/')}
            className="shrink-0 flex items-center"
            title="Back to Quotes"
          >
            <img src="/chadwick-logo.svg" alt="Chadwick" className="h-6 w-auto" />
          </button>

          <span className="w-px h-5 bg-slate-200 shrink-0" />

          <button
            onClick={() => setQuoteDetailsOpen(true)}
            className="flex items-center gap-2 px-2 py-1 rounded-md hover:bg-slate-100 transition-colors min-w-0 text-left"
            title="Edit quote metadata & Pipedrive details"
          >
            <span className="font-semibold text-[13.5px] text-slate-900 tabular-nums whitespace-nowrap">
              {formattedQuoteNumber || 'Quote'}
            </span>
            <span className="text-xs text-slate-600 truncate max-w-[200px]">
              {projectRef || clientName || 'Untitled Project'}
            </span>
          </button>

          <button
            onClick={() => setRevisionsOpen((v) => !v)}
            className="h-7 px-2.5 rounded-md border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap"
          >
            Revisions
          </button>

          {pipedriveOwnerName && (
            <button
              onClick={() => setQuoteDetailsOpen(true)}
              className="hidden xl:inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-xs text-slate-600 hover:bg-slate-100"
              title={`Pipedrive Owner: ${pipedriveOwnerName}`}
            >
              <img src="/pipedrive.jpeg" alt="Pipedrive" className="w-4 h-4 rounded-xs object-cover" />
              <span className="truncate max-w-[110px]">{pipedriveOwnerName}</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {/* Save indicator */}
          <span className="text-slate-400" title={saving ? 'Saving...' : 'Saved'}>
            {saving ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-slate-600" />
            ) : (
              <Check className="w-3.5 h-3.5 text-emerald-600" />
            )}
          </span>

          {/* Continuous Validation Pill */}
          <button
            onClick={() => setValidationOpen(true)}
            className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-full border text-xs font-medium transition-colors ${
              allChecks.length > 0
                ? 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100/70'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                allChecks.length > 0 ? 'bg-amber-600' : 'bg-emerald-600'
              }`}
            />
            <span className="tabular-nums">
              {allChecks.length > 0 ? `${allChecks.length} Checks` : 'All Clear'}
            </span>
          </button>

          {/* On-Demand AI Assistant Trigger */}
          <button
            onClick={() => setAiOpen(true)}
            className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md text-xs font-medium text-slate-700 hover:bg-slate-100"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Assistant</span>
          </button>

          {/* On-Demand Costing & Settings Trigger */}
          <button
            onClick={() => setSettingsOpen(true)}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs tabular-nums"
            title="Open commercial costing & quote overrides"
          >
            <strong className="text-slate-900">{formatCurrency(grandTotals.sellPriceRounded)}</strong>
            <span className="text-slate-500 hidden sm:inline">
              ex GST · {grossMarginPct.toFixed(1)}%
            </span>
          </button>

          {/* Workspace Preference Switcher (Classic vs New Workspace) */}
          <div
            className="inline-flex bg-slate-100 p-0.5 rounded-lg border border-slate-200"
            role="group"
            aria-label="Workspace preference"
          >
            <button
              onClick={() => onSwitchWorkspace('classic')}
              className={`px-2.5 py-1 rounded-md text-xs font-medium transition-all ${
                workspaceMode === 'classic'
                  ? 'bg-white text-slate-900 shadow-xs font-semibold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Classic
            </button>
            <button
              onClick={() => onSwitchWorkspace('new')}
              className={`px-2.5 py-1 rounded-md text-xs font-medium transition-all ${
                workspaceMode === 'new'
                  ? 'bg-white text-slate-900 shadow-xs font-semibold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              New Workspace
            </button>
          </div>

          {/* Single Primary CTA */}
          <button
            onClick={() => setMode(mode === 'build' ? 'review' : 'build')}
            className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 transition-colors"
          >
            {mode === 'review' && <ArrowLeft className="w-3.5 h-3.5" />}
            <span>{mode === 'build' ? 'Review & Export' : 'Back to Builder'}</span>
          </button>
        </div>
      </header>

      {/* Optional Expandable Revision Bar */}
      {revisionsOpen && (
        <div className="border-b border-slate-200 bg-white">
          <RevisionSelector currentId={quoteId} revisionGroupId={revisionGroupId} />
        </div>
      )}

      {/* BOARD STRIP + COLLAPSED PRESELECTION SPEC SUMMARY */}
      {mode === 'build' && (
        <nav className="bg-white border-b border-slate-200 px-5 py-2 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 overflow-x-auto">
            {boards.map((b) => {
              const isActive = activeBoard?.id === b.id;
              return (
                <button
                  key={b.id}
                  onClick={() => {
                    setSelectedBoardId(b.id);
                    setSelectedItemId(null);
                  }}
                  className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                    isActive
                      ? 'bg-slate-100 text-slate-900 font-semibold border border-slate-300'
                      : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900 border border-transparent'
                  }`}
                >
                  <span>{b.name}</span>
                  <span className="text-slate-500 tabular-nums font-normal">
                    {b.items.length}
                  </span>
                </button>
              );
            })}
            <button
              onClick={() => {
                setPreselectionMode('create');
                setPreselectionOpen(true);
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New Board</span>
            </button>
          </div>

          {activeBoard && visualModel && (
            <div className="flex items-center gap-2">
              <button
                onClick={() => {
                  setPreselectionMode('edit');
                  setPreselectionOpen(true);
                }}
                className="inline-flex items-center gap-2 px-2.5 py-1 rounded-md text-xs text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors"
                title="Edit full board preselection"
              >
                <span className="tabular-nums">
                  {visualModel.spec.summaryChips.length > 0
                    ? visualModel.spec.summaryChips.join(' · ')
                    : 'No preselection configured'}
                </span>
                <span className="font-semibold text-blue-700">Edit</span>
              </button>
              {boards.length > 1 && (
                <button
                  onClick={() => setCompareOpen(true)}
                  className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                  title="Compare boards"
                >
                  <GitCompare className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}
        </nav>
      )}

      {/* MAIN CONTENT */}
      {mode === 'build' ? (
        activeBoard && visualModel ? (
          <div className="flex-1 grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_340px]">
            <BoardVisualCanvas
              board={activeBoard}
              model={visualModel}
              boardSellRounded={activeBoardTotals.sellPriceRounded}
              copperPricePerKg={effectiveSettings.copperPricePerKg}
              selectedItemId={selectedItem?.id || null}
              onSelectItem={(id) => setSelectedItemId(id)}
              onOpenCatalog={handleOpenCatalog}
              onAddCatalogItem={async (item) => {
                await addItemToBoard(activeBoard.id, {
                  category: item.category,
                  subcategory: item.subcategory,
                  name: item.partNumber || item.description,
                  description: item.description,
                  quantity: 1,
                  unitPrice: item.unitPrice,
                  labourHours: item.labourHours,
                  partNumber: item.partNumber,
                  isCopperPriced: item.isCopperPriced,
                  totalCopperWeightKgPerMeter: item.totalCopperWeightKgPerMeter,
                });
                toast.success(`Added ${item.description}`);
              }}
            />
            <SelectedElementInspector
              board={activeBoard}
              boardTotals={activeBoardTotals}
              selectedItem={selectedItem}
              copperPricePerKg={effectiveSettings.copperPricePerKg}
              onUpdateItem={updateItem}
              onRemoveItem={removeItem}
              onOpenSettings={() => setSettingsOpen(true)}
            />
          </div>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center p-12 text-center">
            <h2 className="text-lg font-semibold text-slate-900">Start by creating a switchboard</h2>
            <p className="text-sm text-slate-600 mt-1 max-w-md">
              Complete the standard preselection to generate enclosure tiers, busbars, and metering automatically.
            </p>
            <button
              onClick={() => {
                setPreselectionMode('create');
                setPreselectionOpen(true);
              }}
              className="mt-5 inline-flex items-center gap-2 h-9 px-4 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
            >
              <Plus className="w-4 h-4" />
              <span>Create First Board</span>
            </button>
          </div>
        )
      ) : (
        <ReviewExportView
          onOpenCompare={() => setCompareOpen(true)}
          onCreateRevision={handleCreateRevision}
          creatingRevision={creatingRevision}
        />
      )}

      {/* EXISTING FULL PRESELECTION WIZARD (100% Parity) */}
      <PreSelectionWizard
        isOpen={preselectionOpen}
        onClose={() => setPreselectionOpen(false)}
        onConfirm={handlePreselectionConfirm}
        initialConfig={
          preselectionMode === 'edit' && activeBoard
            ? {
                ...(typeof activeBoard.config === 'string'
                  ? (() => {
                      try {
                        return JSON.parse(activeBoard.config);
                      } catch {
                        return {};
                      }
                    })()
                  : activeBoard.config || {}),
                name: activeBoard.name,
                type: activeBoard.type,
              }
            : undefined
        }
      />

      {/* EXISTING MANUAL CATALOGUE DRAWER (Preserves ALL custom filters incl. Power Metering & MCCB) */}
      {catalogOpen && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div className="fixed inset-0 bg-slate-900/30" onClick={() => setCatalogOpen(false)} />
          <div className="relative w-[60%] max-w-[820px] min-w-[360px] bg-white shadow-2xl h-full flex flex-col z-10">
            <ItemSelection
              onClose={() => setCatalogOpen(false)}
              initialCategory={catalogCat}
              initialL1={catalogL1}
              initialL2={catalogL2}
            />
          </div>
        </div>
      )}

      {/* ON-DEMAND COMMERCIAL COSTING & SETTINGS DRAWER (Global / Snapshot / Override Precedence) */}
      {settingsOpen && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div className="fixed inset-0 bg-slate-900/30" onClick={() => setSettingsOpen(false)} />
          <aside className="relative w-[480px] max-w-[95vw] bg-white h-full border-l border-slate-200 shadow-2xl flex flex-col z-10">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">Costing &amp; Settings</h3>
                <p className="text-xs text-slate-500">Global defaults, frozen snapshot &amp; quote overrides</p>
              </div>
              <button
                onClick={() => setSettingsOpen(false)}
                className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto">
              <QuoteCostingOverrides />
              {boards.length > 1 && <CostingView />}
              <div className="border-t border-slate-200">
                <GrandTotalView />
              </div>
            </div>
          </aside>
        </div>
      )}

      {/* ON-DEMAND CONTINUOUS VALIDATION DRAWER */}
      {validationOpen && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div className="fixed inset-0 bg-slate-900/30" onClick={() => setValidationOpen(false)} />
          <aside className="relative w-[440px] max-w-[95vw] bg-white h-full border-l border-slate-200 shadow-2xl flex flex-col z-10">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">Continuous Validation</h3>
                <p className="text-xs text-slate-500">Deterministic Q2C checks across all boards</p>
              </div>
              <button
                onClick={() => setValidationOpen(false)}
                className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-5 divide-y divide-slate-100">
              {allChecks.length === 0 ? (
                <p className="text-xs text-emerald-700 font-medium py-4">
                  All deterministic board checks are clear.
                </p>
              ) : (
                allChecks.map(({ board, check }, idx) => (
                  <div key={`${board.id}-${check.code}-${idx}`} className="py-3 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                        <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                        <span>
                          {board.name}: {check.title}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 mt-1">{check.detail}</p>
                    </div>
                    <button
                      onClick={() => {
                        setSelectedBoardId(board.id);
                        setValidationOpen(false);
                        setMode('build');
                      }}
                      className="h-7 px-2.5 rounded-md border border-slate-300 text-xs font-medium text-slate-800 hover:bg-slate-50 shrink-0"
                    >
                      Open
                    </button>
                  </div>
                ))
              )}
            </div>
          </aside>
        </div>
      )}

      {/* QUOTE DETAILS DRAWER */}
      {quoteDetailsOpen && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div className="fixed inset-0 bg-slate-900/30" onClick={() => setQuoteDetailsOpen(false)} />
          <aside className="relative w-[440px] max-w-[95vw] bg-white h-full border-l border-slate-200 shadow-2xl flex flex-col z-10">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">Quote Details</h3>
              <button
                onClick={() => setQuoteDetailsOpen(false)}
                className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
              <div className="space-y-1">
                <label className="font-medium text-slate-600">Project Reference</label>
                <input
                  type="text"
                  defaultValue={projectRef}
                  onBlur={(e) => updateMetadata({ projectRef: e.target.value })}
                  className="w-full h-9 px-3 rounded-md border border-slate-300 text-sm text-slate-900"
                />
              </div>
              <div className="space-y-1">
                <label className="font-medium text-slate-600">Client Name</label>
                <input
                  type="text"
                  defaultValue={clientName}
                  onBlur={(e) => updateMetadata({ clientName: e.target.value })}
                  className="w-full h-9 px-3 rounded-md border border-slate-300 text-sm text-slate-900"
                />
              </div>
              <div className="space-y-1">
                <label className="font-medium text-slate-600">Client Company</label>
                <input
                  type="text"
                  defaultValue={clientCompany}
                  onBlur={(e) => updateMetadata({ clientCompany: e.target.value })}
                  className="w-full h-9 px-3 rounded-md border border-slate-300 text-sm text-slate-900"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="font-medium text-slate-600">Quote Status</label>
                  <select
                    value={status}
                    onChange={(e) => updateStatus(e.target.value)}
                    className="w-full h-9 px-2.5 rounded-md border border-slate-300 text-sm text-slate-900 bg-white"
                  >
                    <option value="DRAFT">Draft</option>
                    <option value="SENT">Sent</option>
                    <option value="WON">Won</option>
                    <option value="LOST">Lost</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="font-medium text-slate-600">Project Stage</label>
                  <select
                    value={projectStatus || 'Budget'}
                    onChange={(e) => updateProjectStatus(e.target.value)}
                    className="w-full h-9 px-2.5 rounded-md border border-slate-300 text-sm text-slate-900 bg-white"
                  >
                    <option value="Budget">Budget</option>
                    <option value="Tender">Tender</option>
                    <option value="Live">Live</option>
                  </select>
                </div>
              </div>
            </div>
          </aside>
        </div>
      )}

      {/* ON-DEMAND AI ASSISTANT DRAWER */}
      <AiAssistantDrawer
        isOpen={aiOpen}
        quoteId={quoteId}
        board={activeBoard}
        onClose={() => setAiOpen(false)}
        onOpenCatalogForSuggestion={handleAiSuggestionBrowse}
      />

      {/* BOARD COMPARISON MODAL */}
      <BoardComparisonModal
        isOpen={compareOpen}
        onClose={() => setCompareOpen(false)}
        boards={boards as any}
        initialBoardId={activeBoard?.id}
      />
    </div>
  );
}
