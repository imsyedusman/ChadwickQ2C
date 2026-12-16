'use client';

import { useState, useEffect, useCallback } from 'react';
import { useRouter, useParams, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import {
    ChevronLeft,
    RefreshCw,
    ArrowUp,
    ArrowDown,
    ChevronDown,
    AlertCircle,
    Plus,
    ExternalLink,
    FolderOpen,
    Link2,
    MoreHorizontal,
    Briefcase,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn, formatCurrency } from '@/lib/utils';
import { toast } from 'sonner';
import ProjectQuotesTable from '@/components/Project/ProjectQuotesTable';
import DuplicateQuoteDialog from '@/components/Dashboard/DuplicateQuoteDialog';
import LinkDealModal from '@/components/Project/LinkDealModal';
import {
    getProjectClientDisplay,
    getProjectCompanyDisplay,
    normalizeProjectName,
    getProjectStatusDisplay,
} from '@/lib/project-utils';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
    ProjectPageShell,
    ProjectDetailSkeleton,
    ProjectEmptyState,
    ProjectErrorState,
    DealStatusBadge,
    CloseDateDisplay,
    ConfirmActionDialog,
    projectPrimaryButton,
} from '@/components/Project/ProjectPrimitives';

interface SimplifiedProject {
    id: string;
    projectName: string;
    clientName: string | null;
    companyName: string | null;
    projectReference: string | null;
    projectDescription: string | null;
    projectStatus: string;
    createdAt: string;
    updatedAt: string;
    pipedrive_deal_id?: number | null;
    dealValue: number | null;
    currency?: string | null;
    dealCreatedAt?: string | null;
    expectedCloseDate?: string | null;
    quoteFolder?: string | null;
    pipedriveDealUrl?: string | null;
    client?: { name: string } | null;
    contact?: { name: string } | null;
    pipedriveOwnerName?: string | null;
    pipedriveDealStatus?: string | null;
}

interface FullProject extends SimplifiedProject {
    quotes: any[];
}

export default function GroupDetail() {
    const params = useParams();
    const router = useRouter();
    const searchParams = useSearchParams();

    const groupName = typeof params?.name === 'string' ? decodeURIComponent(params.name) : '';
    const currentSort = searchParams?.get('sort') || 'updatedAt';
    const currentDir = (searchParams?.get('dir') || 'desc') as 'asc' | 'desc';

    const [projects, setProjects] = useState<FullProject[]>([]);
    const [loading, setLoading] = useState(true);
    const [fetchError, setFetchError] = useState<string | null>(null);
    const [refreshing, setRefreshing] = useState(false);
    const [expandedProjects, setExpandedProjects] = useState<Set<string>>(new Set());

    const [isLinkModalOpen, setIsLinkModalOpen] = useState(false);
    const [linkingProjectId, setLinkingProjectId] = useState<string | null>(null);
    const [isCapped, setIsCapped] = useState(false);

    const [deleteQuoteTarget, setDeleteQuoteTarget] = useState<{ projectId: string; quoteId: string } | null>(null);
    const [actionLoading, setActionLoading] = useState(false);

    const [duplicateDialog, setDuplicateDialog] = useState<{
        isOpen: boolean;
        quoteId: string;
        projectId?: string;
        clientName: string;
        clientCompany: string;
        initialProjectName: string;
    }>({ isOpen: false, quoteId: '', clientName: '', clientCompany: '', initialProjectName: '' });

    const [stats, setStats] = useState({
        totalQuotes: 0,
        totalValue: 0,
        totalClients: 0,
        totalCompanies: 0,
    });

    const fetchData = useCallback(async () => {
        if (!groupName) {
            toast.error('Invalid project name');
            router.push('/projects');
            return;
        }

        setFetchError(null);
        try {
            setRefreshing(true);
            const searchRes = await fetch(`/api/projects?search=${encodeURIComponent(groupName)}&limit=200`);
            if (!searchRes.ok) throw new Error('Failed to search projects');
            const searchData = await searchRes.json();

            const normalizedGroupName = normalizeProjectName(groupName);
            const matchingProjects = (searchData.projects as SimplifiedProject[]).filter(
                (p) => normalizeProjectName(p.projectName) === normalizedGroupName
            );

            if (matchingProjects.length === 0) {
                setProjects([]);
                setLoading(false);
                return;
            }

            const BATCH_SIZE = 10;
            const MAX_PROJECTS = 50;
            const projectsToFetch = matchingProjects.slice(0, MAX_PROJECTS);
            setIsCapped(matchingProjects.length > MAX_PROJECTS);

            const fullProjects: FullProject[] = [];
            for (let i = 0; i < projectsToFetch.length; i += BATCH_SIZE) {
                const batch = projectsToFetch.slice(i, i + BATCH_SIZE);
                const batchResults = await Promise.all(
                    batch.map(async (p) => {
                        try {
                            const res = await fetch(`/api/projects/${p.id}`);
                            if (!res.ok) return null;
                            const data = await res.json();
                            return { ...data.project, quotes: data.quotes || [] };
                        } catch (e) {
                            console.error(`Failed to fetch project ${p.id}`, e);
                            return null;
                        }
                    })
                );
                fullProjects.push(...(batchResults.filter(Boolean) as FullProject[]));
            }

            setProjects(fullProjects);
            if (fullProjects.length > 0) {
                setExpandedProjects((prev) => (prev.size > 0 ? prev : new Set([fullProjects[0].id])));
            }

            let tQuotes = 0;
            let tValue = 0;
            const clients = new Set<string>();
            const companies = new Set<string>();

            fullProjects.forEach((p) => {
                tQuotes += p.quotes.length;
                tValue += Number(p.dealValue) || 0;
                const cName = getProjectClientDisplay(p);
                if (cName && cName !== 'No Contact') clients.add(cName);
                const coName = getProjectCompanyDisplay(p);
                if (coName && coName !== 'No Company') companies.add(coName);
            });

            setStats({
                totalQuotes: tQuotes,
                totalValue: tValue,
                totalClients: clients.size,
                totalCompanies: companies.size,
            });
        } catch (error: any) {
            console.error('Failed to fetch group data:', error);
            setFetchError(error?.message || 'Unable to load grouped projects.');
        } finally {
            setLoading(false);
            setRefreshing(false);
        }
    }, [groupName, router]);

    useEffect(() => {
        fetchData();
    }, [fetchData]);

    const toggleProject = (id: string) => {
        setExpandedProjects((prev) => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    };

    const toggleSort = (column: string) => {
        const newDir = currentSort === column && currentDir === 'desc' ? 'asc' : 'desc';
        const urlParams = new URLSearchParams(searchParams?.toString() || '');
        urlParams.set('sort', column);
        urlParams.set('dir', newDir);
        router.push(`?${urlParams.toString()}`);
    };

    const renderSortIcon = (column: string) => {
        if (currentSort !== column) return null;
        return currentDir === 'asc' ? (
            <ArrowUp className="size-3 text-[var(--q2c-action,#0062b8)]" aria-hidden="true" />
        ) : (
            <ArrowDown className="size-3 text-[var(--q2c-action,#0062b8)]" aria-hidden="true" />
        );
    };

    const handleCreateQuote = async (project: FullProject) => {
        try {
            const res = await fetch('/api/quotes', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    projectId: project.id,
                    projectRef: project.projectName,
                    clientName: project.clientName,
                    clientCompany: project.companyName,
                    description: project.projectDescription,
                }),
            });
            if (!res.ok) throw new Error('Failed to create quote');
            const newQuote = await res.json();

            setProjects((prev) =>
                prev.map((p) => (p.id === project.id ? { ...p, quotes: [newQuote, ...p.quotes] } : p))
            );
            toast.success('Quote created');
        } catch {
            toast.error('Error creating quote');
        }
    };

    const handleCreateRevision = async (projectId: string, id: string) => {
        try {
            const res = await fetch(`/api/quotes/${id}/revision`, { method: 'POST' });
            if (!res.ok) throw new Error('Failed to create revision');
            const newQuote = await res.json();

            setProjects((prev) =>
                prev.map((p) => {
                    if (p.id !== projectId) return p;
                    const exists = p.quotes.some((q) => q.id === newQuote.id);
                    if (exists) {
                        return { ...p, quotes: p.quotes.map((q) => (q.id === newQuote.id ? newQuote : q)) };
                    }
                    return { ...p, quotes: [newQuote, ...p.quotes] };
                })
            );

            toast.success('Revision created');
        } catch {
            toast.error('Failed to create revision');
        }
    };

    const handleDuplicateQuoteClick = (projectId: string, quote: any) => {
        setDuplicateDialog({
            isOpen: true,
            quoteId: quote.id,
            projectId,
            clientName: quote.clientName || '',
            clientCompany: quote.clientCompany || '',
            initialProjectName: groupName,
        });
    };

    const handleDuplicateConfirm = async (
        clientName: string,
        clientCompany: string,
        projectName: string,
        pipedrivePersonId?: number | null,
        pipedriveOrgId?: number | null
    ) => {
        try {
            const res = await fetch(`/api/quotes/${duplicateDialog.quoteId}/duplicate`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    clientName,
                    clientCompany,
                    projectName,
                    pipedrivePersonId,
                    pipedriveOrgId,
                }),
            });
            if (!res.ok) throw new Error('Failed to duplicate');
            const newQuote = await res.json();

            const projectExists = projects.some((p) => p.id === newQuote.projectId);
            if (projectExists) {
                setProjects((prev) =>
                    prev.map((p) => {
                        if (p.id !== newQuote.projectId) return p;
                        const exists = p.quotes.some((q) => q.id === newQuote.id);
                        if (exists) {
                            return { ...p, quotes: p.quotes.map((q) => (q.id === newQuote.id ? newQuote : q)) };
                        }
                        const idx = p.quotes.findIndex((q) => q.id === duplicateDialog.quoteId);
                        if (idx > -1) {
                            const newArr = [...p.quotes];
                            newArr.splice(idx + 1, 0, newQuote);
                            return { ...p, quotes: newArr };
                        }
                        return { ...p, quotes: [newQuote, ...p.quotes] };
                    })
                );

                toast.success(
                    newQuote.linkedToExistingProject
                        ? `Linked to existing project: ${newQuote.projectName || projectName}`
                        : 'Quote duplicated'
                );
            } else {
                const normalizedGroupName = normalizeProjectName(groupName);
                const normalizedTargetName = normalizeProjectName(newQuote.projectName || projectName);
                if (normalizedGroupName === normalizedTargetName) {
                    toast.success('New project created in group');
                    fetchData();
                } else {
                    toast.success(
                        <div className="flex flex-col gap-1">
                            <span>
                                Duplicated to project: <strong>{newQuote.projectName || projectName}</strong>
                            </span>
                            <Button
                                variant="link"
                                className="h-auto p-0 text-[var(--q2c-action,#0062b8)] justify-start font-semibold"
                                onClick={() => router.push(`/projects/${newQuote.projectId}`)}
                            >
                                View Project
                            </Button>
                        </div>
                    );
                }
            }
        } catch {
            toast.error('Failed to duplicate quote');
        }
    };

    const confirmDeleteQuote = async () => {
        if (!deleteQuoteTarget) return;
        const { projectId, quoteId } = deleteQuoteTarget;
        setActionLoading(true);
        setProjects((prev) =>
            prev.map((p) => (p.id === projectId ? { ...p, quotes: p.quotes.filter((q) => q.id !== quoteId) } : p))
        );
        try {
            const res = await fetch('/api/quotes', {
                method: 'DELETE',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ ids: [quoteId] }),
            });
            if (!res.ok) throw new Error('Failed to delete');
            toast.success('Quote deleted');
            setDeleteQuoteTarget(null);
        } catch {
            toast.error('Failed to delete quote');
            fetchData();
        } finally {
            setActionLoading(false);
        }
    };

    const handleProjectStatusChange = async (projectId: string, newStatus: string) => {
        setProjects((prev) => prev.map((p) => (p.id === projectId ? { ...p, projectStatus: newStatus } : p)));
        try {
            const res = await fetch(`/api/projects/${projectId}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ projectStatus: newStatus }),
            });
            if (!res.ok) throw new Error('Failed to update');
            toast.success(`Status updated to ${newStatus}`);
        } catch {
            toast.error('Failed to update project status');
            fetchData();
        }
    };

    const handleRefresh = async (project: FullProject) => {
        if (!project?.pipedrive_deal_id) return;

        setRefreshing(true);
        try {
            const detailRes = await fetch(`/api/pipedrive/deal/${project.pipedrive_deal_id}`);
            const fullDeal = await detailRes.json();

            const res = await fetch(`/api/projects/${project.id}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    projectName: fullDeal.title,
                    dealValue: fullDeal.value,
                    currency: fullDeal.currency,
                    dealCreatedAt: fullDeal.add_time ? new Date(fullDeal.add_time) : undefined,
                    expectedCloseDate: fullDeal.expected_close_date ? new Date(fullDeal.expected_close_date) : undefined,
                    quoteFolder: fullDeal.quote_folder,
                    pipedriveDealUrl: `https://app.pipedrive.com/deal/${project.pipedrive_deal_id}`,
                    pipedriveDealStatus: fullDeal.status || null,
                    client: fullDeal.organization
                        ? {
                              pipedrive_org_id: fullDeal.organization.id,
                              name: fullDeal.organization.name,
                          }
                        : undefined,
                    contact: fullDeal.person
                        ? {
                              pipedrive_person_id: fullDeal.person.id,
                              name: fullDeal.person.name,
                          }
                        : undefined,
                }),
            });

            if (res.ok) {
                toast.success('Refreshed from Pipedrive');
                const updatedData = await res.json();
                setProjects((prev) => prev.map((p) => (p.id === project.id ? { ...p, ...updatedData } : p)));
                fetchData();
            } else {
                toast.error('Failed to refresh from Pipedrive');
            }
        } catch {
            toast.error('Error refreshing project');
        } finally {
            setRefreshing(false);
        }
    };

    const handleLinkDeal = async (deal: any) => {
        if (!linkingProjectId) return;

        setIsLinkModalOpen(false);
        setRefreshing(true);
        try {
            const detailRes = await fetch(`/api/pipedrive/deal/${deal.id}`);
            const fullDeal = await detailRes.json();

            const res = await fetch(`/api/projects/${linkingProjectId}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    pipedrive_deal_id: deal.id,
                    projectName: deal.title,
                    dealValue: fullDeal.value,
                    currency: fullDeal.currency,
                    dealCreatedAt: fullDeal.add_time ? new Date(fullDeal.add_time) : undefined,
                    expectedCloseDate: fullDeal.expected_close_date ? new Date(fullDeal.expected_close_date) : undefined,
                    quoteFolder: fullDeal.quote_folder,
                    pipedriveDealUrl: `https://app.pipedrive.com/deal/${deal.id}`,
                    client: fullDeal.organization
                        ? {
                              pipedrive_org_id: fullDeal.organization.id,
                              name: fullDeal.organization.name,
                          }
                        : undefined,
                    contact: fullDeal.person
                        ? {
                              pipedrive_person_id: fullDeal.person.id,
                              name: fullDeal.person.name,
                          }
                        : undefined,
                }),
            });

            if (res.ok) {
                toast.success('Project linked to Pipedrive deal');
                fetchData();
            } else {
                toast.error('Failed to link deal');
            }
        } catch {
            toast.error('Error linking deal');
        } finally {
            setRefreshing(false);
            setLinkingProjectId(null);
        }
    };

    if (loading) {
        return <ProjectDetailSkeleton />;
    }

    if (fetchError) {
        return (
            <ProjectPageShell>
                <div className="mb-4">
                    <Link
                        href="/projects"
                        className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
                    >
                        <ChevronLeft className="size-3.5" aria-hidden="true" />
                        Projects
                    </Link>
                </div>
                <div className="rounded-xl border border-border bg-card">
                    <ProjectErrorState title="Could not load project group" description={fetchError} onRetry={fetchData} />
                </div>
            </ProjectPageShell>
        );
    }

    if (projects.length === 0) {
        return (
            <ProjectPageShell>
                <div className="rounded-xl border border-border bg-card">
                    <ProjectEmptyState
                        icon={<AlertCircle className="size-5" aria-hidden="true" />}
                        title="No matching projects found"
                        description="We could not find any projects matching this grouped name."
                        action={
                            <Button type="button" variant="outline" size="sm" onClick={() => router.push('/projects')}>
                                Back to Projects
                            </Button>
                        }
                    />
                </div>
            </ProjectPageShell>
        );
    }

    const displayTitle = projects[0]?.projectName || groupName;

    return (
        <ProjectPageShell>
            {/* Header */}
            <header className="mb-5 space-y-2.5">
                <nav aria-label="Breadcrumb">
                    <Link
                        href="/projects"
                        className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
                    >
                        <ChevronLeft className="size-3.5" aria-hidden="true" />
                        Projects
                    </Link>
                </nav>

                <div className="flex flex-wrap items-end justify-between gap-3">
                    <div className="min-w-0">
                        <h1 className="text-2xl leading-8 font-semibold tracking-tight text-foreground sm:text-[26px] sm:leading-8">
                            {displayTitle}
                        </h1>
                        <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted-foreground tabular-nums">
                            <span>
                                {projects.length} {projects.length === 1 ? 'record' : 'records'}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>
                                {stats.totalCompanies} {stats.totalCompanies === 1 ? 'company' : 'companies'}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>
                                {stats.totalClients} {stats.totalClients === 1 ? 'contact' : 'contacts'}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>
                                {stats.totalQuotes} {stats.totalQuotes === 1 ? 'quote' : 'quotes'}
                            </span>
                            {stats.totalValue > 0 && (
                                <>
                                    <span aria-hidden="true">·</span>
                                    <span className="font-semibold text-foreground">
                                        {formatCurrency(stats.totalValue, 0)}
                                    </span>
                                </>
                            )}
                        </div>
                    </div>
                </div>
            </header>

            {isCapped && (
                <div className="mb-4 flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-300">
                    <AlertCircle className="size-4 shrink-0" aria-hidden="true" />
                    <span>Showing the first 50 matching project records in this group.</span>
                </div>
            )}

            {/* Collapsible Project Sections */}
            <div className="space-y-3">
                {projects.map((project) => {
                    const isExpanded = expandedProjects.has(project.id);
                    const dealVal = project.dealValue ? Number(project.dealValue) : null;

                    return (
                        <section
                            key={project.id}
                            className={cn(
                                'rounded-xl border bg-card overflow-hidden transition-[border-color,box-shadow] duration-[var(--motion-base)] ease-[var(--motion-ease)]',
                                isExpanded ? 'border-blue-200 dark:border-blue-800/70 shadow-xs' : 'border-border'
                            )}
                        >
                            {/* Accordion Header */}
                            <div
                                role="button"
                                tabIndex={0}
                                aria-expanded={isExpanded}
                                onClick={() => toggleProject(project.id)}
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter' || e.key === ' ') {
                                        e.preventDefault();
                                        toggleProject(project.id);
                                    }
                                }}
                                className={cn(
                                    'px-4 py-3.5 flex flex-wrap items-center justify-between gap-4 cursor-pointer select-none transition-colors hover:bg-muted/30 focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[var(--q2c-focus,#0062b8)]',
                                    isExpanded && 'border-b border-border bg-muted/20'
                                )}
                            >
                                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-[minmax(180px,1.2fr)_minmax(140px,1fr)_minmax(130px,0.9fr)_minmax(110px,0.7fr)_minmax(110px,0.7fr)] gap-x-5 gap-y-2 flex-1 min-w-0 text-xs">
                                    <div className="min-w-0">
                                        <p className="text-[11px] text-muted-foreground">Company</p>
                                        <p className="mt-0.5 text-sm font-semibold text-foreground truncate">
                                            {getProjectCompanyDisplay(project)}
                                        </p>
                                    </div>
                                    <div className="min-w-0">
                                        <p className="text-[11px] text-muted-foreground">Client Contact</p>
                                        <p className="mt-0.5 font-medium text-foreground truncate">
                                            {getProjectClientDisplay(project)}
                                        </p>
                                    </div>
                                    <div className="min-w-0">
                                        <p className="text-[11px] text-muted-foreground">Deal Owner</p>
                                        <p className="mt-0.5 font-medium text-foreground truncate">
                                            {project.pipedriveOwnerName || (
                                                <span className="text-muted-foreground">Unassigned</span>
                                            )}
                                        </p>
                                    </div>
                                    <div className="min-w-0">
                                        <p className="text-[11px] text-muted-foreground">Deal Value</p>
                                        <p className="mt-0.5 font-semibold text-foreground tabular-nums">
                                            {dealVal && !Number.isNaN(dealVal) ? formatCurrency(dealVal, 0) : '—'}
                                        </p>
                                    </div>
                                    <div className="hidden lg:block min-w-0">
                                        <p className="text-[11px] text-muted-foreground">Expected Close</p>
                                        <div className="mt-0.5">
                                            <CloseDateDisplay date={project.expectedCloseDate} align="left" showUrgency={false} />
                                        </div>
                                    </div>
                                </div>

                                <div className="flex items-center gap-2 shrink-0" onClick={(e) => e.stopPropagation()}>
                                    <Select
                                        value={project.projectStatus}
                                        onValueChange={(val) => handleProjectStatusChange(project.id, val)}
                                    >
                                        <SelectTrigger
                                            aria-label={`Status for ${getProjectCompanyDisplay(project)}`}
                                            className={cn(
                                                'h-7 w-[100px] rounded-full border px-2.5 text-xs font-medium shadow-none',
                                                getProjectStatusDisplay(project.projectStatus).className
                                            )}
                                        >
                                            <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="Budget">Budget</SelectItem>
                                            <SelectItem value="Tender">Tender</SelectItem>
                                            <SelectItem value="Live">Live</SelectItem>
                                        </SelectContent>
                                    </Select>

                                    <DealStatusBadge status={project.pipedriveDealStatus} />

                                    <span className="hidden sm:inline-block text-xs text-muted-foreground tabular-nums px-1">
                                        {project.quotes.length} {project.quotes.length === 1 ? 'quote' : 'quotes'}
                                    </span>

                                    <DropdownMenu>
                                        <DropdownMenuTrigger asChild>
                                            <Button
                                                type="button"
                                                variant="ghost"
                                                size="icon-xs"
                                                aria-label={`Actions for ${getProjectCompanyDisplay(project)}`}
                                                className="text-muted-foreground hover:text-foreground"
                                            >
                                                <MoreHorizontal className="size-4" aria-hidden="true" />
                                            </Button>
                                        </DropdownMenuTrigger>
                                        <DropdownMenuContent align="end" className="w-48">
                                            <DropdownMenuItem onClick={() => router.push(`/projects/${project.id}`)}>
                                                <Briefcase className="size-3.5" aria-hidden="true" />
                                                Open Project Page
                                            </DropdownMenuItem>
                                            {project.pipedrive_deal_id ? (
                                                <DropdownMenuItem onClick={() => handleRefresh(project)} disabled={refreshing}>
                                                    <RefreshCw className={cn('size-3.5', refreshing && 'animate-spin')} aria-hidden="true" />
                                                    Sync from Pipedrive
                                                </DropdownMenuItem>
                                            ) : (
                                                <DropdownMenuItem
                                                    onClick={() => {
                                                        setLinkingProjectId(project.id);
                                                        setIsLinkModalOpen(true);
                                                    }}
                                                >
                                                    <Link2 className="size-3.5" aria-hidden="true" />
                                                    Link Pipedrive Deal
                                                </DropdownMenuItem>
                                            )}
                                            {(project.pipedriveDealUrl || project.quoteFolder) && <DropdownMenuSeparator />}
                                            {project.pipedriveDealUrl && (
                                                <DropdownMenuItem asChild>
                                                    <a href={project.pipedriveDealUrl} target="_blank" rel="noopener noreferrer">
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
                                        </DropdownMenuContent>
                                    </DropdownMenu>

                                    <ChevronDown
                                        onClick={() => toggleProject(project.id)}
                                        className={cn(
                                            'size-4 text-muted-foreground transition-transform duration-[var(--motion-base)] ease-[var(--motion-ease)]',
                                            isExpanded && 'rotate-180 text-foreground'
                                        )}
                                        aria-hidden="true"
                                    />
                                </div>
                            </div>

                            {/* Expanded Quotes Section */}
                            {isExpanded && (
                                <div className="animate-in fade-in duration-[var(--motion-fast)]">
                                    <div className="px-4 py-2.5 border-b border-border/70 bg-muted/10 flex items-center justify-between gap-2">
                                        <span className="text-xs font-medium text-muted-foreground">
                                            Quotations
                                            {project.pipedrive_deal_id && (
                                                <span className="ml-2 font-mono text-[11px] tabular-nums">
                                                    · Deal #{project.pipedrive_deal_id}
                                                </span>
                                            )}
                                        </span>
                                        <Button
                                            type="button"
                                            size="sm"
                                            onClick={() => handleCreateQuote(project)}
                                            className={cn('h-8 gap-1.5 text-xs', projectPrimaryButton)}
                                        >
                                            <Plus className="size-3.5" aria-hidden="true" />
                                            New Quote
                                        </Button>
                                    </div>

                                    <ProjectQuotesTable
                                        quotes={project.quotes}
                                        currentSort={currentSort}
                                        currentDir={currentDir}
                                        toggleSort={toggleSort}
                                        renderSortIcon={renderSortIcon}
                                        onUpdate={(id, diff) => {
                                            setProjects((prev) =>
                                                prev.map((p) =>
                                                    p.id === project.id
                                                        ? {
                                                              ...p,
                                                              quotes: p.quotes.map((q) =>
                                                                  q.id === id ? { ...q, ...diff } : q
                                                              ),
                                                          }
                                                        : p
                                                )
                                            );
                                        }}
                                        onDuplicate={(quote) => handleDuplicateQuoteClick(project.id, quote)}
                                        onCreateRevision={(id) => handleCreateRevision(project.id, id)}
                                        onDelete={(quoteId) => setDeleteQuoteTarget({ projectId: project.id, quoteId })}
                                    />
                                </div>
                            )}
                        </section>
                    );
                })}
            </div>

            {/* Modals */}
            <LinkDealModal
                isOpen={isLinkModalOpen}
                onClose={() => {
                    setIsLinkModalOpen(false);
                    setLinkingProjectId(null);
                }}
                onSelect={handleLinkDeal}
            />

            <DuplicateQuoteDialog
                isOpen={duplicateDialog.isOpen}
                onClose={() => setDuplicateDialog((prev) => ({ ...prev, isOpen: false }))}
                onDuplicate={handleDuplicateConfirm}
                initialClientName={duplicateDialog.clientName}
                initialClientCompany={duplicateDialog.clientCompany}
                initialProjectName={duplicateDialog.initialProjectName}
            />

            <ConfirmActionDialog
                open={Boolean(deleteQuoteTarget)}
                onOpenChange={(open) => !open && setDeleteQuoteTarget(null)}
                title="Delete quotation?"
                description="This quotation and its estimating data will be permanently deleted. This action cannot be undone."
                confirmLabel="Delete Quote"
                destructive
                busy={actionLoading}
                onConfirm={confirmDeleteQuote}
            />
        </ProjectPageShell>
    );
}
