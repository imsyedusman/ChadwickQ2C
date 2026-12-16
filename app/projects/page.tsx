'use client';

import { useState, useEffect, useMemo, useCallback } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
    Search,
    ChevronRight,
    ChevronLeft,
    RefreshCcw,
    User,
    Briefcase,
    Loader2,
    MoreHorizontal,
    Edit2,
    Trash2,
    Building2,
    FileText,
    Settings2,
    Layers,
    ExternalLink,
    FolderOpen,
    Table2,
    LayoutGrid,
    ArrowUp,
    ArrowDown,
    ArrowUpDown,
    X,
    Plus,
    ChevronDown,
} from 'lucide-react';
import { format, parseISO } from 'date-fns';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { DateRangePicker } from '@/components/ui/DateRangePicker';
import MobileProjectCard, { MobileGroupedProjectCard } from '@/components/Project/MobileProjectCard';
import ProjectFormDialog from '@/components/Project/ProjectFormDialog';
import {
    ProjectPageShell,
    ProjectStatusBadge,
    DealStatusBadge,
    PersonAvatar,
    CloseDateDisplay,
    ProjectsTableSkeleton,
    ProjectEmptyState,
    ProjectErrorState,
    ConfirmActionDialog,
    formatRelativeActivity,
    projectPrimaryButton,
} from '@/components/Project/ProjectPrimitives';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
    DropdownMenuCheckboxItem,
    DropdownMenuSeparator,
    DropdownMenuLabel,
} from '@/components/ui/dropdown-menu';
import {
    Tooltip,
    TooltipContent,
    TooltipProvider,
    TooltipTrigger,
} from '@/components/ui/tooltip';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { cn, formatCurrency } from '@/lib/utils';
import { toast } from 'sonner';
import {
    getProjectClientDisplay,
    getProjectCompanyDisplay,
    normalizeProjectName,
    getGroupRollupPipedriveDealStatus,
    getGroupDealStatusCounts,
} from '@/lib/project-utils';

interface Estimator {
    id: string;
    name: string | null;
    email: string | null;
}

interface Project {
    id: string;
    projectName: string;
    clientName: string | null;
    companyName: string | null;
    projectReference: string | null;
    projectDescription: string | null;
    projectStatus: string;
    createdAt: string;
    updatedAt: string;
    pipedrive_deal_id: number | null;
    dealValue: number | null;
    currency: string | null;
    dealCreatedAt: string | null;
    expectedCloseDate: string | null;
    quoteFolder: string | null;
    pipedriveDealUrl: string | null;
    pipedriveOwnerName: string | null;
    pipedriveOwnerId: number | null;
    client?: { name: string } | null;
    contact?: { name: string } | null;
    pipedriveDealStatus?: string | null;
    quotes: {
        id: string;
        updatedAt: string;
        creator: Estimator | null;
    }[];
    _count?: {
        quotes: number;
    };
}

function EstimatorStack({ quotes, limit = 2 }: { quotes: { creator: Estimator | null }[]; limit?: number }) {
    const creators = Array.from(
        new Map(quotes.filter((q) => q.creator).map((q) => [q.creator!.id, q.creator!])).values()
    );

    if (creators.length === 0) {
        return <span className="text-xs text-muted-foreground">—</span>;
    }

    const visible = creators.slice(0, limit);
    const overflow = creators.length - limit;

    return (
        <div className="inline-flex items-center -space-x-1.5">
            {visible.map((creator) => (
                <PersonAvatar
                    key={creator.id}
                    name={creator.name || creator.email}
                    subtitle={creator.email}
                    roleLabel="Estimator"
                    size="sm"
                />
            ))}
            {overflow > 0 && (
                <span className="inline-flex size-7 items-center justify-center rounded-full border border-border bg-muted text-[11px] font-medium text-muted-foreground tabular-nums">
                    +{overflow}
                </span>
            )}
        </div>
    );
}

export default function ProjectsPage() {
    const router = useRouter();
    const searchParams = useSearchParams();

    // URL-based state
    const page = parseInt(searchParams?.get('page') || '1', 10);
    const pageSize = parseInt(searchParams?.get('limit') || '27', 10);
    const search = searchParams?.get('search') || '';
    const statusFilter = searchParams?.get('status') || 'all';
    const estimatorId = searchParams?.get('estimatorId') || 'all';
    const dealOwner = searchParams?.get('dealOwner') || 'all';
    const closeDateFilter = searchParams?.get('closeDateFilter') || 'all';
    const startDate = searchParams?.get('startDate');
    const endDate = searchParams?.get('endDate');
    const sortBy = searchParams?.get('sortBy') || 'createdAt';
    const sortOrder = (searchParams?.get('sortOrder') as 'asc' | 'desc') || 'desc';

    const [projects, setProjects] = useState<Project[]>([]);
    const [estimators, setEstimators] = useState<Estimator[]>([]);
    const [owners, setOwners] = useState<string[]>([]);
    const [selectedIds, setSelectedIds] = useState<string[]>([]);
    const [totalProjects, setTotalProjects] = useState(0);
    const [totalPages, setTotalPages] = useState(0);
    const [loading, setLoading] = useState(true);
    const [fetchError, setFetchError] = useState<string | null>(null);
    const [isGrouped, setIsGrouped] = useState(true);
    const [searchInput, setSearchInput] = useState(search);
    const [viewMode, setViewMode] = useState<'TABLE' | 'CARD'>('TABLE');

    // Create / Edit / Delete dialogs
    const [formDialog, setFormDialog] = useState<{
        open: boolean;
        mode: 'create' | 'edit';
        project: Project | null;
    }>({ open: false, mode: 'create', project: null });
    const [deleteTarget, setDeleteTarget] = useState<Project | null>(null);
    const [isBulkDeleteDialogOpen, setIsBulkDeleteDialogOpen] = useState(false);
    const [actionLoading, setActionLoading] = useState(false);

    // Pipedrive Sync state
    const [syncingPipedrive, setSyncingPipedrive] = useState(false);
    const [syncBatchId, setSyncBatchId] = useState<string | null>(null);
    const [syncProgress, setSyncProgress] = useState<{ processed: number; committed: number } | null>(null);
    const [isPipedriveConfigured, setIsPipedriveConfigured] = useState(true);

    // Column Visibility State
    const [visibleColumns, setVisibleColumns] = useState<Record<string, boolean>>({
        dealOwner: true,
        estimator: true,
        dealValue: true,
        created: true,
    });

    useEffect(() => {
        const saved = localStorage.getItem('projects_table_columns');
        if (saved) {
            try {
                const parsed = JSON.parse(saved);
                setVisibleColumns((prev) => ({ ...prev, ...parsed }));
            } catch (e) {
                console.error('Failed to parse saved columns', e);
            }
        }
    }, []);

    useEffect(() => {
        const saved = localStorage.getItem('projects_view_mode');
        if (saved === 'TABLE' || saved === 'CARD') {
            setViewMode(saved);
        }
    }, []);

    const toggleViewMode = (mode: 'TABLE' | 'CARD') => {
        setViewMode(mode);
        localStorage.setItem('projects_view_mode', mode);
    };

    const toggleColumn = (column: string) => {
        const newState = { ...visibleColumns, [column]: !visibleColumns[column] };
        setVisibleColumns(newState);
        localStorage.setItem('projects_table_columns', JSON.stringify(newState));
    };

    const updateUrl = useCallback(
        (updates: Record<string, string | number | null | undefined>) => {
            const params = new URLSearchParams(searchParams?.toString());
            Object.entries(updates).forEach(([key, value]) => {
                if (value === null || value === undefined || value === '' || value === 'all') {
                    params.delete(key);
                } else {
                    params.set(key, String(value));
                }
            });

            if (updates.closeDateFilter === 'all') {
                params.delete('startDate');
                params.delete('endDate');
            }

            const qs = params.toString();
            router.push(qs ? `/projects?${qs}` : '/projects', { scroll: false });
        },
        [router, searchParams]
    );

    const fetchProjects = useCallback(async () => {
        setLoading(true);
        setFetchError(null);
        try {
            const query = new URLSearchParams({
                page: String(page),
                limit: String(pageSize),
                sortBy,
                sortOrder,
            });
            if (search) query.set('search', search);
            if (statusFilter && statusFilter !== 'all') query.set('status', statusFilter);
            if (estimatorId && estimatorId !== 'all') query.set('estimatorId', estimatorId);
            if (dealOwner && dealOwner !== 'all') query.set('dealOwner', dealOwner);
            if (closeDateFilter && closeDateFilter !== 'all') query.set('closeDateFilter', closeDateFilter);
            if (startDate) query.set('startDate', startDate);
            if (endDate) query.set('endDate', endDate);

            const res = await fetch(`/api/projects?${query.toString()}`);
            if (!res.ok) {
                const errData = await res.json().catch(() => ({}));
                throw new Error(errData.error || 'Could not load projects');
            }
            const data = await res.json();

            setProjects(data.projects || []);
            setEstimators(data.estimators || []);
            setOwners(data.owners || []);
            setTotalProjects(data.total || 0);
            setTotalPages(data.totalPages || 0);

            if (data.totalPages > 0 && page > data.totalPages) {
                updateUrl({ page: 1 });
            }
        } catch (error: any) {
            console.error('Failed to fetch projects', error);
            setFetchError(error?.message || 'Unable to load projects right now.');
        } finally {
            setLoading(false);
        }
    }, [page, pageSize, search, statusFilter, estimatorId, dealOwner, closeDateFilter, startDate, endDate, sortBy, sortOrder, updateUrl]);

    const checkPipedriveStatus = useCallback(async () => {
        try {
            const res = await fetch('/api/admin/pipedrive/status');
            if (res.ok) {
                const data = await res.json();
                setIsPipedriveConfigured(data.isConfigured);
            }
        } catch (error) {
            console.error('Failed to check Pipedrive status', error);
        }
    }, []);

    useEffect(() => {
        fetchProjects();
        checkPipedriveStatus();
    }, [fetchProjects, checkPipedriveStatus]);

    // Sync search input with URL
    useEffect(() => {
        setSearchInput(search);
    }, [search]);

    // Debounced search -> URL
    useEffect(() => {
        const timer = setTimeout(() => {
            if (searchInput !== search) {
                updateUrl({ search: searchInput, page: 1 });
            }
        }, 350);
        return () => clearTimeout(timer);
    }, [searchInput, search, updateUrl]);

    // Poll for Pipedrive sync status
    useEffect(() => {
        let interval: NodeJS.Timeout;
        if (syncingPipedrive && syncBatchId) {
            interval = setInterval(async () => {
                try {
                    const res = await fetch(`/api/admin/pipedrive/sync/status?batchId=${syncBatchId}`);
                    if (res.ok) {
                        const data = await res.json();
                        setSyncProgress({
                            processed: data.totalAttempted,
                            committed: data.totalCommitted,
                        });
                        if (data.status === 'SUCCESS' || data.status === 'FAILED') {
                            setSyncingPipedrive(false);
                            setSyncBatchId(null);
                            fetchProjects();
                            if (data.status === 'SUCCESS') toast.success('Pipedrive sync completed');
                            else toast.error('Pipedrive sync failed');
                        }
                    }
                } catch (error) {
                    console.error('Status polling error', error);
                }
            }, 1500);
        }
        return () => clearInterval(interval);
    }, [syncingPipedrive, syncBatchId, fetchProjects]);

    const handleSync = async (mode: 'quick' | 'full', force: boolean = false) => {
        setSyncingPipedrive(true);
        setSyncProgress(null);
        try {
            const res = await fetch('/api/admin/pipedrive/sync', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ mode, force }),
            });

            if (res.ok) {
                const data = await res.json();
                setSyncBatchId(data.batchId);
                toast.success(`Pipedrive ${mode === 'quick' ? 'recent' : 'full'} sync started`);
            } else if (res.status === 409) {
                const data = await res.json();
                setSyncBatchId(data.conflict.id);
                toast.info(
                    <div className="flex flex-col gap-2">
                        <p>A Pipedrive synchronisation is already in progress.</p>
                        <Button
                            variant="outline"
                            size="sm"
                            onClick={() => handleSync(mode, true)}
                        >
                            Force New Sync Batch
                        </Button>
                    </div>,
                    { duration: 6000 }
                );
            } else {
                const data = await res.json().catch(() => ({}));
                toast.error(data.error || 'Sync failed to start');
                setSyncingPipedrive(false);
            }
        } catch (error) {
            console.error('Sync error', error);
            toast.error('An error occurred while starting Pipedrive sync');
            setSyncingPipedrive(false);
        }
    };

    // Grouping Logic
    const groupedProjects = useMemo(() => {
        if (!isGrouped) return [];

        const groups = new Map<
            string,
            {
                name: string;
                normalizedName: string;
                projects: Project[];
                totalDealValue: number;
                totalQuotes: number;
                latestActivity: Date;
                expectedCloseDate: Date | null;
                clients: Set<string>;
                companies: Set<string>;
            }
        >();

        projects.forEach((project) => {
            const normalized = normalizeProjectName(project.projectName);
            const existing = groups.get(normalized);

            const projectDate = new Date(project.updatedAt || project.createdAt);
            const expectedClose = project.expectedCloseDate ? new Date(project.expectedCloseDate) : null;
            const dealVal = Number(project.dealValue) || 0;
            const quoteCount = project._count?.quotes ?? project.quotes?.length ?? 0;

            const client = getProjectClientDisplay(project);
            const company = getProjectCompanyDisplay(project);

            if (existing) {
                existing.projects.push(project);
                existing.totalDealValue += dealVal;
                existing.totalQuotes += quoteCount;
                if (projectDate > existing.latestActivity) {
                    existing.latestActivity = projectDate;
                    existing.name = project.projectName;
                }
                if (expectedClose && (!existing.expectedCloseDate || expectedClose > existing.expectedCloseDate)) {
                    existing.expectedCloseDate = expectedClose;
                }
                if (client && client !== 'No Contact') existing.clients.add(client);
                if (company && company !== 'No Company') existing.companies.add(company);
            } else {
                groups.set(normalized, {
                    name: project.projectName,
                    normalizedName: normalized,
                    projects: [project],
                    totalDealValue: dealVal,
                    totalQuotes: quoteCount,
                    latestActivity: projectDate,
                    expectedCloseDate: expectedClose,
                    clients: new Set(client && client !== 'No Contact' ? [client] : []),
                    companies: new Set(company && company !== 'No Company' ? [company] : []),
                });
            }
        });

        const factor = sortOrder === 'asc' ? 1 : -1;
        return Array.from(groups.values()).sort((a, b) => {
            if (sortBy === 'expectedCloseDate') {
                if (!a.expectedCloseDate && !b.expectedCloseDate) return b.latestActivity.getTime() - a.latestActivity.getTime();
                if (!a.expectedCloseDate) return 1;
                if (!b.expectedCloseDate) return -1;
                return factor * (a.expectedCloseDate.getTime() - b.expectedCloseDate.getTime());
            }
            if (sortBy === 'projectName') {
                return factor * a.name.localeCompare(b.name);
            }
            if (sortBy === 'dealValue') {
                return factor * (a.totalDealValue - b.totalDealValue);
            }
            if (sortBy === 'projectStatus') {
                return factor * (a.projects[0]?.projectStatus || '').localeCompare(b.projects[0]?.projectStatus || '');
            }
            return factor * (a.latestActivity.getTime() - b.latestActivity.getTime());
        });
    }, [projects, isGrouped, sortBy, sortOrder]);

    const handleSort = (field: string) => {
        if (sortBy === field) {
            updateUrl({ sortOrder: sortOrder === 'asc' ? 'desc' : 'asc', page: 1 });
        } else {
            updateUrl({ sortBy: field, sortOrder: field === 'projectName' ? 'asc' : 'desc', page: 1 });
        }
    };

    const renderSortIcon = (field: string) => {
        if (sortBy !== field) {
            return <ArrowUpDown className="size-3.5 text-muted-foreground/50 group-hover:text-muted-foreground" aria-hidden="true" />;
        }
        return sortOrder === 'asc' ? (
            <ArrowUp className="size-3.5 text-[var(--q2c-action,#0062b8)]" aria-hidden="true" />
        ) : (
            <ArrowDown className="size-3.5 text-[var(--q2c-action,#0062b8)]" aria-hidden="true" />
        );
    };

    const handleDeleteSingle = async () => {
        if (!deleteTarget) return;
        setActionLoading(true);
        try {
            const res = await fetch(`/api/projects/${deleteTarget.id}`, {
                method: 'DELETE',
            });
            if (res.ok) {
                toast.success('Project deleted');
                setSelectedIds((prev) => prev.filter((id) => id !== deleteTarget.id));
                setDeleteTarget(null);
                fetchProjects();
            } else {
                const data = await res.json().catch(() => ({}));
                toast.error(data.error || 'Failed to delete project');
            }
        } catch (error) {
            console.error('Failed to delete project', error);
            toast.error('An error occurred while deleting the project');
        } finally {
            setActionLoading(false);
        }
    };

    const toggleSelectAll = () => {
        if (selectedIds.length === projects.length && projects.length > 0) {
            setSelectedIds([]);
        } else {
            setSelectedIds(projects.map((p) => p.id));
        }
    };

    const toggleSelect = (id: string) => {
        setSelectedIds((prev) => (prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]));
    };

    const handleBulkDelete = async () => {
        if (selectedIds.length === 0) return;
        setActionLoading(true);
        try {
            const res = await fetch('/api/projects', {
                method: 'DELETE',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ ids: selectedIds }),
            });
            if (res.ok) {
                const count = selectedIds.length;
                setSelectedIds([]);
                setIsBulkDeleteDialogOpen(false);
                fetchProjects();
                toast.success(`Deleted ${count} ${count === 1 ? 'project' : 'projects'}`);
            } else {
                const data = await res.json().catch(() => ({}));
                toast.error(data.error || 'Failed to delete selected projects');
            }
        } catch (error) {
            console.error('Failed to delete projects', error);
            toast.error('An error occurred during deletion');
        } finally {
            setActionLoading(false);
        }
    };

    const hasActiveFilters =
        Boolean(search) ||
        statusFilter !== 'all' ||
        dealOwner !== 'all' ||
        estimatorId !== 'all' ||
        closeDateFilter !== 'all';

    const clearAllFilters = () => {
        setSearchInput('');
        updateUrl({
            search: '',
            status: 'all',
            dealOwner: 'all',
            estimatorId: 'all',
            closeDateFilter: 'all',
            startDate: null,
            endDate: null,
            page: 1,
        });
    };

    return (
        <ProjectPageShell>
            {/* Header */}
            <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
                <div className="min-w-0">
                    <h1 className="text-2xl leading-8 font-semibold tracking-tight text-foreground sm:text-[28px] sm:leading-9">
                        Projects
                    </h1>
                    <p className="mt-1 text-sm leading-5 text-muted-foreground">
                        Manage switchboard opportunities, customer contacts, Pipedrive deals, and quotation revisions.
                    </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    {syncingPipedrive && (
                        <div className="inline-flex items-center gap-2 rounded-md border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-xs font-medium text-blue-800 dark:border-blue-800/70 dark:bg-blue-950/50 dark:text-blue-300 tabular-nums">
                            <Loader2 className="size-3.5 animate-spin shrink-0" aria-hidden="true" />
                            <span>
                                {syncProgress ? `Syncing (${syncProgress.processed})` : 'Syncing Pipedrive...'}
                            </span>
                        </div>
                    )}

                    {/* Unified Pipedrive Sync dropdown */}
                    <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={syncingPipedrive || !isPipedriveConfigured}
                                title={
                                    isPipedriveConfigured
                                        ? 'Synchronise deals from Pipedrive'
                                        : 'Configure Pipedrive API key in Admin Settings'
                                }
                                className="h-9 gap-1.5"
                            >
                                {syncingPipedrive ? (
                                    <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                                ) : (
                                    <img
                                        src="/pipedrive.jpeg"
                                        alt=""
                                        aria-hidden="true"
                                        className={cn('size-4 rounded-xs object-cover', !isPipedriveConfigured && 'grayscale opacity-50')}
                                    />
                                )}
                                <span>Pipedrive</span>
                                <ChevronDown className="size-3.5 text-muted-foreground" aria-hidden="true" />
                            </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-56">
                            <DropdownMenuLabel>Pipedrive Synchronisation</DropdownMenuLabel>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem onClick={() => handleSync('quick')} disabled={syncingPipedrive || !isPipedriveConfigured}>
                                <RefreshCcw className="size-3.5" aria-hidden="true" />
                                <div className="flex flex-col">
                                    <span>Sync Recent Deals</span>
                                    <span className="text-[11px] text-muted-foreground">Latest 50 updated deals</span>
                                </div>
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={() => handleSync('full')} disabled={syncingPipedrive || !isPipedriveConfigured}>
                                <Layers className="size-3.5" aria-hidden="true" />
                                <div className="flex flex-col">
                                    <span>Sync All Deals</span>
                                    <span className="text-[11px] text-muted-foreground">Full Pipedrive dataset</span>
                                </div>
                            </DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>

                    <Button
                        type="button"
                        size="sm"
                        className={cn('h-9 gap-1.5', projectPrimaryButton)}
                        onClick={() => setFormDialog({ open: true, mode: 'create', project: null })}
                    >
                        <Plus className="size-4" aria-hidden="true" />
                        New Project
                    </Button>
                </div>
            </header>

            {/* Main Surface */}
            <div className="rounded-xl border border-border bg-card overflow-hidden">
                {/* Filter & View Toolbar */}
                <div className="p-3 sm:p-4 border-b border-border bg-muted/20 flex flex-col gap-3">
                    <div className="flex flex-wrap items-center gap-2">
                        {/* Search */}
                        <div className="relative flex-1 min-w-[220px]">
                            <Search
                                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground"
                                aria-hidden="true"
                            />
                            <Input
                                type="text"
                                aria-label="Search projects, clients, companies, or deal IDs"
                                placeholder="Search projects, companies, contacts, or deal IDs..."
                                value={searchInput}
                                onChange={(e) => setSearchInput(e.target.value)}
                                className="h-9 pl-9 pr-8 bg-background text-sm"
                            />
                            {searchInput && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        setSearchInput('');
                                        updateUrl({ search: '', page: 1 });
                                    }}
                                    aria-label="Clear search"
                                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground"
                                >
                                    <X className="size-3.5" aria-hidden="true" />
                                </button>
                            )}
                        </div>

                        {/* Status Filter */}
                        <Select
                            value={statusFilter}
                            onValueChange={(val) => updateUrl({ status: val, page: 1 })}
                        >
                            <SelectTrigger
                                aria-label="Filter by project status"
                                className={cn(
                                    'h-9 w-[132px] text-xs bg-background',
                                    statusFilter !== 'all' && 'border-blue-300 bg-blue-50/60 text-blue-800 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-300'
                                )}
                            >
                                <SelectValue placeholder="Status" />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="all">All Statuses</SelectItem>
                                <SelectItem value="Budget">Budget</SelectItem>
                                <SelectItem value="Tender">Tender</SelectItem>
                                <SelectItem value="Live">Live</SelectItem>
                            </SelectContent>
                        </Select>

                        {/* Deal Owner Filter */}
                        <Select
                            value={dealOwner}
                            onValueChange={(val) => updateUrl({ dealOwner: val, page: 1 })}
                        >
                            <SelectTrigger
                                aria-label="Filter by deal owner"
                                className={cn(
                                    'h-9 w-[160px] text-xs bg-background',
                                    dealOwner !== 'all' && 'border-blue-300 bg-blue-50/60 text-blue-800 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-300'
                                )}
                            >
                                <SelectValue placeholder="Deal Owner" />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="all">All Deal Owners</SelectItem>
                                <SelectItem value="unassigned">Unassigned</SelectItem>
                                {owners.map((owner) => (
                                    <SelectItem key={owner} value={owner}>
                                        {owner}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>

                        {/* Estimator Filter */}
                        <Select
                            value={estimatorId}
                            onValueChange={(val) => updateUrl({ estimatorId: val, page: 1 })}
                        >
                            <SelectTrigger
                                aria-label="Filter by estimator"
                                className={cn(
                                    'h-9 w-[160px] text-xs bg-background',
                                    estimatorId !== 'all' && 'border-blue-300 bg-blue-50/60 text-blue-800 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-300'
                                )}
                            >
                                <SelectValue placeholder="Estimator" />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="all">All Estimators</SelectItem>
                                {estimators.map((est) => (
                                    <SelectItem key={est.id} value={est.id}>
                                        {est.name || est.email}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>

                        {/* Close Date Filter */}
                        <div className="w-[172px]">
                            <DateRangePicker
                                value={{
                                    from: startDate ? parseISO(startDate) : undefined,
                                    to: endDate ? parseISO(endDate) : undefined,
                                    preset: closeDateFilter,
                                }}
                                onChange={(val) => {
                                    updateUrl({
                                        closeDateFilter: val.preset,
                                        startDate: val.from ? format(val.from, 'yyyy-MM-dd') : null,
                                        endDate: val.to ? format(val.to, 'yyyy-MM-dd') : null,
                                        page: 1,
                                    });
                                }}
                            />
                        </div>

                        {hasActiveFilters && (
                            <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={clearAllFilters}
                                className="h-9 px-2.5 text-xs text-muted-foreground hover:text-foreground"
                            >
                                <X className="size-3.5" aria-hidden="true" />
                                Reset
                            </Button>
                        )}
                    </div>

                    {/* Secondary Toolbar Row: Grouping, View Mode, Columns, Refresh */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border/60">
                        <div className="flex items-center gap-2">
                            <div
                                role="group"
                                aria-label="Project grouping"
                                className="inline-flex rounded-md border border-border bg-muted/50 p-0.5"
                            >
                                <button
                                    type="button"
                                    aria-pressed={isGrouped}
                                    onClick={() => {
                                        setIsGrouped(true);
                                        setSelectedIds([]);
                                    }}
                                    className={cn(
                                        'rounded-xs px-2.5 py-1 text-xs font-medium transition-colors',
                                        isGrouped
                                            ? 'bg-background text-foreground shadow-xs'
                                            : 'text-muted-foreground hover:text-foreground'
                                    )}
                                >
                                    Grouped
                                </button>
                                <button
                                    type="button"
                                    aria-pressed={!isGrouped}
                                    onClick={() => setIsGrouped(false)}
                                    className={cn(
                                        'rounded-xs px-2.5 py-1 text-xs font-medium transition-colors',
                                        !isGrouped
                                            ? 'bg-background text-foreground shadow-xs'
                                            : 'text-muted-foreground hover:text-foreground'
                                    )}
                                >
                                    Individual
                                </button>
                            </div>

                            <span className="text-xs text-muted-foreground tabular-nums">
                                {loading && projects.length === 0
                                    ? 'Loading...'
                                    : `${totalProjects.toLocaleString()} ${totalProjects === 1 ? 'project' : 'projects'}`}
                            </span>
                        </div>

                        <div className="flex items-center gap-2">
                            <div className="hidden lg:inline-flex rounded-md border border-border bg-muted/50 p-0.5" role="group" aria-label="View layout">
                                <button
                                    type="button"
                                    aria-pressed={viewMode === 'TABLE'}
                                    onClick={() => toggleViewMode('TABLE')}
                                    aria-label="Table view"
                                    title="Table view"
                                    className={cn(
                                        'rounded-xs p-1.5 transition-colors',
                                        viewMode === 'TABLE'
                                            ? 'bg-background text-foreground shadow-xs'
                                            : 'text-muted-foreground hover:text-foreground'
                                    )}
                                >
                                    <Table2 className="size-3.5" aria-hidden="true" />
                                </button>
                                <button
                                    type="button"
                                    aria-pressed={viewMode === 'CARD'}
                                    onClick={() => toggleViewMode('CARD')}
                                    aria-label="Card view"
                                    title="Card view"
                                    className={cn(
                                        'rounded-xs p-1.5 transition-colors',
                                        viewMode === 'CARD'
                                            ? 'bg-background text-foreground shadow-xs'
                                            : 'text-muted-foreground hover:text-foreground'
                                    )}
                                >
                                    <LayoutGrid className="size-3.5" aria-hidden="true" />
                                </button>
                            </div>

                            {viewMode === 'TABLE' && (
                                <DropdownMenu>
                                    <DropdownMenuTrigger asChild>
                                        <Button type="button" variant="outline" size="sm" className="hidden lg:inline-flex h-8 gap-1.5 text-xs">
                                            <Settings2 className="size-3.5" aria-hidden="true" />
                                            Columns
                                        </Button>
                                    </DropdownMenuTrigger>
                                    <DropdownMenuContent align="end" className="w-48">
                                        <DropdownMenuLabel>Visible Columns</DropdownMenuLabel>
                                        <DropdownMenuSeparator />
                                        <DropdownMenuCheckboxItem
                                            checked={visibleColumns.dealOwner}
                                            onCheckedChange={() => toggleColumn('dealOwner')}
                                        >
                                            Deal Owner
                                        </DropdownMenuCheckboxItem>
                                        <DropdownMenuCheckboxItem
                                            checked={visibleColumns.estimator}
                                            onCheckedChange={() => toggleColumn('estimator')}
                                        >
                                            Estimator
                                        </DropdownMenuCheckboxItem>
                                        <DropdownMenuCheckboxItem
                                            checked={visibleColumns.dealValue}
                                            onCheckedChange={() => toggleColumn('dealValue')}
                                        >
                                            Deal Value
                                        </DropdownMenuCheckboxItem>
                                        <DropdownMenuCheckboxItem
                                            checked={visibleColumns.created}
                                            onCheckedChange={() => toggleColumn('created')}
                                        >
                                            Expected Close
                                        </DropdownMenuCheckboxItem>
                                    </DropdownMenuContent>
                                </DropdownMenu>
                            )}

                            <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={fetchProjects}
                                disabled={loading}
                                aria-label="Refresh projects"
                                className="h-8 gap-1.5 text-xs text-muted-foreground hover:text-foreground"
                            >
                                <RefreshCcw className={cn('size-3.5', loading && 'animate-spin')} aria-hidden="true" />
                                <span className="hidden sm:inline">Refresh</span>
                            </Button>
                        </div>
                    </div>
                </div>

                {/* Error State */}
                {fetchError ? (
                    <ProjectErrorState description={fetchError} onRetry={fetchProjects} />
                ) : loading && projects.length === 0 ? (
                    <ProjectsTableSkeleton rows={8} />
                ) : projects.length === 0 ? (
                    <ProjectEmptyState
                        icon={<Briefcase className="size-5" aria-hidden="true" />}
                        title={hasActiveFilters ? 'No projects match your filters' : 'No projects yet'}
                        description={
                            hasActiveFilters
                                ? 'Try broadening your search terms or clearing active filters.'
                                : 'Create your first project or synchronise deals from Pipedrive to start quoting.'
                        }
                        action={
                            hasActiveFilters ? (
                                <Button type="button" variant="outline" size="sm" onClick={clearAllFilters}>
                                    Clear Filters
                                </Button>
                            ) : (
                                <>
                                    <Button
                                        type="button"
                                        size="sm"
                                        className={projectPrimaryButton}
                                        onClick={() => setFormDialog({ open: true, mode: 'create', project: null })}
                                    >
                                        <Plus className="size-4" aria-hidden="true" />
                                        New Project
                                    </Button>
                                    {isPipedriveConfigured && (
                                        <Button
                                            type="button"
                                            variant="outline"
                                            size="sm"
                                            onClick={() => handleSync('quick')}
                                        >
                                            Sync Recent from Pipedrive
                                        </Button>
                                    )}
                                </>
                            )
                        }
                    />
                ) : (
                    <>
                        {/* Desktop Table View */}
                        <div className={cn('hidden overflow-x-auto', viewMode === 'TABLE' && 'lg:block')}>
                            <table className="w-full text-left border-collapse">
                                <thead>
                                    <tr className="border-b border-border bg-muted/30 text-xs font-medium text-muted-foreground">
                                        {!isGrouped && (
                                            <th className="w-10 px-4 py-2.5">
                                                <input
                                                    type="checkbox"
                                                    aria-label="Select all projects on this page"
                                                    checked={projects.length > 0 && selectedIds.length === projects.length}
                                                    onChange={toggleSelectAll}
                                                    className="size-4 rounded border-input accent-[var(--q2c-action,#0062b8)] cursor-pointer"
                                                />
                                            </th>
                                        )}
                                        <th className="px-4 py-2.5 min-w-[280px]">
                                            <button
                                                type="button"
                                                onClick={() => handleSort('projectName')}
                                                className="inline-flex items-center gap-1.5 hover:text-foreground transition-colors group"
                                            >
                                                <span>Project &amp; Customer</span>
                                                {renderSortIcon('projectName')}
                                            </button>
                                        </th>
                                        {visibleColumns.dealOwner && (
                                            <th className="px-3 py-2.5 w-20 text-center">Owner</th>
                                        )}
                                        {visibleColumns.estimator && (
                                            <th className="px-3 py-2.5 w-24 text-center">Estimator</th>
                                        )}
                                        <th className="px-3 py-2.5 w-28">
                                            <button
                                                type="button"
                                                onClick={() => handleSort('projectStatus')}
                                                className="inline-flex items-center gap-1.5 hover:text-foreground transition-colors group"
                                            >
                                                <span>Status</span>
                                                {renderSortIcon('projectStatus')}
                                            </button>
                                        </th>
                                        <th className="px-3 py-2.5 w-44">Pipedrive Deal</th>
                                        {visibleColumns.dealValue && (
                                            <th className="px-3 py-2.5 w-28 text-right">
                                                <button
                                                    type="button"
                                                    onClick={() => handleSort('dealValue')}
                                                    className="inline-flex items-center justify-end gap-1.5 hover:text-foreground transition-colors group ml-auto"
                                                >
                                                    <span>Value</span>
                                                    {renderSortIcon('dealValue')}
                                                </button>
                                            </th>
                                        )}
                                        {visibleColumns.created && (
                                            <th className="px-3 py-2.5 w-36 text-right">
                                                <button
                                                    type="button"
                                                    onClick={() => handleSort('expectedCloseDate')}
                                                    className="inline-flex items-center justify-end gap-1.5 hover:text-foreground transition-colors group ml-auto"
                                                >
                                                    <span>Expected Close</span>
                                                    {renderSortIcon('expectedCloseDate')}
                                                </button>
                                            </th>
                                        )}
                                        <th className="w-12 px-3 py-2.5 text-right">
                                            <span className="sr-only">Actions</span>
                                        </th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-border/70">
                                    {isGrouped
                                        ? groupedProjects.map((group) => {
                                              const firstProject = group.projects[0];
                                              const allQuotes = group.projects.flatMap((p) => p.quotes || []);
                                              const sortedQuotes = [...allQuotes].sort(
                                                  (a, b) =>
                                                      (b.updatedAt ? new Date(b.updatedAt).getTime() : 0) -
                                                      (a.updatedAt ? new Date(a.updatedAt).getTime() : 0)
                                              );
                                              const dealCounts = getGroupDealStatusCounts(group.projects);
                                              const rollupDealStatus =
                                                  dealCounts.distinctCount === 1
                                                      ? getGroupRollupPipedriveDealStatus(group.projects)
                                                      : null;
                                              const companyList = Array.from(group.companies);
                                              const clientList = Array.from(group.clients);

                                              return (
                                                  <tr
                                                      key={group.normalizedName}
                                                      onClick={() =>
                                                          router.push(`/projects/group/${encodeURIComponent(group.normalizedName)}`)
                                                      }
                                                      className={cn(
                                                          'group cursor-pointer transition-colors duration-[var(--motion-fast)] hover:bg-muted/40',
                                                          loading && 'opacity-60 pointer-events-none'
                                                      )}
                                                  >
                                                      <td className="px-4 py-3">
                                                          <div className="min-w-0">
                                                              <div className="flex items-center gap-2">
                                                                  <span className="text-sm font-semibold text-foreground group-hover:text-[var(--q2c-action,#0062b8)] transition-colors line-clamp-2">
                                                                      {group.name}
                                                                  </span>
                                                                  {group.projects.length > 1 && (
                                                                      <span className="inline-flex items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-1.5 py-0.5 text-[11px] font-medium text-blue-700 dark:border-blue-800/70 dark:bg-blue-950/50 dark:text-blue-300 shrink-0 tabular-nums">
                                                                          <Layers className="size-3" aria-hidden="true" />
                                                                          {group.projects.length}
                                                                      </span>
                                                                  )}
                                                              </div>
                                                              <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-muted-foreground">
                                                                  <TooltipProvider delayDuration={200}>
                                                                      <Tooltip>
                                                                          <TooltipTrigger asChild>
                                                                              <span
                                                                                  onClick={(e) => e.stopPropagation()}
                                                                                  className="inline-flex items-center gap-1 hover:text-foreground transition-colors"
                                                                              >
                                                                                  <Building2 className="size-3 shrink-0" aria-hidden="true" />
                                                                                  <span className="truncate max-w-[200px]">
                                                                                      {companyList.length === 0
                                                                                          ? 'No Company'
                                                                                          : companyList.length === 1
                                                                                          ? companyList[0]
                                                                                          : `${companyList[0]} +${companyList.length - 1}`}
                                                                                  </span>
                                                                              </span>
                                                                          </TooltipTrigger>
                                                                          {companyList.length > 1 && (
                                                                              <TooltipContent side="bottom" className="max-w-xs text-xs">
                                                                                  <p className="font-semibold mb-1">Companies</p>
                                                                                  <ul className="space-y-0.5">
                                                                                      {companyList.map((c) => (
                                                                                          <li key={c}>{c}</li>
                                                                                      ))}
                                                                                  </ul>
                                                                              </TooltipContent>
                                                                          )}
                                                                      </Tooltip>
                                                                  </TooltipProvider>

                                                                  {clientList.length > 0 && (
                                                                      <>
                                                                          <span aria-hidden="true">·</span>
                                                                          <TooltipProvider delayDuration={200}>
                                                                              <Tooltip>
                                                                                  <TooltipTrigger asChild>
                                                                                      <span
                                                                                          onClick={(e) => e.stopPropagation()}
                                                                                          className="inline-flex items-center gap-1 hover:text-foreground transition-colors"
                                                                                      >
                                                                                          <User className="size-3 shrink-0" aria-hidden="true" />
                                                                                          <span className="truncate max-w-[160px]">
                                                                                              {clientList.length === 1
                                                                                                  ? clientList[0]
                                                                                                  : `${clientList.length} contacts`}
                                                                                          </span>
                                                                                      </span>
                                                                                  </TooltipTrigger>
                                                                                  {clientList.length > 1 && (
                                                                                      <TooltipContent side="bottom" className="max-w-xs text-xs">
                                                                                          <p className="font-semibold mb-1">Contacts</p>
                                                                                          <ul className="space-y-0.5">
                                                                                              {clientList.map((c) => (
                                                                                                  <li key={c}>{c}</li>
                                                                                              ))}
                                                                                          </ul>
                                                                                      </TooltipContent>
                                                                                  )}
                                                                              </Tooltip>
                                                                          </TooltipProvider>
                                                                      </>
                                                                  )}

                                                                  <span aria-hidden="true">·</span>
                                                                  <span className="inline-flex items-center gap-1 tabular-nums">
                                                                      <FileText className="size-3 shrink-0" aria-hidden="true" />
                                                                      {group.totalQuotes} {group.totalQuotes === 1 ? 'quote' : 'quotes'}
                                                                  </span>

                                                                  <span aria-hidden="true">·</span>
                                                                  <span>{formatRelativeActivity(group.latestActivity)}</span>
                                                              </div>
                                                          </div>
                                                      </td>

                                                      {visibleColumns.dealOwner && (
                                                          <td className="px-3 py-3 text-center">
                                                              <div className="flex justify-center">
                                                                  <PersonAvatar name={firstProject.pipedriveOwnerName} roleLabel="Deal Owner" />
                                                              </div>
                                                          </td>
                                                      )}

                                                      {visibleColumns.estimator && (
                                                          <td className="px-3 py-3 text-center">
                                                              <div className="flex justify-center">
                                                                  <EstimatorStack quotes={sortedQuotes} limit={2} />
                                                              </div>
                                                          </td>
                                                      )}

                                                      <td className="px-3 py-3">
                                                          <ProjectStatusBadge status={firstProject.projectStatus} />
                                                      </td>

                                                      <td className="px-3 py-3">
                                                          {dealCounts.distinctCount === 0 ? (
                                                              <span className="text-xs text-muted-foreground">—</span>
                                                          ) : rollupDealStatus ? (
                                                              <DealStatusBadge status={rollupDealStatus} />
                                                          ) : (
                                                              <div className="inline-flex flex-wrap items-center gap-1.5 rounded-full border border-border bg-muted/40 px-2.5 py-0.5 text-xs font-medium text-foreground tabular-nums">
                                                                  {dealCounts.open > 0 && (
                                                                      <span className="inline-flex items-center gap-1">
                                                                          <span className="size-1.5 rounded-full bg-blue-500" aria-hidden="true" />
                                                                          {dealCounts.open} Open
                                                                      </span>
                                                                  )}
                                                                  {dealCounts.won > 0 && (
                                                                      <span className="inline-flex items-center gap-1">
                                                                          <span className="size-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
                                                                          {dealCounts.won} Won
                                                                      </span>
                                                                  )}
                                                                  {dealCounts.lost > 0 && (
                                                                      <span className="inline-flex items-center gap-1">
                                                                          <span className="size-1.5 rounded-full bg-rose-500" aria-hidden="true" />
                                                                          {dealCounts.lost} Lost
                                                                      </span>
                                                                  )}
                                                              </div>
                                                          )}
                                                      </td>

                                                      {visibleColumns.dealValue && (
                                                          <td className="px-3 py-3 text-right text-xs font-medium text-foreground tabular-nums whitespace-nowrap">
                                                              {group.totalDealValue > 0 ? formatCurrency(group.totalDealValue, 0) : '—'}
                                                          </td>
                                                      )}

                                                      {visibleColumns.created && (
                                                          <td className="px-3 py-3 text-right">
                                                              <CloseDateDisplay date={group.expectedCloseDate} align="right" />
                                                          </td>
                                                      )}

                                                      <td className="px-3 py-3 text-right">
                                                          <ChevronRight
                                                              className="size-4 text-muted-foreground group-hover:text-foreground group-hover:translate-x-0.5 transition-all ml-auto"
                                                              aria-hidden="true"
                                                          />
                                                      </td>
                                                  </tr>
                                              );
                                          })
                                        : projects.map((project) => {
                                              const company = getProjectCompanyDisplay(project);
                                              const contact = getProjectClientDisplay(project);
                                              const quoteCount = project._count?.quotes ?? project.quotes?.length ?? 0;
                                              const isSelected = selectedIds.includes(project.id);

                                              return (
                                                  <tr
                                                      key={project.id}
                                                      onClick={() => router.push(`/projects/${project.id}`)}
                                                      className={cn(
                                                          'group cursor-pointer transition-colors duration-[var(--motion-fast)] hover:bg-muted/40',
                                                          isSelected && 'bg-blue-50/50 dark:bg-blue-950/20',
                                                          loading && 'opacity-60 pointer-events-none'
                                                      )}
                                                  >
                                                      <td className="px-4 py-3" onClick={(e) => e.stopPropagation()}>
                                                          <input
                                                              type="checkbox"
                                                              aria-label={`Select ${project.projectName}`}
                                                              checked={isSelected}
                                                              onChange={() => toggleSelect(project.id)}
                                                              className="size-4 rounded border-input accent-[var(--q2c-action,#0062b8)] cursor-pointer"
                                                          />
                                                      </td>

                                                      <td className="px-4 py-3">
                                                          <div className="min-w-0">
                                                              <div className="flex items-center gap-2">
                                                                  <span className="text-sm font-semibold text-foreground group-hover:text-[var(--q2c-action,#0062b8)] transition-colors line-clamp-2">
                                                                      {project.projectName}
                                                                  </span>
                                                                  {project.pipedrive_deal_id && (
                                                                      <span className="text-[11px] font-mono text-muted-foreground tabular-nums shrink-0">
                                                                          #{project.pipedrive_deal_id}
                                                                      </span>
                                                                  )}
                                                              </div>
                                                              <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-muted-foreground">
                                                                  <span className="inline-flex items-center gap-1">
                                                                      <Building2 className="size-3 shrink-0" aria-hidden="true" />
                                                                      <span className="truncate max-w-[200px]">{company}</span>
                                                                  </span>
                                                                  {contact !== 'No Contact' && (
                                                                      <>
                                                                          <span aria-hidden="true">·</span>
                                                                          <span className="inline-flex items-center gap-1">
                                                                              <User className="size-3 shrink-0" aria-hidden="true" />
                                                                              <span className="truncate max-w-[160px]">{contact}</span>
                                                                          </span>
                                                                      </>
                                                                  )}
                                                                  <span aria-hidden="true">·</span>
                                                                  <span className="inline-flex items-center gap-1 tabular-nums">
                                                                      <FileText className="size-3 shrink-0" aria-hidden="true" />
                                                                      {quoteCount} {quoteCount === 1 ? 'quote' : 'quotes'}
                                                                  </span>
                                                                  <span aria-hidden="true">·</span>
                                                                  <span>{formatRelativeActivity(project.updatedAt || project.createdAt)}</span>
                                                              </div>
                                                          </div>
                                                      </td>

                                                      {visibleColumns.dealOwner && (
                                                          <td className="px-3 py-3 text-center">
                                                              <div className="flex justify-center">
                                                                  <PersonAvatar name={project.pipedriveOwnerName} roleLabel="Deal Owner" />
                                                              </div>
                                                          </td>
                                                      )}

                                                      {visibleColumns.estimator && (
                                                          <td className="px-3 py-3 text-center">
                                                              <div className="flex justify-center">
                                                                  <EstimatorStack quotes={project.quotes} limit={2} />
                                                              </div>
                                                          </td>
                                                      )}

                                                      <td className="px-3 py-3">
                                                          <ProjectStatusBadge status={project.projectStatus} />
                                                      </td>

                                                      <td className="px-3 py-3">
                                                          {project.pipedriveDealStatus && project.pipedriveDealStatus.trim() !== '' ? (
                                                              <DealStatusBadge status={project.pipedriveDealStatus} />
                                                          ) : (
                                                              <span className="text-xs text-muted-foreground">—</span>
                                                          )}
                                                      </td>

                                                      {visibleColumns.dealValue && (
                                                          <td className="px-3 py-3 text-right text-xs font-medium text-foreground tabular-nums whitespace-nowrap">
                                                              {project.dealValue ? formatCurrency(project.dealValue, 0) : '—'}
                                                          </td>
                                                      )}

                                                      {visibleColumns.created && (
                                                          <td className="px-3 py-3 text-right">
                                                              <CloseDateDisplay date={project.expectedCloseDate} align="right" />
                                                          </td>
                                                      )}

                                                      <td className="px-3 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                                                          <DropdownMenu>
                                                              <DropdownMenuTrigger asChild>
                                                                  <Button
                                                                      type="button"
                                                                      variant="ghost"
                                                                      size="icon-xs"
                                                                      aria-label={`Actions for ${project.projectName}`}
                                                                      className="text-muted-foreground hover:text-foreground"
                                                                  >
                                                                      <MoreHorizontal className="size-4" aria-hidden="true" />
                                                                  </Button>
                                                              </DropdownMenuTrigger>
                                                              <DropdownMenuContent align="end" className="w-48">
                                                                  <DropdownMenuItem
                                                                      onClick={() => router.push(`/projects/${project.id}`)}
                                                                  >
                                                                      <Briefcase className="size-3.5" aria-hidden="true" />
                                                                      Open Project
                                                                  </DropdownMenuItem>
                                                                  <DropdownMenuItem
                                                                      onClick={() =>
                                                                          setFormDialog({ open: true, mode: 'edit', project })
                                                                      }
                                                                  >
                                                                      <Edit2 className="size-3.5" aria-hidden="true" />
                                                                      Edit Project
                                                                  </DropdownMenuItem>
                                                                  {(project.pipedriveDealUrl || project.quoteFolder) && (
                                                                      <DropdownMenuSeparator />
                                                                  )}
                                                                  {project.pipedriveDealUrl && (
                                                                      <DropdownMenuItem asChild>
                                                                          <a
                                                                              href={project.pipedriveDealUrl}
                                                                              target="_blank"
                                                                              rel="noopener noreferrer"
                                                                          >
                                                                              <ExternalLink className="size-3.5" aria-hidden="true" />
                                                                              Open in Pipedrive
                                                                          </a>
                                                                      </DropdownMenuItem>
                                                                  )}
                                                                  {project.quoteFolder && (
                                                                      <DropdownMenuItem asChild>
                                                                          <a
                                                                              href={
                                                                                  project.quoteFolder.startsWith('http')
                                                                                      ? project.quoteFolder
                                                                                      : `https://${project.quoteFolder}`
                                                                              }
                                                                              target="_blank"
                                                                              rel="noopener noreferrer"
                                                                          >
                                                                              <FolderOpen className="size-3.5" aria-hidden="true" />
                                                                              Open Quote Folder
                                                                          </a>
                                                                      </DropdownMenuItem>
                                                                  )}
                                                                  <DropdownMenuSeparator />
                                                                  <DropdownMenuItem
                                                                      className="text-destructive focus:text-destructive focus:bg-destructive/10"
                                                                      onClick={() => setDeleteTarget(project)}
                                                                  >
                                                                      <Trash2 className="size-3.5" aria-hidden="true" />
                                                                      Delete Project
                                                                  </DropdownMenuItem>
                                                              </DropdownMenuContent>
                                                          </DropdownMenu>
                                                      </td>
                                                  </tr>
                                              );
                                          })}
                                </tbody>
                            </table>
                        </div>

                        {/* Card Grid View (Desktop CARD mode + Mobile/Tablet always) */}
                        <div className={cn('p-3 sm:p-4', viewMode === 'TABLE' ? 'lg:hidden' : 'block')}>
                            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                                {isGrouped
                                    ? groupedProjects.map((group) => (
                                          <MobileGroupedProjectCard
                                              key={group.normalizedName}
                                              group={group}
                                              onClick={() =>
                                                  router.push(`/projects/group/${encodeURIComponent(group.normalizedName)}`)
                                              }
                                          />
                                      ))
                                    : projects.map((project) => (
                                          <MobileProjectCard
                                              key={project.id}
                                              project={project}
                                              onOpen={(p) => router.push(`/projects/${p.id}`)}
                                              onEdit={(p) =>
                                                  setFormDialog({ open: true, mode: 'edit', project: p as Project })
                                              }
                                              onDelete={(p) => setDeleteTarget(p as Project)}
                                          />
                                      ))}
                            </div>
                        </div>

                        {/* Pagination Footer */}
                        <div className="px-4 py-3 border-t border-border bg-muted/20 flex flex-wrap items-center justify-between gap-3">
                            <div className="flex items-center gap-3 text-xs text-muted-foreground tabular-nums">
                                <span>
                                    Showing{' '}
                                    <span className="font-medium text-foreground">
                                        {Math.min((page - 1) * pageSize + 1, totalProjects)}
                                    </span>
                                    –
                                    <span className="font-medium text-foreground">
                                        {Math.min(page * pageSize, totalProjects)}
                                    </span>{' '}
                                    of <span className="font-medium text-foreground">{totalProjects}</span>
                                </span>

                                <label className="hidden sm:inline-flex items-center gap-1.5">
                                    <span>Rows</span>
                                    <select
                                        value={pageSize}
                                        onChange={(e) => updateUrl({ limit: parseInt(e.target.value, 10), page: 1 })}
                                        className="h-7 rounded border border-input bg-background px-1.5 text-xs text-foreground focus-visible:outline-2 focus-visible:outline-[var(--q2c-focus,#0062b8)]"
                                    >
                                        <option value="10">10</option>
                                        <option value="25">25</option>
                                        <option value="27">27</option>
                                        <option value="50">50</option>
                                        <option value="100">100</option>
                                    </select>
                                </label>
                            </div>

                            <div className="flex items-center gap-1.5">
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    disabled={page <= 1 || loading}
                                    onClick={() => updateUrl({ page: page - 1 })}
                                    className="h-8 px-2.5 text-xs"
                                >
                                    <ChevronLeft className="size-3.5" aria-hidden="true" />
                                    Previous
                                </Button>
                                <span className="px-2 text-xs text-muted-foreground tabular-nums">
                                    <span className="font-medium text-foreground">{page}</span> / {totalPages || 1}
                                </span>
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    disabled={page >= totalPages || loading}
                                    onClick={() => updateUrl({ page: page + 1 })}
                                    className="h-8 px-2.5 text-xs"
                                >
                                    Next
                                    <ChevronRight className="size-3.5" aria-hidden="true" />
                                </Button>
                            </div>
                        </div>
                    </>
                )}
            </div>

            {/* Create / Edit Project Dialog */}
            <ProjectFormDialog
                open={formDialog.open}
                onOpenChange={(open) => setFormDialog((prev) => ({ ...prev, open }))}
                mode={formDialog.mode}
                initialValues={
                    formDialog.project
                        ? {
                              id: formDialog.project.id,
                              projectName: formDialog.project.projectName,
                              clientName: formDialog.project.clientName || '',
                              companyName: formDialog.project.companyName || '',
                              projectReference: formDialog.project.projectReference || '',
                              projectDescription: formDialog.project.projectDescription || '',
                              projectStatus: formDialog.project.projectStatus,
                          }
                        : null
                }
                onSaved={() => fetchProjects()}
            />

            {/* Single Delete Confirmation Dialog */}
            <ConfirmActionDialog
                open={Boolean(deleteTarget)}
                onOpenChange={(open) => !open && setDeleteTarget(null)}
                title="Delete project?"
                description={
                    <div className="space-y-2">
                        <p>
                            You are about to permanently delete{' '}
                            <span className="font-semibold text-foreground">{deleteTarget?.projectName}</span>.
                        </p>
                        <p>
                            All associated quotations and revisions will also be permanently deleted. This action cannot be undone.
                        </p>
                    </div>
                }
                confirmLabel="Delete Project"
                destructive
                busy={actionLoading}
                onConfirm={handleDeleteSingle}
            />

            {/* Bulk Delete Confirmation Dialog */}
            <ConfirmActionDialog
                open={isBulkDeleteDialogOpen}
                onOpenChange={setIsBulkDeleteDialogOpen}
                title={`Delete ${selectedIds.length} selected ${selectedIds.length === 1 ? 'project' : 'projects'}?`}
                description={
                    <div className="space-y-2">
                        <p>
                            Deleting these {selectedIds.length} projects will permanently remove all associated quotations and revisions.
                        </p>
                        <p className="font-medium text-foreground">This action cannot be undone.</p>
                    </div>
                }
                confirmLabel={`Delete ${selectedIds.length} ${selectedIds.length === 1 ? 'Project' : 'Projects'}`}
                destructive
                busy={actionLoading}
                onConfirm={handleBulkDelete}
            />

            {/* Floating Bulk Selection Bar */}
            {selectedIds.length > 0 && !isGrouped && (
                <div
                    role="region"
                    aria-label="Bulk project actions"
                    className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 flex items-center gap-3 rounded-xl border border-border bg-card px-4 py-2.5 shadow-lg animate-in fade-in slide-in-from-bottom-3 duration-[var(--motion-base)]"
                >
                    <span className="text-xs font-semibold text-foreground tabular-nums pr-2 border-r border-border">
                        {selectedIds.length} selected
                    </span>
                    <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-8 text-xs"
                        onClick={() => setSelectedIds([])}
                    >
                        Clear
                    </Button>
                    <Button
                        type="button"
                        variant="destructive"
                        size="sm"
                        className="h-8 gap-1.5 text-xs"
                        onClick={() => setIsBulkDeleteDialogOpen(true)}
                    >
                        <Trash2 className="size-3.5" aria-hidden="true" />
                        Delete Selected
                    </Button>
                </div>
            )}
        </ProjectPageShell>
    );
}
