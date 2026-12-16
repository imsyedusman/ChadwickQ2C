'use client';

import { ThemeToggle } from '@/components/Shared/ThemeToggle';
import { BoardSupplierWarnings } from '../SupplierLifecycleNotice';

import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import {
  Sparkles,
  Plus,
  X,
  Check,
  Loader2,
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Circle,
  MinusCircle,
  ChevronRight,
  ChevronDown,
  Sliders,
  SlidersHorizontal,
  ListChecks,
  Layers,
  List,
  CopyPlus,
  ArrowLeft,
  ArrowRight,
  Menu,
  Pencil,
  Copy,
  Trash2,
  DollarSign,
  MoreHorizontal,
  Box,
  Wrench,
  PieChart,
  RefreshCw,
  RotateCcw,
  Tag,
  Link2,
  Unlink,
  BookmarkPlus,
} from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { PipedriveSearchableDropdown } from '@/components/ui/PipedriveSearchableDropdown';
import { Sheet, SheetContent, SheetTitle, SheetDescription } from '@/components/ui/sheet';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { toast } from 'sonner';
import { useQuote } from '@/context/QuoteContext';
import { buildVisualBoardModel } from '@/lib/visual-board-model';
import { useUnsavedChangesGuard } from '@/hooks/useUnsavedChangesGuard';
import type { WorkspaceMode } from '@/lib/workspace-preference';
import type {
  AiMissingItemSuggestion,
  AiPreselectionPatch,
  EstimatingNavigationTarget,
  GroundedCatalogSuggestion,
} from '@/lib/ai-assistant';
import { computeBusbarPrice } from '@/utils/pricing/copperPricing';
import { formatCurrency } from '@/lib/utils';
import PreSelectionWizard from '@/components/QuoteBuilder/PreSelectionWizard';
import QuoteCostingOverrides from '@/components/QuoteBuilder/QuoteCostingOverrides';
import CostingView from '@/components/QuoteBuilder/CostingView';
import GrandTotalView from '@/components/QuoteBuilder/GrandTotalView';
import RevisionSelector from '@/components/QuoteBuilder/RevisionSelector';
import RequirementsEstimatorView, { type RequirementId } from './RequirementsEstimatorView';
import {
  ESTIMATING_CATEGORIES,
  EstimatingCategoryId,
  classifyBoardItemToExcelCategory,
  computeCategoryFingerprint,
  computeWorkflowStageStatuses,
  getPersistedCategoryReviews,
  mapCheckToExcelCategory,
  resolveCategoryReviewState,
} from '@/lib/estimating-sheet-model';
import BoardDrawingsView from './BoardDrawingsView';
import BoardToolsView from './BoardToolsView';
import SelectedElementInspector from './SelectedElementInspector';
import { useDrawingMetadata } from './useDrawingMetadata';
import { placementFor } from '@/lib/drawing-placement';
import ReviewExportView from './ReviewExportView';
import AssistantDock, { ASSISTANT_PANEL_ID, useAssistantPanel } from './AssistantDock';
import ProactiveChecksDrawer from './ProactiveChecksDrawer';
import SmartCatalogDrawer from './SmartCatalogDrawer';
import CommercialPriceAdjustments from './CommercialPriceAdjustments';
import CopyComponentsDialog from './CopyComponentsDialog';
import { RefreshPricesDialog } from '../RefreshPricesDialog';
import { AddFromTemplateDialog, SaveBoardTemplateDialog } from './BoardTemplateDialogs';
import type { Item as QuoteBoardItem } from '@/context/QuoteContext';
import { getWorkspaceBoardTools, type WorkspaceBoardToolId } from '@/lib/board-tools';
import {
  evaluateProactiveBoardChecks,
  type ProactiveBoardCheckReport,
} from '@/lib/proactive-checks';
import { withApprovedSldRequirements } from '@/lib/approved-sld-store';
import type { SldExtractedBoard } from '@/lib/sld-requirements-model';

type WorkspaceStage = 'setup' | 'estimating' | 'review';
type EstimatingTab = 'requirements' | 'drawings' | 'bom' | WorkspaceBoardToolId;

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
    revision,
    revisionGroupId,
    formattedQuoteNumber,
    clientName,
    clientCompany,
    projectRef,
    pipedriveDealId,
    pipedriveOwnerName,
    pipedriveDealStatus,
    status,
    projectStatus,
    saving,
    isSyncing,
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
    updateBoardDetails,
    reorderBoards,
    updateMetadata,
    updateStatus,
    updateProjectStatus,
    refreshQuote,
  } = useQuote();

  const { confirmNavigation } = useUnsavedChangesGuard(Boolean(saving || isSyncing));

  const [navRevealed, setNavRevealed] = useState(false);
  const [boardToolsOpen, setBoardToolsOpen] = useState(false);
  const [stage, setStage] = useState<WorkspaceStage>('estimating');
  const [estimatingTab, setEstimatingTab] = useState<EstimatingTab>('requirements');
  const [activeRequirementId, setActiveRequirementId] = useState<RequirementId>('basics');
  const [categorySelectionTick, setCategorySelectionTick] = useState(0);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [focusedEstimatingItemId, setFocusedEstimatingItemId] = useState<string | null>(null);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [drawingsSidebarCollapsed, setDrawingsSidebarCollapsed] = useState(false);

  // Overlays & Drawers
  const [preselectionOpen, setPreselectionOpen] = useState(false);
  const [preselectionMode, setPreselectionMode] = useState<'create' | 'edit'>('create');
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [catalogCat, setCatalogCat] = useState<'Basics' | 'Switchboard' | 'Busbar' | undefined>('Switchboard');
  const [catalogL1, setCatalogL1] = useState<string | undefined>(undefined);
  const [catalogL2, setCatalogL2] = useState<string | undefined>(undefined);
  const [catalogHint, setCatalogHint] = useState<string | undefined>(undefined);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const assistantPanel = useAssistantPanel();
  const { open: aiOpen, docked: aiDocked, setOpen: setAiOpen } = assistantPanel;
  const [validationOpen, setValidationOpen] = useState(false);
  const [quoteDetailsOpen, setQuoteDetailsOpen] = useState(false);
  const [creatingRevision, setCreatingRevision] = useState(false);
  const [renamingBoard, setRenamingBoard] = useState(false);
  const [renameValue, setRenameValue] = useState('');
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [refreshingPrices, setRefreshingPrices] = useState(false);
  const [restoringAccessories, setRestoringAccessories] = useState(false);
  const [reorderingBoard, setReorderingBoard] = useState(false);
  const [linkingDeal, setLinkingDeal] = useState(false);
  const [copyDialogOpen, setCopyDialogOpen] = useState(false);
  const [copySourceItems, setCopySourceItems] = useState<QuoteBoardItem[]>([]);
  const [saveTemplateOpen, setSaveTemplateOpen] = useState(false);
  const [addFromTemplateOpen, setAddFromTemplateOpen] = useState(false);

  // Hide global Navbar in New Workspace by default, with accessible reveal toggle
  useEffect(() => {
    window.dispatchEvent(
      new CustomEvent('chadwick:navbar-visibility', { detail: { hidden: !navRevealed } })
    );
    return () => {
      window.dispatchEvent(
        new CustomEvent('chadwick:navbar-visibility', { detail: { hidden: false } })
      );
    };
  }, [navRevealed]);

  // Always keep QuoteContext.selectedBoardId synchronised so catalogue additions always have a valid boardId
  useEffect(() => {
    if (boards.length > 0 && (!selectedBoardId || !boards.some((b) => b.id === selectedBoardId))) {
      setSelectedBoardId(boards[0].id);
    }
  }, [boards, selectedBoardId, setSelectedBoardId]);

  const activeBoard = useMemo(
    () => boards.find((b) => b.id === selectedBoardId) || boards[0] || null,
    [boards, selectedBoardId]
  );

  const activeBoardTotals = activeBoard ? allBoardTotals[activeBoard.id] || totals : totals;

  const drawingMetadata = useDrawingMetadata(activeBoard?.items);
  const visualModel = useMemo(
    () =>
      activeBoard ? buildVisualBoardModel(activeBoard, activeBoardTotals, effectiveSettings, drawingMetadata) : null,
    [activeBoard, activeBoardTotals, effectiveSettings, drawingMetadata]
  );

  const availableBoardTools = useMemo(
    () =>
      activeBoard
        ? getWorkspaceBoardTools(visualModel?.spec.enclosureType, activeBoard.items.length)
        : [],
    [activeBoard, visualModel?.spec.enclosureType]
  );

  // If the selected board or its enclosure type changes so the active Board Tool is no longer applicable, return to Estimating Sheet
  useEffect(() => {
    if (
      (estimatingTab === 'sheetmetal' ||
        estimatingTab === 'cubic' ||
        estimatingTab === 'workshop' ||
        estimatingTab === 'composition') &&
      !availableBoardTools.some((t) => t.id === estimatingTab)
    ) {
      setEstimatingTab('requirements');
    }
  }, [estimatingTab, availableBoardTools]);

  // Consolidated proactive deterministic checks across all boards (debounced 150ms on edits, 0 AI tokens)
  const computeReportsMap = useCallback((): Record<string, ProactiveBoardCheckReport> => {
    const map: Record<string, ProactiveBoardCheckReport> = {};
    for (const b of boards) {
      map[b.id] = evaluateProactiveBoardChecks({
        board: b,
        settings: effectiveSettings,
      });
    }
    return map;
  }, [boards, effectiveSettings]);

  const [proactiveReportsByBoardId, setProactiveReportsByBoardId] = useState<
    Record<string, ProactiveBoardCheckReport>
  >(() => computeReportsMap());

  useEffect(() => {
    const timer = setTimeout(() => {
      setProactiveReportsByBoardId(computeReportsMap());
    }, 150);
    return () => clearTimeout(timer);
  }, [computeReportsMap]);

  const activeProactiveReport = activeBoard
    ? proactiveReportsByBoardId[activeBoard.id] || null
    : null;

  const proactiveTotals = useMemo(() => {
    let conflicts = 0;
    let omissions = 0;
    let activeAttention = 0;
    for (const b of boards) {
      const rep = proactiveReportsByBoardId[b.id];
      if (!rep) continue;
      conflicts += rep.counts.confirmedConflicts;
      omissions += rep.counts.possibleOmissions;
      activeAttention += rep.counts.activeAttention;
    }
    return { conflicts, omissions, activeAttention };
  }, [boards, proactiveReportsByBoardId]);

  const selectedItem = useMemo(() => {
    if (!activeBoard || !selectedItemId) return null;
    return activeBoard.items.find((i) => i.id === selectedItemId) || null;
  }, [activeBoard, selectedItemId]);

  const grossMarginPct =
    grandTotals.sellPriceRounded > 0
      ? (grandTotals.profit / grandTotals.sellPriceRounded) * 100
      : 0;

  const handleOpenCatalog = (
    cat?: 'Basics' | 'Switchboard' | 'Busbar',
    l1?: string,
    l2?: string,
    hint?: string
  ) => {
    setCatalogCat(cat || 'Switchboard');
    setCatalogL1(l1);
    setCatalogL2(l2);
    setCatalogHint(hint);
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
      setStage('estimating');
      setEstimatingTab('requirements');
      toast.success(`Created ${config.name || 'new board'}`);
    } else if (activeBoard) {
      await updateBoardConfig(activeBoard.id, config);
      toast.success(`Updated ${activeBoard.name}`);
    }
    setPreselectionOpen(false);
  };

  const handleRenameBoard = async () => {
    if (!activeBoard || !renameValue.trim()) {
      setRenamingBoard(false);
      return;
    }
    await updateBoardDetails(activeBoard.id, { name: renameValue.trim() });
    setRenamingBoard(false);
    toast.success('Board renamed');
  };

  const handleDuplicateBoard = async () => {
    if (!activeBoard) return;
    try {
      const res = await fetch(`/api/quotes/${quoteId}/boards/${activeBoard.id}/duplicate`, {
        method: 'POST',
      });
      if (!res.ok) {
        toast.error('Could not duplicate board');
        return;
      }
      await refreshQuote();
      toast.success(`Duplicated ${activeBoard.name}`);
    } catch {
      toast.error('Error duplicating board');
    }
  };

  const handleDeleteBoard = async () => {
    if (!activeBoard) return;
    try {
      const res = await fetch(`/api/quotes/${quoteId}/boards/${activeBoard.id}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        toast.error('Could not delete board');
        return;
      }
      setDeleteConfirmOpen(false);
      await refreshQuote();
      toast.success(`Deleted ${activeBoard.name}`);
    } catch {
      toast.error('Error deleting board');
    }
  };

  const handleRefreshCatalogPrices = () => {
    if (activeBoard && !refreshingPrices) setRefreshingPrices(true);
  };

  const handleRestoreAccessories = async () => {
    if (!activeBoard || restoringAccessories) return;
    setRestoringAccessories(true);
    try {
      const res = await fetch(
        `/api/quotes/${quoteId}/boards/${activeBoard.id}/restore-accessories`,
        { method: 'POST' }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || 'Could not restore accessories');
        return;
      }
      await refreshQuote();
      toast.success(`Restored accessories for ${activeBoard.name}`);
    } catch {
      toast.error('Error restoring accessories');
    } finally {
      setRestoringAccessories(false);
    }
  };

  const handleToggleOptionalBoard = async () => {
    if (!activeBoard) return;
    const nextOptional = !activeBoard.isOptional;
    try {
      await updateBoardDetails(activeBoard.id, { isOptional: nextOptional });
      toast.success(
        nextOptional
          ? `${activeBoard.name} marked as optional`
          : `${activeBoard.name} marked as included`
      );
    } catch {
      toast.error('Could not update board optional status');
    }
  };

  const activeBoardIndex = activeBoard
    ? boards.findIndex((b) => b.id === activeBoard.id)
    : -1;

  const handleMoveBoard = async (direction: 'left' | 'right') => {
    if (!activeBoard || reorderingBoard || activeBoardIndex < 0) return;
    const targetIndex = direction === 'left' ? activeBoardIndex - 1 : activeBoardIndex + 1;
    if (targetIndex < 0 || targetIndex >= boards.length) return;

    const nextIds = boards.map((b) => b.id);
    const [moved] = nextIds.splice(activeBoardIndex, 1);
    nextIds.splice(targetIndex, 0, moved);

    setReorderingBoard(true);
    try {
      await reorderBoards(nextIds);
      toast.success(`Moved ${activeBoard.name} ${direction}`);
    } catch {
      toast.error('Could not reorder boards');
    } finally {
      setReorderingBoard(false);
    }
  };

  const handleApplyPreselectionPatch = async (patch: AiPreselectionPatch) => {
    if (!activeBoard) return;
    const existing =
      typeof activeBoard.config === 'string'
        ? (() => {
            try {
              return JSON.parse(activeBoard.config);
            } catch {
              return {};
            }
          })()
        : activeBoard.config || {};
    await updateBoardConfig(activeBoard.id, { ...existing, ...patch });
    toast.success(`Applied specification to ${activeBoard.name}`);
  };

  const handleAddGroundedCatalogItem = async (
    item: GroundedCatalogSuggestion,
    quantity?: number
  ) => {
    if (!activeBoard) return;
    const name = item.partNumber || item.description;
    // The items API sets the quantity of a matching line, so a plain "Add" has to include what is already there.
    const existing = activeBoard.items.find(
      (i) =>
        i.name === name &&
        i.category === item.category &&
        (i.subcategory || null) === (item.subcategory || null) &&
        (i.description || null) === (item.description || null)
    );
    const safeQty =
      quantity === undefined
        ? Number(existing?.quantity || 0) + 1
        : Math.max(1, Math.round(Number(quantity) || 1));
    await addItemToBoard(activeBoard.id, {
      category: item.category,
      subcategory: item.subcategory,
      name,
      description: item.description,
      quantity: safeQty,
      unitPrice: item.unitPrice,
      labourHours: item.labourHours,
      partNumber: item.partNumber,
    });
    toast.success(`${item.description}: quantity ${safeQty} on ${activeBoard.name}`);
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

  const handleApproveSldBoard = async (
    sldBoard: SldExtractedBoard,
    sourceFilename: string
  ) => {
    if (!activeBoard) return;
    const nextOpts = withApprovedSldRequirements(activeBoard, sldBoard, sourceFilename);
    await updateBoardDetails(activeBoard.id, { descriptionOptions: nextOpts });
    toast.success(`Approved SLD topology saved to ${activeBoard.name}`);
  };

  const handleAiSuggestionBrowse = (suggestion: AiMissingItemSuggestion) => {
    // The docked panel stays beside the catalogue; the drawer gets out of the way.
    if (!aiDocked) setAiOpen(false);
    handleOpenCatalog(suggestion.suggestedCategory, undefined, undefined, suggestion.title);
  };

  const handleSelectEstimatingCategory = useCallback((catId: RequirementId) => {
    setEstimatingTab('requirements');
    setActiveRequirementId(catId);
    setCategorySelectionTick((t) => t + 1);
  }, []);

  const handleAiNavigateToTarget = (target: EstimatingNavigationTarget) => {
    if (!aiDocked) setAiOpen(false);
    if (target.stage === 'setup') {
      setStage('setup');
      return;
    }
    if (target.stage === 'review') {
      setStage('review');
      return;
    }
    setStage('estimating');
    if (target.boardTool) {
      setEstimatingTab(target.boardTool);
    } else {
      setEstimatingTab('requirements');
    }
    if (target.categoryId) {
      setActiveRequirementId(target.categoryId);
      setCategorySelectionTick((t) => t + 1);
    }
    if (target.itemId) {
      setFocusedEstimatingItemId(target.itemId);
      setSelectedItemId(target.itemId);
    }
  };

  const handleProactiveNavigate = (boardId: string, target: EstimatingNavigationTarget) => {
    setValidationOpen(false);
    if (boardId !== selectedBoardId) {
      setSelectedBoardId(boardId);
    }
    handleAiNavigateToTarget(target);
  };

  const handleUpdateBoardDescriptionOptions = async (
    boardId: string,
    descriptionOptions: Record<string, unknown>
  ) => {
    await updateBoardDetails(boardId, { descriptionOptions });
  };

  const renderBoardSetupStage = () => {
    if (!activeBoard || !visualModel) return null;
    const s = visualModel.spec;
    return (
      <div className="space-y-5">
        <div className="bg-card border border-border rounded-xl px-5 py-4 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-base font-semibold text-foreground">
              Board Setup — {activeBoard.name}
            </h1>
            <p className="text-xs text-muted-foreground mt-0.5">
              Preselection choices automatically generate enclosure tiers, busbars and metering items.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setAiOpen(true)}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-input bg-card text-xs font-medium text-foreground hover:bg-muted/60"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Upload SLD or Spec</span>
            </button>
            <button
              onClick={() => {
                setPreselectionMode('edit');
                setPreselectionOpen(true);
              }}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary-hover"
            >
              <Sliders className="w-3.5 h-3.5" />
              <span>Edit Preselection</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 @min-[56rem]:grid-cols-12 gap-5 items-start">
          {/* Left 7 cols: Live Indicative Board Visualisation */}
          <div className="@min-[56rem]:col-span-7">
            <BoardDrawingsView
              board={activeBoard}
              model={visualModel}
              quoteNumber={formattedQuoteNumber}
              revision={revision}
              projectRef={projectRef}
              selectedItemId={selectedItemId}
              compact
              onSelectItem={(id) => {
                setSelectedItemId(id);
                setInspectorOpen(true);
              }}
            />
          </div>

          {/* Right 5 cols: Unified Specification Table */}
          <section className="@min-[56rem]:col-span-5 bg-card border border-border rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-border flex items-center justify-between">
              <h2 className="text-sm font-semibold text-foreground">Board Specifications</h2>
              <button
                onClick={() => {
                  setPreselectionMode('edit');
                  setPreselectionOpen(true);
                }}
                className="text-xs font-semibold text-primary-emphasis hover:underline"
              >
                Edit all fields
              </button>
            </div>
            <dl className="divide-y divide-border text-xs tabular-nums">
              {[
                ['Board Type', activeBoard.type || 'Not set'],
                ['Location and Enclosure', `${s.location} · ${s.enclosureType}`],
                ['Material', s.material || 'Not set'],
                ['IP Rating', s.ipRating || 'Not set'],
                ['Current and Fault Rating', `${s.currentRating || 'TBC'} · ${s.faultRating || 'TBC'}`],
                ['Form of Segregation', s.form ? `Form ${s.form}` : 'Not set'],
                ['Tiers and Width', `${s.tierCount || 0} tiers · ${s.boardWidth ? `${s.boardWidth} mm` : 'Width TBC'} · ${s.enclosureDepth} deep`],
                ['Shipping Sections', String(s.shippingSections)],
                ['CT Metering', s.ctMetering],
                ['Whole Current Metering', s.wholeCurrentMetering],
                ['Surge Protection', s.spd],
              ].map(([label, val]) => (
                <div key={label} className="px-5 py-2.5 flex items-center justify-between gap-4">
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className="font-medium text-foreground text-right">{val}</dd>
                </div>
              ))}
            </dl>
          </section>
        </div>
      </div>
    );
  };

  const renderBomTab = () => {
    if (!activeBoard) return null;
    return (
      <section className="bg-card border border-border rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-border flex items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-foreground">
              Detailed BOM — {activeBoard.name}
            </h2>
            <p className="text-xs text-muted-foreground">Select any row to inspect component details.</p>
          </div>
          <button
            onClick={() => handleOpenCatalog('Switchboard')}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add from Catalogue</span>
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-border bg-muted/50 text-xs font-medium text-muted-foreground">
                <th className="py-2.5 px-3">Ref</th>
                <th className="py-2.5 px-4">Component</th>
                <th className="py-2.5 px-3">Part Number</th>
                <th className="py-2.5 px-3">Category</th>
                <th className="py-2.5 px-3">Source</th>
                <th className="py-2.5 px-3 text-right">Qty</th>
                <th className="py-2.5 px-3 text-right">Unit</th>
                <th className="py-2.5 px-3 text-right">Labour</th>
                <th className="py-2.5 px-4 text-right">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border text-[13px]">
              {activeBoard.items.map((item) => {
                const unit =
                  item.isCopperPriced && item.totalCopperWeightKgPerMeter
                    ? computeBusbarPrice({
                        copperWeightKgPerMeter: item.totalCopperWeightKgPerMeter,
                        isCopperPriced: true,
                        length: 1,
                        copperPricePerKg: effectiveSettings.copperPricePerKg,
                      }).unitPrice
                    : Number(item.unitPrice) || 0;
                const qty = Number(item.quantity) || 0;
                return (
                  <tr
                    key={item.id}
                    onClick={() => {
                      setSelectedItemId(item.id);
                      setInspectorOpen(true);
                    }}
                    className="cursor-pointer hover:bg-muted/60"
                  >
                    <td className="py-2.5 px-3 text-xs font-semibold text-primary-emphasis tabular-nums">
                      {visualModel?.refByItemId[item.id] || '—'}
                    </td>
                    <td className="py-2.5 px-4 font-medium text-foreground">
                      {item.description || item.name}
                    </td>
                    <td className="py-2.5 px-3 text-muted-foreground tabular-nums">
                      {item.partNumber || item.name}
                    </td>
                    <td className="py-2.5 px-3 text-muted-foreground">{item.category}</td>
                    <td className="py-2.5 px-3 text-muted-foreground">
                      {item.isSystemManaged ? 'Auto' : 'Manual'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-semibold tabular-nums">{qty}</td>
                    <td className="py-2.5 px-3 text-right tabular-nums text-foreground/85">
                      {formatCurrency(unit)}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums text-muted-foreground">
                      {((Number(item.labourHours) || 0) * qty).toFixed(1)}h
                    </td>
                    <td className="py-2.5 px-4 text-right font-semibold tabular-nums text-foreground">
                      {formatCurrency(unit * qty)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    );
  };

  // Per-category selected counts, check counts, review states, and workflow stage statuses
  const sidebarMetrics = useMemo(() => {
    const selectedByCategory: Record<EstimatingCategoryId, number> = {
      basics: 0,
      circuit_breakers: 0,
      special_circuit_breakers: 0,
      miscellaneous: 0,
      switches: 0,
      busbars: 0,
    };
    const checksByCategory: Record<EstimatingCategoryId, number> = {
      basics: 0,
      circuit_breakers: 0,
      special_circuit_breakers: 0,
      miscellaneous: 0,
      switches: 0,
      busbars: 0,
    };

    if (activeBoard) {
      for (const item of activeBoard.items || []) {
        if (item.systemTag === 'COMPOSITE' && item.isSystemManaged) continue;
        if ((Number(item.quantity) || 0) <= 0) continue;
        const cid = classifyBoardItemToExcelCategory(item);
        selectedByCategory[cid] = (selectedByCategory[cid] || 0) + 1;
      }
    }

    if (activeProactiveReport) {
      for (const cat of ESTIMATING_CATEGORIES) {
        checksByCategory[cat.id] = activeProactiveReport.activeByCategory[cat.id] || 0;
      }
    } else if (visualModel) {
      for (const check of visualModel.continuousChecks) {
        const cid = mapCheckToExcelCategory(check);
        checksByCategory[cid] = (checksByCategory[cid] || 0) + 1;
      }
    }

    const stages = computeWorkflowStageStatuses(activeBoard, visualModel, status);
    const totalSelected = Object.values(selectedByCategory).reduce((s, n) => s + n, 0);

    return { selectedByCategory, checksByCategory, stages, totalSelected };
  }, [activeBoard, activeProactiveReport, visualModel, status]);

  const handleSetCategoryReview = async (
    categoryId: EstimatingCategoryId,
    nextStatus: 'reviewed' | 'not_required' | null
  ) => {
    if (!activeBoard) return;
    const existingOpts = (activeBoard.descriptionOptions || {}) as Record<string, any>;
    const existingReviews = { ...getPersistedCategoryReviews(activeBoard) };
    if (nextStatus === null) {
      delete existingReviews[categoryId];
    } else {
      existingReviews[categoryId] = {
        status: nextStatus,
        fingerprint: computeCategoryFingerprint(categoryId, activeBoard),
        updatedAt: new Date().toISOString(),
      };
    }
    await updateBoardDetails(activeBoard.id, {
      descriptionOptions: {
        ...existingOpts,
        estimatingReviewStates: existingReviews,
      },
    });
  };

  return (
    <div className="q2c-estimating min-h-screen flex flex-col bg-[var(--q2c-canvas)] text-[var(--q2c-text)] font-sans">
      <AssistantDock
        panel={assistantPanel}
        boards={boards}
        activeBoard={activeBoard}
        navRevealed={navRevealed}
        assistant={{
          quoteId,
          quoteNumber: formattedQuoteNumber,
          projectRef,
          onClose: () => setAiOpen(false),
          onOpenCatalogForSuggestion: handleAiSuggestionBrowse,
          onApplyPreselectionPatch: handleApplyPreselectionPatch,
          onAddGroundedCatalogItem: handleAddGroundedCatalogItem,
          onApproveSldBoard: handleApproveSldBoard,
          onNavigateToTarget: handleAiNavigateToTarget,
        }}
      >
      {/* SIMPLIFIED HEADER (Workflow stepper lives in the persistent sidebar) */}
      <header className="sticky top-0 z-30 bg-card border-b border-border px-5 h-13 flex items-center justify-between gap-4">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => setNavRevealed((v) => !v)}
            className={`p-1.5 rounded-md border text-foreground hover:bg-muted ${
              navRevealed ? 'bg-muted border-input' : 'border-transparent'
            }`}
            aria-label={navRevealed ? 'Hide site navigation' : 'Show site navigation'}
            title={navRevealed ? 'Hide site menu' : 'Show site menu'}
          >
            <Menu className="w-4 h-4" />
          </button>

          <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-xs text-muted-foreground min-w-0">
            <button
              onClick={() => confirmNavigation(() => router.push('/'))}
              className="hover:text-foreground font-medium shrink-0"
            >
              Quotes
            </button>
            <ChevronRight className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
            <button
              onClick={() => setQuoteDetailsOpen(true)}
              className="font-semibold text-foreground hover:underline tabular-nums shrink-0"
              title="Edit quote details"
            >
              {formattedQuoteNumber || 'Quote'}
            </button>
            {(projectRef || clientName) && (
              <span className="text-muted-foreground truncate max-w-[260px] hidden md:inline">
                · {projectRef || clientName}
              </span>
            )}
          </nav>
        </div>

        {/* Right: Focused Primary Utilities + Overflow Menu */}
        <div className="flex items-center gap-2 shrink-0">
          {saving ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin text-muted-foreground" aria-label="Saving" />
          ) : (
            <Check className="w-3.5 h-3.5 text-emerald-600" aria-label="Saved" />
          )}

          <button
            type="button"
            onClick={() => setAiOpen(!aiOpen)}
            aria-expanded={aiOpen}
            aria-controls={ASSISTANT_PANEL_ID}
            className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-xs font-medium ${
              aiOpen ? 'bg-navigation-selected-bg text-primary-emphasis' : 'text-foreground/85 hover:bg-muted'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">ChadGPT</span>
          </button>

          <button
            onClick={() => setSettingsOpen(true)}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-input bg-card hover:bg-muted/60 text-xs tabular-nums"
            title="Open Commercial Settings"
          >
            <DollarSign className="w-3.5 h-3.5 text-muted-foreground" />
            <strong className="text-foreground">{formatCurrency(grandTotals.sellPriceRounded)}</strong>
            <span className="text-muted-foreground hidden xl:inline">· {grossMarginPct.toFixed(1)}%</span>
          </button>

          <ThemeToggle />

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-border bg-card text-foreground/85 hover:bg-muted"
                aria-label="More quote actions"
              >
                <MoreHorizontal className="w-4 h-4" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52 bg-card">
              <DropdownMenuItem disabled={creatingRevision} onClick={handleCreateRevision}>
                <CopyPlus className="w-3.5 h-3.5 mr-2" />
                Create New Revision
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => setQuoteDetailsOpen(true)}>
                <Sliders className="w-3.5 h-3.5 mr-2" />
                Quote Details
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => onSwitchWorkspace('classic')}>
                Switch to Classic Workspace
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      <div className="border-b border-border bg-card empty:hidden">
        <RevisionSelector currentId={quoteId} revisionGroupId={revisionGroupId} />
      </div>

      {/* SIMPLIFIED SECONDARY BOARD BAR (Persistent across all three stages) */}
      <nav aria-label="Boards and views" className="bg-card border-b border-border px-5 py-2 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 overflow-x-auto">
          {boards.map((b) => {
            const isActive = activeBoard?.id === b.id;
            return (
              <button
                key={b.id}
                onClick={() => {
                  setSelectedBoardId(b.id);
                  setSelectedItemId(null);
                  setInspectorOpen(false);
                  setRenamingBoard(false);
                }}
                className={`inline-flex items-center gap-2 px-3 py-2 text-xs font-medium whitespace-nowrap transition-colors border-b-2 ${
                  isActive
                    ? 'text-primary-emphasis font-semibold border-ring'
                    : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground border-transparent'
                }`}
              >
                <span>{b.name}</span>
                {b.isOptional && (
                  <span className="text-[10px] font-medium px-1.5 py-0.25 rounded bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200/80 dark:border-amber-800/60">
                    Optional
                  </span>
                )}
              </button>
            );
          })}
          <button
            onClick={() => {
              setPreselectionMode('create');
              setPreselectionOpen(true);
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium text-foreground/85 hover:bg-muted whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Board</span>
          </button>

          {activeBoard && (
            <div className="flex items-center gap-1 pl-2 ml-1 border-l border-border">
              {renamingBoard ? (
                <div className="flex items-center gap-1">
                  <input
                    type="text"
                    value={renameValue}
                    onChange={(e) => setRenameValue(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleRenameBoard();
                      if (e.key === 'Escape') setRenamingBoard(false);
                    }}
                    autoFocus
                    className="h-7 w-32 px-2 text-xs border border-input bg-card text-foreground rounded focus-visible:outline-2 focus-visible:outline-ring"
                  />
                  <button
                    onClick={handleRenameBoard}
                    className="h-7 px-2 rounded bg-primary hover:bg-primary-hover text-primary-foreground text-xs font-medium"
                  >
                    Save
                  </button>
                </div>
              ) : (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      className="inline-flex items-center gap-1 h-7 px-2 rounded-md border border-border bg-card text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
                      aria-label="Board actions"
                      title="Board actions"
                    >
                      <MoreHorizontal className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">Board actions</span>
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="w-56 bg-card">
                    <DropdownMenuItem
                      onClick={() => {
                        setRenameValue(activeBoard.name);
                        setRenamingBoard(true);
                      }}
                    >
                      <Pencil className="w-3.5 h-3.5 mr-2 text-muted-foreground" />
                      Rename board
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={handleDuplicateBoard}>
                      <Copy className="w-3.5 h-3.5 mr-2 text-muted-foreground" />
                      Duplicate board
                    </DropdownMenuItem>
                    {boards.length > 1 && (
                      <DropdownMenuItem
                        onClick={() => {
                          setCopySourceItems(activeBoard.items || []);
                          setCopyDialogOpen(true);
                        }}
                      >
                        <CopyPlus className="w-3.5 h-3.5 mr-2 text-muted-foreground" />
                        Copy components to board…
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuItem onClick={() => setSaveTemplateOpen(true)}>
                      <BookmarkPlus className="w-3.5 h-3.5 mr-2 text-muted-foreground" />
                      Save as template…
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => setAddFromTemplateOpen(true)}>
                      <Layers className="w-3.5 h-3.5 mr-2 text-muted-foreground" />
                      New board from template…
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={handleToggleOptionalBoard}>
                      <Tag className="w-3.5 h-3.5 mr-2 text-muted-foreground" />
                      {activeBoard.isOptional ? 'Remove optional flag' : 'Mark as optional'}
                    </DropdownMenuItem>
                    {boards.length > 1 && (
                      <>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          disabled={activeBoardIndex <= 0 || reorderingBoard}
                          onClick={() => handleMoveBoard('left')}
                        >
                          <ArrowLeft className="w-3.5 h-3.5 mr-2 text-muted-foreground" />
                          Move board left
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          disabled={activeBoardIndex >= boards.length - 1 || reorderingBoard}
                          onClick={() => handleMoveBoard('right')}
                        >
                          <ArrowRight className="w-3.5 h-3.5 mr-2 text-muted-foreground" />
                          Move board right
                        </DropdownMenuItem>
                      </>
                    )}
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      disabled={refreshingPrices}
                      onClick={handleRefreshCatalogPrices}
                    >
                      <RefreshCw className="w-3.5 h-3.5 mr-2 text-muted-foreground" />
                      Refresh catalogue prices
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      disabled={restoringAccessories}
                      onClick={handleRestoreAccessories}
                    >
                      <RotateCcw className={`w-3.5 h-3.5 mr-2 text-muted-foreground ${restoringAccessories ? 'animate-spin' : ''}`} />
                      {restoringAccessories ? 'Restoring accessories...' : 'Restore accessories'}
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      onClick={() => setDeleteConfirmOpen(true)}
                      className="text-red-700 dark:text-red-300 focus:text-red-700 dark:text-red-300 focus:bg-red-50 dark:bg-red-950/40"
                    >
                      <Trash2 className="w-3.5 h-3.5 mr-2" />
                      Delete board
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </div>
          )}
        </div>

        {stage === 'estimating' && activeBoard && <BoardSupplierWarnings items={activeBoard.items} />}
        {stage === 'estimating' && activeBoard && (
          <div className="flex items-center gap-2">
            <div className="inline-flex bg-muted p-0.5 rounded-lg border border-border">
              {[
                { id: 'requirements' as const, label: 'Estimating Sheet', icon: ListChecks },
                { id: 'drawings' as const, label: 'Drawings', icon: Layers },
                { id: 'bom' as const, label: `Detailed BOM (${activeBoard.items.length})`, icon: List },
              ].map((t) => {
                const Icon = t.icon;
                return (
                  <button
                    key={t.id}
                    onClick={() => setEstimatingTab(t.id)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-all ${
                      estimatingTab === t.id
                        ? 'bg-card text-primary-emphasis shadow-xs font-semibold'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{t.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </nav>

      {/* ONE UNIFIED TWO-COLUMN SHELL ACROSS ALL THREE STAGES */}
      <main className="@container">
        {boards.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-24 px-6 text-center">
            <h2 className="text-lg font-semibold text-foreground">Create your first switchboard</h2>
            <p className="text-sm text-muted-foreground mt-1 max-w-md">
              Complete preselection to generate enclosure tiers, busbars and metering items automatically.
            </p>
            <button
              onClick={() => {
                setPreselectionMode('create');
                setPreselectionOpen(true);
              }}
              className="mt-5 inline-flex items-center gap-2 h-9 px-4 rounded-lg bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary-hover"
            >
              <Plus className="w-4 h-4" />
              <span>Create First Board</span>
            </button>
          </div>
        ) : (() => {
          const isDrawingsExpanded =
            stage === 'estimating' && estimatingTab === 'drawings' && drawingsSidebarCollapsed;
          return (
          <div
            className={`mx-auto grid grid-cols-1 @min-[64rem]:grid-cols-12 gap-5 items-start ${
              aiDocked && aiOpen ? '@min-[48rem]:grid-cols-12' : ''
            } ${
              isDrawingsExpanded ? 'max-w-none px-4 py-3' : 'max-w-[1440px] px-3 sm:px-5 py-4'
            }`}
          >
            {/* PERSISTENT UNIFIED SIDEBAR (Collapsible while viewing Drawings for maximum canvas space) */}
            {!isDrawingsExpanded && (
            <aside
              aria-label="Quotation workflow"
              className={`@min-[64rem]:col-span-3 @min-[64rem]:sticky @min-[64rem]:top-20 ${
                aiDocked && aiOpen ? '@min-[48rem]:col-span-3 @min-[48rem]:sticky @min-[48rem]:top-20' : ''
              } bg-card border border-border rounded-xl overflow-hidden`}
            >
              {/* Persistent Vertical Stepper */}
              <div className="p-2.5 space-y-1">
                {[
                  {
                    id: 'setup' as const,
                    num: 1,
                    label: 'Board Setup',
                    status: sidebarMetrics.stages.setup,
                    meta:
                      activeBoard && visualModel
                        ? [
                            visualModel.spec.enclosureType,
                            visualModel.spec.currentRating,
                            visualModel.spec.faultRating,
                          ]
                            .filter(Boolean)
                            .join(' · ') || 'Configure board'
                        : 'Configure board',
                  },
                  {
                    id: 'estimating' as const,
                    num: 2,
                    label: 'Estimating',
                    status: sidebarMetrics.stages.estimating,
                    meta: `${sidebarMetrics.stages.reviewedCategoryCount} of ${ESTIMATING_CATEGORIES.length} reviewed`,
                  },
                  {
                    id: 'review' as const,
                    num: 3,
                    label: 'Review & Export',
                    status: sidebarMetrics.stages.review,
                    meta: `${sidebarMetrics.totalSelected} items priced`,
                  },
                ].map((step) => {
                  const isCurrent = stage === step.id;
                  const isComplete = step.status === 'complete';
                  const isAttention = step.status === 'attention';

                  return (
                    <div key={step.id} className="space-y-1">
                      <button
                        type="button"
                        onClick={() => setStage(step.id)}
                        className={`w-full px-3 py-2.5 rounded-lg text-left flex items-center gap-2.5 border transition-colors ${
                          isCurrent
                            ? 'bg-navigation-selected-bg text-primary-emphasis border-primary-border'
                            : 'border-transparent text-foreground/85 hover:bg-muted/60 hover:text-foreground'
                        }`}
                      >
                        <span
                          className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-semibold shrink-0 tabular-nums ${
                            isComplete
                              ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                              : isCurrent
                              ? 'bg-primary text-primary-foreground'
                              : isAttention
                              ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
                              : 'bg-muted text-muted-foreground'
                          }`}
                        >
                          {isComplete ? <Check className="w-3.5 h-3.5" /> : step.num}
                        </span>

                        <div className="min-w-0 flex-1">
                          <div
                            className={`text-xs leading-snug ${
                              isCurrent ? 'font-semibold text-primary-emphasis' : 'font-medium text-foreground'
                            }`}
                          >
                            {step.label}
                          </div>
                        </div>

                        {isAttention && !isComplete && (
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                        )}
                      </button>

                      {/* Estimating Categories Nested Under Step 2 */}
                      {step.id === 'estimating' && stage === 'estimating' && activeBoard && (
                        <nav
                          aria-label="Estimating categories"
                          className="pl-3 ml-3 border-l border-border space-y-0.5 py-1"
                        >
                          {ESTIMATING_CATEGORIES.map((cat) => {
                            const isCatActive =
                              estimatingTab === 'requirements' && activeRequirementId === cat.id;
                            const selCount = sidebarMetrics.selectedByCategory[cat.id] || 0;
                            const chkCount = sidebarMetrics.checksByCategory[cat.id] || 0;
                            const reviewState = resolveCategoryReviewState(
                              cat.id,
                              activeBoard,
                              chkCount
                            );

                            return (
                              <button
                                key={cat.id}
                                type="button"
                                onClick={() => handleSelectEstimatingCategory(cat.id)}
                                className={`w-full px-2.5 py-2 rounded-lg text-left flex items-center justify-between gap-2 border transition-colors ${
                                  isCatActive
                                    ? 'bg-navigation-selected-bg text-primary-emphasis border-primary-border font-semibold'
                                    : 'border-transparent text-foreground/85 hover:bg-muted/60 hover:text-foreground font-medium'
                                }`}
                              >
                                <span className="inline-flex items-center gap-2 min-w-0">
                                  {reviewState === 'needs_attention' ? (
                                    <AlertTriangle
                                      className="w-3.5 h-3.5 text-amber-600 shrink-0"
                                      aria-label="Needs attention"
                                    />
                                  ) : reviewState === 'reviewed' ? (
                                    <CheckCircle2
                                      className="w-3.5 h-3.5 text-emerald-600 shrink-0"
                                      aria-label="Reviewed"
                                    />
                                  ) : reviewState === 'not_required' ? (
                                    <MinusCircle
                                      className="w-3.5 h-3.5 text-muted-foreground shrink-0"
                                      aria-label="Not required"
                                    />
                                  ) : (
                                    <Circle
                                      className={`w-3.5 h-3.5 shrink-0 ${
                                        isCatActive ? 'text-primary-emphasis' : 'text-slate-300'
                                      }`}
                                      aria-label="Not reviewed"
                                    />
                                  )}
                                  <span className="text-xs leading-snug">{cat.label}</span>
                                </span>

                                <span
                                  aria-label={`${selCount} selected`}
                                  className={`text-[11px] shrink-0 tabular-nums ${
                                    isCatActive
                                      ? 'text-primary-emphasis font-medium'
                                      : selCount > 0
                                      ? 'text-muted-foreground font-medium'
                                      : 'text-muted-foreground font-normal'
                                  }`}
                                >
                                  {selCount > 0 ? selCount : ''}
                                </span>
                              </button>
                            );
                          })}

                          {availableBoardTools.length > 0 && (
                            <div className="pt-2 mt-2 border-t border-border space-y-0.5">
                              <button type="button" onClick={() => setBoardToolsOpen((open) => !open)} aria-expanded={boardToolsOpen} aria-controls="workspace-board-tools" className="w-full px-2.5 py-2 flex items-center justify-between text-xs font-medium text-foreground/85 rounded-md hover:bg-muted/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
                                Board tools <ChevronDown className={`w-3.5 h-3.5 ${boardToolsOpen ? 'rotate-180' : ''}`} />
                              </button>
                              <div id="workspace-board-tools" inert={!boardToolsOpen} className={`grid transition-[grid-template-rows,opacity] duration-[var(--motion-base)] ease-[var(--motion-ease)] ${boardToolsOpen ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'}`}><div className="overflow-hidden">
                              {availableBoardTools.map((tool) => {
                                const isToolActive = estimatingTab === tool.id;
                                const ToolIcon =
                                  tool.id === 'sheetmetal'
                                    ? Layers
                                    : tool.id === 'cubic'
                                    ? Box
                                    : tool.id === 'composition'
                                    ? PieChart
                                    : Wrench;
                                return (
                                  <button
                                    key={tool.id}
                                    type="button"
                                    onClick={() => setEstimatingTab(tool.id)}
                                    className={`w-full px-2.5 py-2 rounded-lg text-left flex items-center justify-between gap-2 border transition-colors ${
                                      isToolActive
                                        ? 'bg-navigation-selected-bg text-primary-emphasis border-primary-border font-semibold'
                                        : 'border-transparent text-foreground/85 hover:bg-muted/60 hover:text-foreground font-medium'
                                    }`}
                                  >
                                    <span className="inline-flex items-center gap-2 min-w-0">
                                      <ToolIcon
                                        className={`w-3.5 h-3.5 shrink-0 ${
                                          isToolActive ? 'text-primary-emphasis' : 'text-muted-foreground'
                                        }`}
                                      />
                                      <span className="text-xs leading-snug">{tool.label}</span>
                                    </span>
                                  </button>
                                );
                              })}
                              </div></div>
                            </div>
                          )}
                        </nav>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Active Board Summary + Direct Preselection Edit */}
              {activeBoard && visualModel && (
                <div className="border-t border-border p-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-foreground break-words">
                      {activeBoard.name}
                    </div>
                    <div className="text-[11px] text-muted-foreground tabular-nums">
                      {[
                        visualModel.spec.enclosureType,
                        visualModel.spec.currentRating,
                        visualModel.spec.tierCount ? `${visualModel.spec.tierCount} tiers` : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setPreselectionMode('edit');
                      setPreselectionOpen(true);
                    }}
                    className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md border border-input bg-card text-[11px] font-medium text-foreground hover:bg-muted/60 shrink-0 whitespace-nowrap"
                  >
                    <SlidersHorizontal className="w-3 h-3" />
                    <span>Preselection</span>
                  </button>
                </div>
              )}

              {/* Sidebar Checks Access + Primary Blue Stage CTA */}
              <div className="border-t border-border p-3 space-y-2">
                <button
                  type="button"
                  onClick={() => setValidationOpen(true)}
                  className={`w-full h-8 px-3 rounded-lg border text-xs font-medium flex items-center justify-between transition-colors ${
                    proactiveTotals.conflicts > 0
                      ? 'border-red-200 dark:border-red-800/60 bg-red-50 dark:bg-red-950/40 text-red-800 dark:text-red-300 hover:bg-red-100/70'
                      : proactiveTotals.activeAttention > 0
                      ? 'border-amber-200 dark:border-amber-800/60 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 hover:bg-amber-100/70'
                      : 'border-border bg-muted/50 text-foreground/85 hover:bg-muted'
                  }`}
                >
                  <span className="inline-flex items-center gap-1.5">
                    <AlertCircle
                      className={`w-3.5 h-3.5 ${
                        proactiveTotals.conflicts > 0
                          ? 'text-red-600 dark:text-red-300'
                          : proactiveTotals.activeAttention > 0
                          ? 'text-amber-600'
                          : 'text-emerald-600'
                      }`}
                    />
                    <span>Estimating checks</span>
                  </span>
                  <span className="text-[11px] font-semibold tabular-nums">
                    {proactiveTotals.conflicts > 0
                      ? `${proactiveTotals.conflicts} conflict${proactiveTotals.conflicts === 1 ? '' : 's'}`
                      : proactiveTotals.activeAttention > 0
                      ? `${proactiveTotals.activeAttention} to review`
                      : 'Clear'}
                  </span>
                </button>

                {stage === 'setup' ? (
                  <button
                    type="button"
                    onClick={() => {
                      setStage('estimating');
                      setEstimatingTab('requirements');
                    }}
                    className="w-full min-h-9 px-3 rounded-lg bg-primary hover:bg-primary-hover text-primary-foreground text-xs font-semibold flex items-center justify-between gap-2 transition-colors shadow-xs"
                  >
                    <span>Continue to Estimating</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                ) : stage === 'estimating' ? (
                  <button
                    type="button"
                    onClick={() => setStage('review')}
                    className="w-full min-h-9 px-3 rounded-lg bg-primary hover:bg-primary-hover text-primary-foreground text-xs font-semibold flex items-center justify-between gap-2 transition-colors shadow-xs"
                  >
                    <span>Review &amp; Export</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setStage('estimating');
                      setEstimatingTab('requirements');
                    }}
                    className="w-full h-8 px-3 rounded-lg border border-input bg-card hover:bg-muted/60 text-foreground text-xs font-medium flex items-center justify-center transition-colors"
                  >
                    Back to Estimating
                  </button>
                )}
              </div>
            </aside>
            )}

            {/* UNIFIED 75% MAIN CONTENT AREA (Expands to 100% when sidebar collapsed in Drawings) */}
            <div
              className={`@container ${
                isDrawingsExpanded
                  ? '@min-[64rem]:col-span-12'
                  : `@min-[64rem]:col-span-9 ${aiDocked && aiOpen ? '@min-[48rem]:col-span-9' : ''}`
              } min-w-0`}
            >
              {stage === 'setup' ? (
                renderBoardSetupStage()
              ) : stage === 'estimating' && activeBoard && visualModel ? (
                <>
                  {estimatingTab === 'requirements' && (
                    <RequirementsEstimatorView
                      quoteId={quoteId}
                      board={activeBoard}
                      model={visualModel}
                      copperPricePerKg={effectiveSettings.copperPricePerKg}
                      activeRequirementId={activeRequirementId}
                      categorySelectionTick={categorySelectionTick}
                      onOpenCatalog={handleOpenCatalog}
                      onAddPrelistedItem={(item) => addItemToBoard(activeBoard.id, item)}
                      onUpdateItem={updateItem}
                      onRemoveItem={removeItem}
                      onUpdateBoardConfig={updateBoardConfig}
                      onSetCategoryReview={handleSetCategoryReview}
                      onOpenChecks={() => setValidationOpen(true)}
                      onJumpToCategory={handleSelectEstimatingCategory}
                      canCopyBetweenBoards={boards.length > 1}
                      onRequestCopyItems={(items) => {
                        setCopySourceItems(items);
                        setCopyDialogOpen(true);
                      }}
                      focusedItemId={focusedEstimatingItemId}
                      onClearFocusedItem={() => setFocusedEstimatingItemId(null)}
                    />
                  )}
                  {estimatingTab === 'drawings' && (
                    <BoardDrawingsView
                      board={activeBoard}
                      model={visualModel}
                      quoteNumber={formattedQuoteNumber}
                      revision={revision}
                      projectRef={projectRef}
                      selectedItemId={selectedItemId}
                      sidebarCollapsed={drawingsSidebarCollapsed}
                      onToggleSidebar={() => setDrawingsSidebarCollapsed((v) => !v)}
                      onBackToEstimating={() => setEstimatingTab('requirements')}
                      onOpenBom={() => setEstimatingTab('bom')}
                      onSelectItem={(id) => {
                        setSelectedItemId(id);
                        setInspectorOpen(true);
                      }}
                    />
                  )}
                  {estimatingTab === 'bom' && renderBomTab()}
                  {(estimatingTab === 'sheetmetal' ||
                    estimatingTab === 'cubic' ||
                    estimatingTab === 'workshop' ||
                    estimatingTab === 'composition') && (
                    <BoardToolsView
                      tool={estimatingTab}
                      board={activeBoard}
                      boardTotals={activeBoardTotals}
                      copperPricePerKg={effectiveSettings.copperPricePerKg}
                      onBackToEstimating={() => setEstimatingTab('requirements')}
                    />
                  )}
                </>
              ) : (
                <ReviewExportView
                  onCreateRevision={handleCreateRevision}
                  creatingRevision={creatingRevision}
                />
              )}
            </div>
          </div>
          );
        })()}
      </main>
      </AssistantDock>

      {/* CONTEXTUAL SLIDE-OVER INSPECTOR (Overlay at z-[60] so it floats cleanly above fullscreen without shrinking canvas) */}
      {inspectorOpen && activeBoard && selectedItem && (
        <div className="fixed inset-0 z-[60] flex justify-end">
          <div className="fixed inset-0 bg-slate-900/25" onClick={() => setInspectorOpen(false)} />
          <div className="relative w-[360px] max-w-[92vw] h-full bg-card shadow-2xl z-10 flex flex-col">
            <div className="px-5 py-3.5 border-b border-border flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Component Details
              </span>
              <button
                onClick={() => setInspectorOpen(false)}
                className="p-1 rounded-md text-muted-foreground hover:bg-muted"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto">
              <SelectedElementInspector
                manufacturer={selectedItem?.partNumber ? visualModel?.manufacturerData[selectedItem.partNumber] ?? null : null}
                placement={selectedItem ? placementFor(visualModel, selectedItem.id) : null}
                board={activeBoard}
                boardTotals={activeBoardTotals}
                selectedItem={selectedItem}
                copperPricePerKg={effectiveSettings.copperPricePerKg}
                onNavigateToEstimatingItem={(item) => {
                  setInspectorOpen(false);
                  setStage('estimating');
                  handleSelectEstimatingCategory(classifyBoardItemToExcelCategory(item));
                  setFocusedEstimatingItemId(item.id);
                }}
                onOpenSettings={() => {
                  setInspectorOpen(false);
                  setSettingsOpen(true);
                }}
              />
            </div>
          </div>
        </div>
      )}

      {/* EXISTING PRESELECTION WIZARD */}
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

      {/* REDESIGNED SMART CATALOGUE DRAWER (Guided + Multi-Select + AI Search + All Specialised Filters) */}
      {activeBoard && (
        <SmartCatalogDrawer
          isOpen={catalogOpen}
          quoteId={quoteId}
          boardId={activeBoard.id}
          initialCategory={catalogCat}
          initialL1={catalogL1}
          initialL2={catalogL2}
          requirementHint={catalogHint}
          onClose={() => setCatalogOpen(false)}
          onAddItems={async (entries) => {
            for (const { item, qty } of entries) {
              await addItemToBoard(activeBoard.id, {
                category: item.category || catalogCat || 'Switchboard',
                subcategory: item.subcategory,
                name: item.partNumber || item.description,
                description: item.description,
                partNumber: item.partNumber,
                quantity: qty,
                unitPrice: item.unitPrice,
                labourHours: item.labourHours,
                isCopperPriced: item.isCopperPriced,
                totalCopperWeightKgPerMeter: item.totalCopperWeightKgPerMeter,
              });
            }
            toast.success(
              `Added ${entries.length} item${entries.length === 1 ? '' : 's'} to ${activeBoard.name}`
            );
          }}
        />
      )}

      {/* COMMERCIAL SETTINGS DRAWER (Global, Snapshot & Quote Overrides) */}
      <Sheet open={settingsOpen} onOpenChange={setSettingsOpen}>
          <SheetContent showCloseButton={false} className="q2c-estimating w-[480px] max-w-[95vw] sm:max-w-[480px] bg-card h-full p-0 gap-0 flex flex-col">
            <div className="px-5 py-4 border-b border-border flex items-center justify-between">
              <div>
                <SheetTitle className="text-sm font-semibold text-foreground">Commercial Settings</SheetTitle>
                <SheetDescription className="text-xs text-muted-foreground">Global defaults, frozen snapshot and quote overrides</SheetDescription>
              </div>
              <button
                onClick={() => setSettingsOpen(false)}
                aria-label="Close commercial settings"
                className="p-1.5 rounded-md text-muted-foreground hover:bg-muted"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto">
              <QuoteCostingOverrides />
              <CommercialPriceAdjustments />
              {boards.length > 1 && <CostingView />}
              <div className="border-t border-border">
                <GrandTotalView />
              </div>
            </div>
          </SheetContent>
      </Sheet>

      {/* PROACTIVE ESTIMATING CHECKS DRAWER (Consolidated Deterministic + Cached On-Demand AI Review) */}
      <ProactiveChecksDrawer
        isOpen={validationOpen}
        quoteId={quoteId}
        boards={boards}
        activeBoard={activeBoard}
        reportsByBoardId={proactiveReportsByBoardId}
        onClose={() => setValidationOpen(false)}
        onNavigate={handleProactiveNavigate}
        onUpdateBoardDescriptionOptions={handleUpdateBoardDescriptionOptions}
      />

      {/* QUOTE DETAILS DRAWER */}
      {quoteDetailsOpen && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div className="fixed inset-0 bg-slate-900/30" onClick={() => setQuoteDetailsOpen(false)} />
          <aside className="relative w-[440px] max-w-[95vw] bg-card h-full border-l border-border shadow-2xl flex flex-col z-10">
            <div className="px-5 py-4 border-b border-border flex items-center justify-between">
              <h3 className="text-sm font-semibold text-foreground">Quote Details</h3>
              <button
                onClick={() => setQuoteDetailsOpen(false)}
                className="p-1.5 rounded-md text-muted-foreground hover:bg-muted"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
              {/* Pipedrive Deal Search & Linking */}
              <div className="rounded-lg border border-border bg-muted/50 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 font-semibold text-foreground">
                    <Link2 className="w-3.5 h-3.5 text-primary-emphasis" />
                    <span>Pipedrive Deal</span>
                  </div>
                  {pipedriveDealId ? (
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-primary-tint text-primary-emphasis border border-primary-border tabular-nums">
                        Deal #{pipedriveDealId}
                      </span>
                      <button
                        type="button"
                        disabled={linkingDeal}
                        onClick={async () => {
                          setLinkingDeal(true);
                          try {
                            await updateMetadata({ pipedrive_deal_id: null });
                            toast.success('Unlinked Pipedrive deal');
                          } catch {
                            toast.error('Could not unlink Pipedrive deal');
                          } finally {
                            setLinkingDeal(false);
                          }
                        }}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground hover:text-red-700 dark:text-red-300 px-1.5 py-0.5 rounded hover:bg-red-50 dark:bg-red-950/40"
                        title="Unlink Pipedrive deal"
                      >
                        <Unlink className="w-3 h-3" />
                        <span>Unlink</span>
                      </button>
                    </div>
                  ) : (
                    <span className="text-[11px] text-muted-foreground">Not linked</span>
                  )}
                </div>

                <PipedriveSearchableDropdown
                  type="deal"
                  value={projectRef ?? ''}
                  disabled={linkingDeal}
                  placeholder="Search Pipedrive deals or local projects..."
                  className="h-9 text-xs border-input"
                  onSelect={async (item) => {
                    setLinkingDeal(true);
                    try {
                      if (item.pipedriveId) {
                        await updateMetadata({
                          projectRef: item.name,
                          pipedrive_deal_id: item.pipedriveId,
                        });
                        toast.success(`Linked Pipedrive deal "${item.name}"`);
                      } else if (item.id) {
                        await updateMetadata({
                          projectRef: item.name,
                          projectId: String(item.id),
                        });
                        toast.success(`Linked project "${item.name}"`);
                      } else {
                        await updateMetadata({ projectRef: item.name });
                      }
                    } catch {
                      toast.error('Could not link Pipedrive deal');
                    } finally {
                      setLinkingDeal(false);
                    }
                  }}
                />

                {(pipedriveOwnerName || pipedriveDealStatus) && (
                  <div className="flex flex-wrap items-center gap-3 pt-1 text-[11px] text-muted-foreground">
                    {pipedriveOwnerName && (
                      <span>
                        Owner: <strong className="font-medium text-foreground">{pipedriveOwnerName}</strong>
                      </span>
                    )}
                    {pipedriveDealStatus && (
                      <span>
                        Deal status:{' '}
                        <strong className="font-medium text-foreground capitalize">
                          {pipedriveDealStatus}
                        </strong>
                      </span>
                    )}
                  </div>
                )}
              </div>

              <div className="space-y-1">
                <label className="font-medium text-muted-foreground">Project Reference</label>
                <input
                  type="text"
                  key={`projref-${projectRef}`}
                  defaultValue={projectRef}
                  onBlur={(e) => {
                    if (e.target.value !== projectRef) {
                      updateMetadata({ projectRef: e.target.value });
                    }
                  }}
                  className="w-full h-9 px-3 rounded-md border border-input text-sm text-foreground"
                />
              </div>
              <div className="space-y-1">
                <label className="font-medium text-muted-foreground">Client Contact</label>
                <PipedriveSearchableDropdown
                  type="person"
                  value={clientName ?? ''}
                  placeholder="Search Pipedrive contacts..."
                  className="h-9 text-xs border-input"
                  onSelect={(item) => {
                    updateMetadata({
                      clientName: item.name,
                      ...(item.pipedriveId ? { pipedrive_person_id: item.pipedriveId } : {}),
                    });
                  }}
                />
              </div>
              <div className="space-y-1">
                <label className="font-medium text-muted-foreground">Client Company</label>
                <PipedriveSearchableDropdown
                  type="organization"
                  value={clientCompany ?? ''}
                  placeholder="Search Pipedrive organisations..."
                  className="h-9 text-xs border-input"
                  onSelect={(item) => {
                    updateMetadata({
                      clientCompany: item.name,
                      ...(item.pipedriveId ? { pipedrive_org_id: item.pipedriveId } : {}),
                    });
                  }}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="font-medium text-muted-foreground">Quote Status</label>
                  <select
                    value={status}
                    onChange={(e) => updateStatus(e.target.value)}
                    className="w-full h-9 px-2.5 rounded-md border border-input text-sm text-foreground bg-card"
                  >
                    <option value="DRAFT">Draft</option>
                    <option value="SENT">Sent</option>
                    <option value="WON">Won</option>
                    <option value="LOST">Lost</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="font-medium text-muted-foreground">Project Stage</label>
                  <select
                    value={projectStatus || 'Budget'}
                    onChange={(e) => updateProjectStatus(e.target.value)}
                    className="w-full h-9 px-2.5 rounded-md border border-input text-sm text-foreground bg-card"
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

      {/* REFRESH CATALOGUE PRICES PREVIEW (shows the financial impact before confirming) */}
      {activeBoard && (
        <RefreshPricesDialog
          boardId={activeBoard.id}
          open={refreshingPrices}
          onClose={() => setRefreshingPrices(false)}
          onApplied={async message => {
            setRefreshingPrices(false);
            await refreshQuote();
            toast.success(message || `Refreshed catalogue prices for ${activeBoard.name}`);
          }}
        />
      )}

      {/* DELETE BOARD CONFIRMATION DIALOG */}
      <Dialog open={deleteConfirmOpen} onOpenChange={setDeleteConfirmOpen}>
        <DialogContent className="q2c-estimating sm:max-w-[420px] bg-card font-sans">
          <DialogHeader>
            <DialogTitle className="text-base font-semibold text-foreground">
              Delete {activeBoard?.name || 'board'}?
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              This will permanently remove the board and all of its items from this quotation.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-2">
            <button
              type="button"
              onClick={() => setDeleteConfirmOpen(false)}
              className="h-8 px-3 rounded-md border border-input bg-card text-xs font-medium text-foreground/85 hover:bg-muted/60"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleDeleteBoard}
              className="h-8 px-3 rounded-md bg-red-600 text-white text-xs font-semibold hover:bg-red-700"
            >
              Delete board
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* COPY COMPONENTS BETWEEN BOARDS DIALOG */}
      {activeBoard && (
        <CopyComponentsDialog
          open={copyDialogOpen}
          onOpenChange={setCopyDialogOpen}
          quoteId={quoteId}
          sourceBoard={activeBoard}
          sourceItems={copySourceItems}
          allBoards={boards}
          onCopied={refreshQuote}
        />
      )}

      {/* REUSABLE BOARD TEMPLATE DIALOGS */}
      {activeBoard && (
        <SaveBoardTemplateDialog
          open={saveTemplateOpen}
          onOpenChange={setSaveTemplateOpen}
          board={activeBoard}
        />
      )}
      <AddFromTemplateDialog
        open={addFromTemplateOpen}
        onOpenChange={setAddFromTemplateOpen}
        quoteId={quoteId}
        onCreated={async (newBoardId) => {
          await refreshQuote();
          setSelectedBoardId(newBoardId);
        }}
      />

    </div>
  );
}
