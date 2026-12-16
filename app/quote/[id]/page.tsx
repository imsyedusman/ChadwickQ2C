'use client';

import { useState, useEffect } from 'react';
import { useParams } from 'next/navigation';
import { cn } from '@/lib/utils';
import BoardList from '@/components/QuoteBuilder/BoardList';
import ItemSelection from '@/components/QuoteBuilder/ItemSelection';
import BoardContent from '@/components/QuoteBuilder/BoardContent';
import CostingView from '@/components/QuoteBuilder/CostingView';
import GrandTotalView from '@/components/QuoteBuilder/GrandTotalView';
import QuoteCostingOverrides from '@/components/QuoteBuilder/QuoteCostingOverrides';
import { QuoteProvider, useQuote } from '@/context/QuoteContext';
import { Loader2, ChevronLeft, ChevronRight, Check, ChevronDown, ChevronUp } from 'lucide-react';
import { Button } from '@/components/ui/button';
import SlimCostingRail from '@/components/QuoteBuilder/SlimCostingRail';
import RevisionSelector from '@/components/QuoteBuilder/RevisionSelector';
import ShareDialog from '@/components/QuoteBuilder/ShareDialog';
import { Share2 } from 'lucide-react';
import { PipedriveSearchableDropdown } from '@/components/ui/PipedriveSearchableDropdown';
import NewWorkspaceShell from '@/components/QuoteBuilder/NewWorkspace/NewWorkspaceShell';
import {
    DEFAULT_WORKSPACE_MODE,
    normalizeWorkspaceMode,
    type WorkspaceMode,
} from '@/lib/workspace-preference';

function QuoteBuilderContent() {
    const { boards, loading, saving, quoteNumber, revisionGroupId, formattedQuoteNumber, clientName, clientCompany, projectRef, pipedriveOwnerName, status, projectStatus, pipedriveDealStatus, creator, updateMetadata, updateStatus, updateProjectStatus, quoteId, selectedBoardId, setSelectedBoardId, refreshQuote } = useQuote();
    const [leftCollapsed, setLeftCollapsed] = useState(false);
    const [rightCollapsed, setRightCollapsed] = useState(false);
    const [isItemDrawerOpen, setIsItemDrawerOpen] = useState(false);
    const [drawerCategory, setDrawerCategory] = useState<'Basics' | 'Switchboard' | 'Busbar' | undefined>(undefined);
    const [drawerL1, setDrawerL1] = useState<string | undefined>(undefined);
    const [drawerL2, setDrawerL2] = useState<string | undefined>(undefined);
    const [drawerL3, setDrawerL3] = useState<string | undefined>(undefined);
    const [isHeaderExpanded, setIsHeaderExpanded] = useState(false);
    const [isShareOpen, setIsShareOpen] = useState(false);
    const [activeStep, setActiveStep] = useState<string | undefined>('switchgear');
    const [workspaceMode, setWorkspaceMode] = useState<WorkspaceMode>(DEFAULT_WORKSPACE_MODE);
    const [workspacePrefLoaded, setWorkspacePrefLoaded] = useState(false);

    // Load account-level workspace preference from PostgreSQL (Classic remains initial default)
    useEffect(() => {
        let cancelled = false;
        fetch('/api/user/preferences', { cache: 'no-store' })
            .then((res) => (res.ok ? res.json() : null))
            .then((data) => {
                if (!cancelled && data && typeof data.workspacePreference === 'string') {
                    setWorkspaceMode(normalizeWorkspaceMode(data.workspacePreference));
                }
            })
            .catch(() => {
                // Keep default Classic if preference endpoint is unreachable
            })
            .finally(() => {
                if (!cancelled) setWorkspacePrefLoaded(true);
            });

        return () => {
            cancelled = true;
        };
    }, []);

    const handleSwitchWorkspace = (nextMode: WorkspaceMode) => {
        const previousMode = workspaceMode;
        setWorkspaceMode(nextMode);
        fetch('/api/user/preferences', {
            method: 'PATCH',
            cache: 'no-store',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ workspacePreference: nextMode }),
        })
            .then((res) => {
                if (!res.ok) throw new Error('Failed to save workspace preference');
            })
            .catch(() => {
                setWorkspaceMode(previousMode);
            });
    };

    // Load persisted preferences on mount
    useEffect(() => {
        if (quoteId) {
            try {
                const prefs = localStorage.getItem(`quote_builder_prefs_${quoteId}`);
                if (prefs) {
                    const { left, right } = JSON.parse(prefs);
                    setLeftCollapsed(left ?? false);
                    setRightCollapsed(right ?? false);
                }
            } catch (e) {
                console.warn("Failed to load layout preferences", e);
            }
        }
    }, [quoteId]);

    // Save preferences on change
    useEffect(() => {
        if (quoteId) {
            const prefs = JSON.stringify({ left: leftCollapsed, right: rightCollapsed });
            localStorage.setItem(`quote_builder_prefs_${quoteId}`, prefs);
        }
    }, [leftCollapsed, rightCollapsed, quoteId]);

    if (loading || !workspacePrefLoaded) {
        return (
            <div className="flex h-[calc(100vh-64px)] items-center justify-center">
                <Loader2 className="animate-spin text-blue-600 dark:text-blue-400" size={32} />
            </div>
        );
    }

    if (workspaceMode === 'new') {
        return (
            <NewWorkspaceShell
                workspaceMode={workspaceMode}
                onSwitchWorkspace={handleSwitchWorkspace}
            />
        );
    }

    const getStatusColor = (status: string) => {
        switch (status) {
            case 'DRAFT': return 'bg-yellow-100 text-yellow-700 border-yellow-200';
            case 'SENT': return 'bg-blue-100 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800/60';
            case 'WON': return 'bg-green-100 dark:bg-emerald-950/60 text-green-700 dark:text-emerald-300 border-green-200 dark:border-emerald-800/60';
            case 'LOST': return 'bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-300 border-red-200 dark:border-red-800/60';
            default: return 'bg-muted text-foreground/85 border-border';
        }
    };

    const getProjectStatusColor = (status: string) => {
        switch (status) {
            case 'Budget': return 'bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-800/60';
            case 'Tender': return 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800/60';
            case 'Live': return 'bg-green-50 dark:bg-emerald-950/40 text-green-700 dark:text-emerald-300 border-green-200 dark:border-emerald-800/60';
            default: return 'bg-muted/50 text-foreground/85 border-border';
        }
    };

    return (
        <div className="q2c-estimating h-[calc(100vh-64px)] flex flex-col bg-background text-foreground">
            <RevisionSelector currentId={quoteId} revisionGroupId={revisionGroupId} />
            {/* Quote Header */}
            <div className={cn(
                "bg-card border-b border-border transition-all duration-200 ease-in-out z-10",
                isHeaderExpanded ? "py-3 shadow-sm" : "h-12 flex items-center shadow-sm hover:bg-muted/60 cursor-pointer"
            )}
                onClick={(e) => {
                    if (!isHeaderExpanded) setIsHeaderExpanded(true);
                }}
            >
                {!isHeaderExpanded ? (
                    // ----------------------------------------------------------------------
                    // COMPACT VIEW
                    // ----------------------------------------------------------------------
                    <div className="w-full px-6 flex items-center gap-6 text-sm">
                        <div className="flex items-center gap-2 text-muted-foreground">
                            <ChevronDown size={14} />
                            <span className="text-xs uppercase tracking-wider font-semibold">Quote</span>
                        </div>

                        <div className="flex items-center gap-2">
                            <div className="font-bold text-foreground">{formattedQuoteNumber || 'Q-...'}</div>
                        </div>
                        <div className="h-4 w-px bg-muted" />

                        {/* Client */}
                        <div className="text-foreground/85 font-medium truncate max-w-[200px]" title={clientName}>
                            {clientName || <span className="text-muted-foreground italic">No Client Name</span>}
                        </div>
                        <div className="h-4 w-px bg-muted" />

                        {/* Deal Owner */}
                        <div className="text-muted-foreground text-xs font-semibold truncate max-w-[150px]" title={`Deal Owner: ${pipedriveOwnerName || 'Unassigned'}`}>
                            {pipedriveOwnerName ? (
                                <span className="flex items-center gap-1.5">
                                    <span className="text-[10px] text-muted-foreground uppercase tracking-tighter">Deal Owner:</span>
                                    {pipedriveOwnerName}
                                </span>
                            ) : (
                                <span className="text-muted-foreground italic">Unassigned</span>
                            )}
                        </div>
                        <div className="h-4 w-px bg-muted" />

                        {/* Estimator */}
                        <div className="text-muted-foreground text-xs font-semibold truncate max-w-[150px]" title={`Estimator: ${creator?.name || 'Unassigned'}`}>
                            <span className="flex items-center gap-1.5">
                                <span className="text-[10px] text-muted-foreground uppercase tracking-tighter">Estimator:</span>
                                {creator?.name || <span className="text-muted-foreground italic">Unassigned</span>}
                            </span>
                        </div>

                        <div className="flex-1" />

                        {/* Status & Save State */}
                        <div className="flex items-center gap-4">
                            {projectStatus && (
                                <span className={cn(
                                    "text-[9px] font-bold px-2 py-0.25 rounded border uppercase tracking-tighter",
                                    getProjectStatusColor(projectStatus)
                                )}>
                                    {projectStatus}
                                </span>
                            )}
                            <span className={cn(
                                "text-xs font-medium px-2 py-0.5 rounded-full border",
                                getStatusColor(status)
                            )}>
                                {status}
                            </span>
                            {saving ? (
                                <Loader2 className="w-3 h-3 animate-spin text-blue-500" />
                            ) : (
                                <Check className="w-3 h-3 text-green-500" />
                            )}
                            <button
                                type="button"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    handleSwitchWorkspace('new');
                                }}
                                className="ml-2 px-2.5 py-1 rounded-md border border-input bg-card text-xs font-medium text-foreground/85 hover:bg-muted hover:text-foreground transition-colors"
                                title="Switch to New Workspace (saved to your account)"
                            >
                                New Workspace
                            </button>
                        </div>
                    </div>
                ) : (
                    // ----------------------------------------------------------------------
                    // EXPANDED VIEW (Original)
                    // ----------------------------------------------------------------------
                    <div className="px-6 flex items-center gap-6">
                        <div className="flex-1 flex items-center gap-4">
                            <button
                                onClick={(e) => {
                                    e.stopPropagation();
                                    setIsHeaderExpanded(false);
                                }}
                                className="p-1 -ml-2 text-muted-foreground hover:text-muted-foreground rounded-md hover:bg-muted"
                            >
                                <ChevronUp size={16} />
                            </button>

                            <div className="group relative flex-1 max-w-md">
                                <label className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold absolute -top-2 left-0 bg-card px-1 z-10">
                                    Project
                                </label>
                                <PipedriveSearchableDropdown
                                    type="deal"
                                    value={projectRef ?? ""}
                                    onSelect={(item) => { updateMetadata({ projectRef: item.name }); }}
                                    placeholder="Project Reference"
                                    className="text-sm font-medium text-foreground bg-transparent border-b border-transparent hover:border-input focus-within:border-blue-500 focus-within:outline-none w-full transition-colors h-9"
                                />
                            </div>

                            <div className="h-8 w-px bg-muted" />

                            <div className="group relative flex-1 max-w-xs">
                                <label className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold absolute -top-2 left-0 bg-card px-1 z-10">
                                    Client
                                </label>
                                <PipedriveSearchableDropdown
                                    type="person"
                                    value={clientName ?? ""}
                                    onSelect={(item) => { updateMetadata({ clientName: item.name, pipedrive_person_id: item.pipedriveId }); }}
                                    placeholder="Client Name"
                                    className="text-sm font-medium text-foreground bg-transparent border-b border-transparent hover:border-input focus-within:border-blue-500 focus-within:outline-none w-full transition-colors h-9"
                                />
                            </div>

                            <div className="h-8 w-px bg-muted" />

                            <div className="group relative flex-1 max-w-[200px]">
                                <label className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold absolute -top-2 left-0 bg-card px-1 z-10">
                                    Deal Owner
                                </label>
                                <div className="text-sm font-medium text-muted-foreground bg-transparent border-b border-transparent h-9 flex items-center px-1 truncate" title={pipedriveOwnerName || ""}>
                                    {pipedriveOwnerName || <span className="text-gray-300 italic text-xs">Unassigned</span>}
                                </div>
                            </div>

                            <div className="h-8 w-px bg-muted" />

                            <div className="group relative flex-1 max-w-[180px]">
                                <label className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold absolute -top-2 left-0 bg-card px-1 z-10">
                                    Estimator
                                </label>
                                <div className="text-sm font-medium text-muted-foreground bg-transparent border-b border-transparent h-9 flex items-center px-1 truncate" title={creator?.name || ""}>
                                    {creator?.name || <span className="text-gray-300 italic text-xs">Unassigned</span>}
                                </div>
                            </div>

                            <div className="h-8 w-px bg-muted" />

                            <div className="group relative flex items-center gap-3 pr-4">
                                <div className="relative">
                                    <label className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold absolute -top-2 left-0 bg-card px-1">
                                        Quote No
                                    </label>
                                    <div className="flex items-baseline">
                                        <input
                                            type="text"
                                            value={quoteNumber ?? ""}
                                            onChange={(e) => updateMetadata({ quoteNumber: e.target.value })}
                                            className="text-base font-bold text-foreground bg-transparent border-b border-transparent hover:border-input focus:border-blue-500 focus:outline-none w-32 transition-colors"
                                            placeholder="Q-..."
                                        />
                                    </div>
                                </div>
                            </div>
                        </div>

                        <div className="flex items-center gap-4">
                            {/* Status Dropdown */}
                            <div className="relative group">
                                <label className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold absolute -top-2 left-0 bg-card px-1 z-10">
                                    Status
                                </label>
                                <select
                                    value={status}
                                    onChange={(e) => updateStatus(e.target.value)}
                                    className={`text-sm font-medium px-3 py-1.5 rounded-md border cursor-pointer transition-colors ${getStatusColor(status)}`}
                                >
                                    <option value="DRAFT">Draft</option>
                                    <option value="SENT">Sent</option>
                                    <option value="WON">Won</option>
                                    <option value="LOST">Lost</option>
                                </select>
                            </div>

                            {/* Project Status Badge (Editable) */}
                            {projectStatus && (
                                <div className="relative group">
                                    <label className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold absolute -top-2 left-0 bg-card px-1 z-10">
                                        Proj Status
                                    </label>
                                    <select
                                        value={projectStatus}
                                        onChange={(e) => updateProjectStatus(e.target.value)}
                                        className={cn(
                                            "text-[10px] font-bold px-3 py-1.5 rounded-md border uppercase tracking-widest bg-card cursor-pointer transition-colors focus:ring-2 focus:ring-blue-500 focus:outline-none",
                                            getProjectStatusColor(projectStatus)
                                        )}
                                    >
                                        <option value="Budget">Budget</option>
                                        <option value="Tender">Tender</option>
                                        <option value="Live">Live</option>
                                    </select>
                                </div>
                            )}

                            {/* Deal Status Badge (Read-only) */}
                            {pipedriveDealStatus && pipedriveDealStatus.trim() !== '' && (
                                <div className="relative group">
                                    <label className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold absolute -top-2 left-0 bg-card px-1 z-10 whitespace-nowrap">
                                        DEAL STATUS
                                    </label>
                                    <div
                                        className={cn(
                                            "text-[10px] font-bold px-3 py-1.5 rounded-md border tracking-widest flex items-center h-full",
                                            pipedriveDealStatus.toLowerCase() === 'open' ? 'bg-blue-100 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800/60' :
                                            pipedriveDealStatus.toLowerCase() === 'won' ? 'bg-green-100 dark:bg-emerald-950/60 text-green-700 dark:text-emerald-300 border-green-200 dark:border-emerald-800/60' :
                                            pipedriveDealStatus.toLowerCase() === 'lost' ? 'bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-300 border-red-200 dark:border-red-800/60' :
                                            pipedriveDealStatus.toLowerCase() === 'deleted' ? 'bg-muted text-muted-foreground border-border' :
                                            'bg-muted text-muted-foreground border-border'
                                        )}
                                    >
                                        {pipedriveDealStatus.charAt(0).toUpperCase() + pipedriveDealStatus.slice(1).toLowerCase()}
                                    </div>
                                </div>
                            )}

                            {/* Autosave Indicator */}
                            <div className="flex items-center gap-2 text-sm text-muted-foreground">
                                {saving ? (
                                    <span className="flex items-center gap-1.5">
                                        <Loader2 className="w-3 h-3 animate-spin text-blue-500" />
                                        Saving...
                                    </span>
                                ) : (
                                    <span className="flex items-center gap-1.5">
                                        <Check className="w-3 h-3 text-green-500" />
                                        All changes saved
                                    </span>
                                )}
                            </div>
                        </div>
                    </div>
                )}
            </div>

            {/* 3-Column CSS Grid Layout */}
            <div
                className="flex-1 overflow-hidden grid transition-[grid-template-columns] duration-300 ease-in-out"
                style={{
                    gridTemplateColumns: `${leftCollapsed ? '64px' : '320px'} minmax(0, 1fr) ${rightCollapsed ? '64px' : '360px'}`
                }}
            >
                {/* Panel 1: Board List (Collapsible) */}
                <div className="h-full min-h-0 border-r border-border bg-muted/50 flex flex-col relative group/panel overflow-hidden">
                    <BoardList
                        boards={boards as any}
                        selectedBoardId={selectedBoardId}
                        onSelectBoard={setSelectedBoardId}
                        quoteId={quoteId}
                        onUpdate={refreshQuote}
                        collapsed={leftCollapsed}
                    />

                    {/* Collapse/Expand Toggle */}
                    <button
                        onClick={() => setLeftCollapsed(!leftCollapsed)}
                        className={cn(
                            "absolute top-3 z-50 h-8 w-8 flex items-center justify-center bg-card border border-border shadow-sm rounded-md text-muted-foreground hover:bg-muted/60 hover:text-foreground transition-all",
                            leftCollapsed ? "left-1/2 -translate-x-1/2" : "right-3"
                        )}
                        title={leftCollapsed ? "Expand Board List" : "Collapse Board List"}
                    >
                        {leftCollapsed ? <ChevronRight size={16} /> : <ChevronLeft size={16} />}
                    </button>
                </div>

                {/* Panel 2: Board Content (Center) */}
                <div className="h-full min-h-0 bg-card flex flex-col min-w-0">
                    <BoardContent
                        activeStep={activeStep}
                        onStepClick={(stepId) => {
                            setActiveStep(stepId);
                            if (stepId === 'switchgear') {
                                setDrawerCategory('Switchboard');
                                setDrawerL1(undefined);
                                setIsItemDrawerOpen(true);
                            } else if (stepId === 'miscellaneous') {
                                setDrawerCategory('Switchboard');
                                setDrawerL1('Miscellaneous');
                                setIsItemDrawerOpen(true);
                            } else if (stepId === 'busbars') {
                                setDrawerCategory('Busbar');
                                setDrawerL1(undefined);
                                setIsItemDrawerOpen(true);
                            }
                        }}
                        onAddItems={(cat, l1?: string, l2?: string, l3?: string) => {
                            setDrawerCategory(cat);
                            setDrawerL1(l1);
                            setDrawerL2(l2);
                            setDrawerL3(l3);
                            setIsItemDrawerOpen(true);
                            // Sync active step
                            if (cat === 'Switchboard') setActiveStep('switchgear');
                            else if (cat === 'Busbar') setActiveStep('busbars');
                        }}
                    />
                </div>

                {/* Panel 3: Costing View (Collapsible) */}
                <div className="h-full min-h-0 bg-muted/50 flex flex-col shadow-[-4px_0_15px_-3px_rgba(0,0,0,0.1)] z-10 border-l border-border relative group/panel overflow-hidden">
                    {/* Collapse/Expand Toggle (Always Visible) */}
                    <button
                        onClick={() => setRightCollapsed(!rightCollapsed)}
                        className={cn(
                            "absolute top-3 z-50 h-8 w-8 flex items-center justify-center bg-card border border-border shadow-sm rounded-md text-muted-foreground hover:bg-muted/60 hover:text-foreground transition-all",
                            rightCollapsed ? "left-1/2 -translate-x-1/2" : "left-3"
                        )}
                        title={rightCollapsed ? "Expand Summary" : "Collapse Summary"}
                    >
                        {rightCollapsed ? <ChevronLeft size={16} /> : <ChevronRight size={16} />}
                    </button>

                    {rightCollapsed ? (
                        <SlimCostingRail />
                    ) : (
                        <>
                            <QuoteCostingOverrides />
                            {/* Scrollable Container */}
                            <div className="flex-1 overflow-y-auto">
                                {boards.length > 1 && <CostingView />}
                                <div className={cn(
                                    boards.length > 1 ? "border-t-4 border-border" : ""
                                )}>
                                    <GrandTotalView />
                                </div>
                            </div>
                        </>
                    )}
                </div>
            </div>

            {/* Item Selection Drawer */}
            {
                isItemDrawerOpen && (
                    <div className="fixed inset-0 z-50 flex justify-end">
                        {/* Backdrop */}
                        <div
                            className="fixed inset-0 bg-black/20 backdrop-blur-sm transition-opacity"
                            onClick={() => setIsItemDrawerOpen(false)}
                        />

                        {/* Slide-over Panel */}
                        {/* WIDTH ADJUSTMENT: Change w-[60%] to w-1/2 or other values to adjust drawer width */}
                        <div className="relative w-[60%] bg-card shadow-2xl h-full flex flex-col animate-in slide-in-from-right duration-300">
                            <ItemSelection
                                onClose={() => {
                                    setIsItemDrawerOpen(false);
                                    setDrawerL1(undefined);
                                    setDrawerL2(undefined);
                                    setDrawerL3(undefined);
                                }}
                                initialCategory={drawerCategory}
                                initialL1={drawerL1}
                                initialL2={drawerL2}
                                initialL3={drawerL3}
                            />
                        </div>
                    </div>
                )
            }

            {/* Share Dialog */}
            <ShareDialog
                quoteId={quoteId}
                isOpen={isShareOpen}
                onClose={() => setIsShareOpen(false)}
            />
        </div >
    );
}

export default function QuoteBuilderPage() {
    const params = useParams();
    const id = params?.id as string;

    return (
        <QuoteProvider quoteId={id}>
            <QuoteBuilderContent />
        </QuoteProvider>
    );
}
