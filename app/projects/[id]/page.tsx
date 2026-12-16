'use client';

import { useState, useEffect, useCallback } from 'react';
import { useRouter, useParams, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import {
    ChevronLeft,
    Plus,
    Link as LinkIcon,
    RefreshCw,
    ArrowUp,
    ArrowDown,
    MoreHorizontal,
    Edit2,
    ExternalLink,
    FolderOpen,
    Trash2,
    Briefcase,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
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
import { cn, formatCurrency } from '@/lib/utils';
import { toast } from 'sonner';
import LinkDealModal from '@/components/Project/LinkDealModal';
import ProjectFormDialog from '@/components/Project/ProjectFormDialog';
import {
    getProjectClientDisplay,
    getProjectCompanyDisplay,
    getProjectStatusDisplay,
} from '@/lib/project-utils';
import ProjectQuotesTable from '@/components/Project/ProjectQuotesTable';
import DuplicateQuoteDialog from '@/components/Dashboard/DuplicateQuoteDialog';
import {
    ProjectPageShell,
    ProjectDetailSkeleton,
    ProjectErrorState,
    ProjectEmptyState,
    DealStatusBadge,
    CloseDateDisplay,
    ConfirmActionDialog,
    formatRelativeActivity,
    projectPrimaryButton,
} from '@/components/Project/ProjectPrimitives';

export default function ProjectDetail() {
    const params = useParams();
    const router = useRouter();
    const searchParams = useSearchParams();

    const currentSort = searchParams?.get('sort') || 'updatedAt';
    const currentDir = (searchParams?.get('dir') || 'desc') as 'asc' | 'desc';

    const [project, setProject] = useState<any | null>(null);
    const [loading, setLoading] = useState(true);
    const [fetchError, setFetchError] = useState<string | null>(null);
    const [notFound, setNotFound] = useState(false);
    const [refreshing, setRefreshing] = useState(false);
    const [isLinkModalOpen, setIsLinkModalOpen] = useState(false);
    const [isEditModalOpen, setIsEditModalOpen] = useState(false);
    const [isDeleteProjectOpen, setIsDeleteProjectOpen] = useState(false);
    const [deleteQuoteId, setDeleteQuoteId] = useState<string | null>(null);
    const [actionLoading, setActionLoading] = useState(false);
    const [optimisticQuotes, setOptimisticQuotes] = useState<any[]>([]);
    const [duplicateDialog, setDuplicateDialog] = useState<{
        isOpen: boolean;
        quoteId: string;
        clientName: string;
        clientCompany: string;
        initialProjectName: string;
    }>({ isOpen: false, quoteId: '', clientName: '', clientCompany: '', initialProjectName: '' });

    const fetchProject = useCallback(async () => {
        if (!params?.id) return;
        setFetchError(null);
        setNotFound(false);
        try {
            const res = await fetch(`/api/projects/${params.id}`);
            if (res.status === 404) {
                setNotFound(true);
                setProject(null);
                return;
            }
            if (!res.ok) {
                const errData = await res.json().catch(() => ({}));
                throw new Error(errData.error || 'Failed to load project');
            }
            const result = await res.json();
            setProject({ ...result.project, quotes: result.quotes });
            setOptimisticQuotes(result.quotes || []);
        } catch (error: any) {
            console.error('Failed to fetch project:', error);
            setFetchError(error?.message || 'Unable to load project details.');
        } finally {
            setLoading(false);
        }
    }, [params?.id]);

    useEffect(() => {
        fetchProject();
    }, [fetchProject]);

    const handleCreateQuote = async () => {
        if (!project) return;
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

            setOptimisticQuotes((prev) => [newQuote, ...prev]);
            toast.success('Quote created');
            fetchProject();
        } catch {
            toast.error('Error creating quote');
        }
    };

    const handleCreateRevision = async (id: string) => {
        try {
            const res = await fetch(`/api/quotes/${id}/revision`, { method: 'POST' });
            if (!res.ok) throw new Error('Failed to create revision');
            const newQuote = await res.json();

            setOptimisticQuotes((prev) => {
                const exists = prev.some((q) => q.id === newQuote.id);
                if (exists) {
                    return prev.map((q) => (q.id === newQuote.id ? newQuote : q));
                }
                return [newQuote, ...prev];
            });

            toast.success('Revision created');
        } catch (err) {
            console.error(err);
            toast.error('Failed to create revision');
        }
    };

    const handleDuplicateQuoteClick = (quote: any) => {
        setDuplicateDialog({
            isOpen: true,
            quoteId: quote.id,
            clientName: quote.clientName || '',
            clientCompany: quote.clientCompany || '',
            initialProjectName: project?.projectName || quote.projectRef || '',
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

            if (!res.ok) throw new Error('Failed to duplicate quote');
            const newQuote = await res.json();

            if (newQuote.projectId === params?.id) {
                setOptimisticQuotes((prev) => {
                    const exists = prev.some((q) => q.id === newQuote.id);
                    if (exists) {
                        return prev.map((q) => (q.id === newQuote.id ? newQuote : q));
                    }
                    const idx = prev.findIndex((q) => q.id === duplicateDialog.quoteId);
                    if (idx > -1) {
                        const newArr = [...prev];
                        newArr.splice(idx + 1, 0, newQuote);
                        return newArr;
                    }
                    return [newQuote, ...prev];
                });

                toast.success(
                    newQuote.linkedToExistingProject
                        ? `Linked to existing project: ${newQuote.projectName}`
                        : 'Quote duplicated'
                );
            } else {
                toast.success(
                    <div className="flex flex-col gap-1">
                        <span>
                            Duplicated to project: <strong>{newQuote.projectName}</strong>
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
            fetchProject();
        } catch {
            toast.error('Failed to duplicate quote');
        }
    };

    const handleUpdateQuote = (id: string, diff: any) => {
        setOptimisticQuotes((prev) => prev.map((q) => (q.id === id ? { ...q, ...diff } : q)));
    };

    const confirmDeleteQuote = async () => {
        if (!deleteQuoteId) return;
        const targetId = deleteQuoteId;
        setActionLoading(true);
        setOptimisticQuotes((prev) => prev.filter((q) => q.id !== targetId));
        try {
            const res = await fetch('/api/quotes', {
                method: 'DELETE',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ ids: [targetId] }),
            });
            if (!res.ok) throw new Error('Failed to delete quote');
            toast.success('Quote deleted');
            setDeleteQuoteId(null);
            fetchProject();
        } catch {
            toast.error('Failed to delete quote');
            fetchProject();
        } finally {
            setActionLoading(false);
        }
    };

    const handleDeleteProject = async () => {
        if (!project) return;
        setActionLoading(true);
        try {
            const res = await fetch(`/api/projects/${project.id}`, { method: 'DELETE' });
            if (!res.ok) {
                const data = await res.json().catch(() => ({}));
                throw new Error(data.error || 'Failed to delete project');
            }
            toast.success('Project deleted');
            router.push('/projects');
        } catch (err: any) {
            toast.error(err?.message || 'Failed to delete project');
        } finally {
            setActionLoading(false);
        }
    };

    const handleProjectStatusChange = async (newStatus: string) => {
        if (!project) return;
        setProject({ ...project, projectStatus: newStatus });
        try {
            const res = await fetch(`/api/projects/${project.id}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ projectStatus: newStatus }),
            });
            if (!res.ok) throw new Error('Failed to update status');
            toast.success(`Status updated to ${newStatus}`);
        } catch {
            toast.error('Failed to update project status');
            fetchProject();
        }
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

    const handleLinkDeal = async (deal: any) => {
        setIsLinkModalOpen(false);
        setRefreshing(true);
        try {
            const detailRes = await fetch(`/api/pipedrive/deal/${deal.id}`);
            const fullDeal = await detailRes.json();

            const res = await fetch(`/api/projects/${params?.id}`, {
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
                fetchProject();
            } else {
                toast.error('Failed to link deal');
            }
        } catch {
            toast.error('Error linking deal');
        } finally {
            setRefreshing(false);
        }
    };

    const handleRefresh = async () => {
        if (!project?.pipedrive_deal_id) return;

        setRefreshing(true);
        try {
            const detailRes = await fetch(`/api/pipedrive/deal/${project.pipedrive_deal_id}`);
            const fullDeal = await detailRes.json();

            const res = await fetch(`/api/projects/${params?.id}`, {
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
                fetchProject();
            } else {
                toast.error('Failed to refresh from Pipedrive');
            }
        } catch {
            toast.error('Error refreshing project');
        } finally {
            setRefreshing(false);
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
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
                    >
                        <ChevronLeft className="size-3.5" aria-hidden="true" />
                        Back to Projects
                    </Link>
                </div>
                <div className="rounded-xl border border-border bg-card">
                    <ProjectErrorState
                        title="Could not load project"
                        description={fetchError}
                        onRetry={fetchProject}
                    />
                </div>
            </ProjectPageShell>
        );
    }

    if (notFound || !project) {
        return (
            <ProjectPageShell>
                <div className="rounded-xl border border-border bg-card">
                    <ProjectEmptyState
                        icon={<Briefcase className="size-5" aria-hidden="true" />}
                        title="Project not found"
                        description="This project may have been deleted or the link is no longer valid."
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

    const latestQuoteActivity = optimisticQuotes.length > 0 ? optimisticQuotes[0].updatedAt : project.updatedAt;
    const dealValueNum = project.dealValue !== null && project.dealValue !== undefined ? Number(project.dealValue) : null;

    return (
        <ProjectPageShell>
            {/* Breadcrumb & Header */}
            <header className="mb-5 space-y-3">
                <nav aria-label="Breadcrumb">
                    <Link
                        href="/projects"
                        className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
                    >
                        <ChevronLeft className="size-3.5" aria-hidden="true" />
                        Projects
                    </Link>
                </nav>

                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    <div className="min-w-0 space-y-2">
                        <div className="flex flex-wrap items-center gap-2.5">
                            <h1 className="text-2xl leading-8 font-semibold tracking-tight text-foreground sm:text-[26px] sm:leading-8">
                                {project.projectName}
                            </h1>

                            <Select value={project.projectStatus} onValueChange={handleProjectStatusChange}>
                                <SelectTrigger
                                    aria-label="Project status"
                                    className={cn(
                                        'h-7 w-[108px] rounded-full border px-2.5 text-xs font-medium shadow-none',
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

                            {project.pipedrive_deal_id && (
                                <span className="inline-flex items-center gap-1 rounded-full border border-border bg-muted/50 px-2.5 py-0.5 text-xs font-mono text-muted-foreground tabular-nums">
                                    <LinkIcon className="size-3" aria-hidden="true" />
                                    #{project.pipedrive_deal_id}
                                </span>
                            )}
                        </div>

                        {project.projectReference && (
                            <p className="text-xs text-muted-foreground">
                                Ref: <span className="font-medium text-foreground">{project.projectReference}</span>
                            </p>
                        )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <Button
                            type="button"
                            size="sm"
                            onClick={handleCreateQuote}
                            className={cn('h-9 gap-1.5', projectPrimaryButton)}
                        >
                            <Plus className="size-4" aria-hidden="true" />
                            New Quote
                        </Button>

                        <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    className="h-9 gap-1.5"
                                    aria-label="Project actions"
                                >
                                    <MoreHorizontal className="size-4" aria-hidden="true" />
                                    <span>Actions</span>
                                </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="w-52">
                                <DropdownMenuItem onClick={() => setIsEditModalOpen(true)}>
                                    <Edit2 className="size-3.5" aria-hidden="true" />
                                    Edit Project Details
                                </DropdownMenuItem>

                                {project.pipedrive_deal_id ? (
                                    <DropdownMenuItem onClick={handleRefresh} disabled={refreshing}>
                                        <RefreshCw className={cn('size-3.5', refreshing && 'animate-spin')} aria-hidden="true" />
                                        Sync from Pipedrive
                                    </DropdownMenuItem>
                                ) : (
                                    <DropdownMenuItem onClick={() => setIsLinkModalOpen(true)}>
                                        <LinkIcon className="size-3.5" aria-hidden="true" />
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

                                <DropdownMenuSeparator />
                                <DropdownMenuItem
                                    className="text-destructive focus:text-destructive focus:bg-destructive/10"
                                    onClick={() => setIsDeleteProjectOpen(true)}
                                >
                                    <Trash2 className="size-3.5" aria-hidden="true" />
                                    Delete Project
                                </DropdownMenuItem>
                            </DropdownMenuContent>
                        </DropdownMenu>
                    </div>
                </div>
            </header>

            {/* Dev Pricing Warning */}
            {process.env.NODE_ENV === 'development' &&
                optimisticQuotes.some((q) => q.totalExGST === undefined || q.totalExGST === null) && (
                    <div className="mb-4 rounded-lg border border-destructive/40 bg-destructive/5 px-3.5 py-2 text-xs font-medium text-destructive">
                        Pricing data incomplete: some quotes are missing totalExGST values.
                    </div>
                )}

            {/* Structured Project Summary Strip */}
            <section
                aria-label="Project details"
                className="mb-5 rounded-xl border border-border bg-card px-4 py-3.5"
            >
                <dl className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-x-5 gap-y-3 text-xs">
                    <div className="min-w-0">
                        <dt className="text-muted-foreground">Company</dt>
                        <dd className="mt-0.5 font-medium text-foreground truncate">
                            {getProjectCompanyDisplay(project)}
                        </dd>
                    </div>
                    <div className="min-w-0">
                        <dt className="text-muted-foreground">Client Contact</dt>
                        <dd className="mt-0.5 font-medium text-foreground truncate">
                            {getProjectClientDisplay(project)}
                        </dd>
                    </div>
                    <div className="min-w-0">
                        <dt className="text-muted-foreground">Deal Owner</dt>
                        <dd className="mt-0.5 font-medium text-foreground truncate">
                            {project.pipedriveOwnerName || <span className="text-muted-foreground">Unassigned</span>}
                        </dd>
                    </div>
                    <div className="min-w-0">
                        <dt className="text-muted-foreground">Deal Value</dt>
                        <dd className="mt-0.5 font-semibold text-foreground tabular-nums">
                            {dealValueNum && !Number.isNaN(dealValueNum) ? formatCurrency(dealValueNum, 0) : '—'}
                        </dd>
                    </div>
                    <div className="min-w-0">
                        <dt className="text-muted-foreground">Expected Close</dt>
                        <dd className="mt-0.5">
                            <CloseDateDisplay date={project.expectedCloseDate} align="left" />
                        </dd>
                    </div>
                    <div className="min-w-0">
                        <dt className="text-muted-foreground">Activity</dt>
                        <dd className="mt-0.5 font-medium text-foreground tabular-nums">
                            {optimisticQuotes.length} {optimisticQuotes.length === 1 ? 'quote' : 'quotes'}
                            <span className="block text-[11px] font-normal text-muted-foreground">
                                {formatRelativeActivity(latestQuoteActivity)}
                            </span>
                        </dd>
                    </div>
                </dl>

                {project.projectDescription && (
                    <div className="mt-3 pt-3 border-t border-border/70 text-xs text-muted-foreground leading-5 max-w-[75ch]">
                        {project.projectDescription}
                    </div>
                )}
            </section>

            {/* Associated Quotations Table */}
            <section aria-label="Project quotations" className="rounded-xl border border-border bg-card overflow-hidden">
                <div className="px-4 py-3 border-b border-border flex items-center justify-between gap-2">
                    <h2 className="text-sm font-semibold text-foreground">
                        Quotations &amp; Revisions
                        <span className="ml-2 text-xs font-normal text-muted-foreground tabular-nums">
                            ({optimisticQuotes.length})
                        </span>
                    </h2>
                </div>

                <ProjectQuotesTable
                    quotes={optimisticQuotes}
                    currentSort={currentSort}
                    currentDir={currentDir}
                    toggleSort={toggleSort}
                    renderSortIcon={renderSortIcon}
                    onUpdate={handleUpdateQuote}
                    onDuplicate={handleDuplicateQuoteClick}
                    onCreateRevision={handleCreateRevision}
                    onDelete={(id) => setDeleteQuoteId(id)}
                />
            </section>

            {/* Dialogs */}
            <LinkDealModal
                isOpen={isLinkModalOpen}
                onClose={() => setIsLinkModalOpen(false)}
                onSelect={handleLinkDeal}
            />

            <ProjectFormDialog
                open={isEditModalOpen}
                onOpenChange={setIsEditModalOpen}
                mode="edit"
                initialValues={{
                    id: project.id,
                    projectName: project.projectName,
                    clientName: project.clientName || '',
                    companyName: project.companyName || '',
                    projectReference: project.projectReference || '',
                    projectDescription: project.projectDescription || '',
                    projectStatus: project.projectStatus,
                }}
                onSaved={() => fetchProject()}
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
                open={Boolean(deleteQuoteId)}
                onOpenChange={(open) => !open && setDeleteQuoteId(null)}
                title="Delete quotation?"
                description="This quotation and its estimating data will be permanently deleted. This action cannot be undone."
                confirmLabel="Delete Quote"
                destructive
                busy={actionLoading}
                onConfirm={confirmDeleteQuote}
            />

            <ConfirmActionDialog
                open={isDeleteProjectOpen}
                onOpenChange={setIsDeleteProjectOpen}
                title="Delete project?"
                description={
                    <div className="space-y-1.5">
                        <p>
                            You are about to permanently delete{' '}
                            <span className="font-semibold text-foreground">{project.projectName}</span>.
                        </p>
                        <p>All associated quotations and revisions will also be permanently deleted.</p>
                    </div>
                }
                confirmLabel="Delete Project"
                destructive
                busy={actionLoading}
                onConfirm={handleDeleteProject}
            />
        </ProjectPageShell>
    );
}
