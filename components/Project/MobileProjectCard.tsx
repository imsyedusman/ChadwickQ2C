'use client';

import {
    Building2,
    ChevronRight,
    MoreHorizontal,
    FileText,
    User,
    Edit2,
    Trash2,
    ExternalLink,
    FolderOpen,
    Layers,
} from 'lucide-react';
import { cn, formatCurrency } from '@/lib/utils';
import {
    getProjectClientDisplay,
    getProjectCompanyDisplay,
    getGroupDealStatusCounts,
    getGroupRollupPipedriveDealStatus,
} from '@/lib/project-utils';
import {
    ProjectStatusBadge,
    DealStatusBadge,
    PersonAvatar,
    CloseDateDisplay,
    formatRelativeActivity,
} from '@/components/Project/ProjectPrimitives';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Button } from '@/components/ui/button';

export interface ProjectCardItem {
    id: string;
    projectName: string;
    clientName: string | null;
    companyName: string | null;
    projectStatus: string;
    createdAt: string;
    updatedAt: string;
    dealValue: number | null;
    pipedriveDealUrl?: string | null;
    quoteFolder?: string | null;
    pipedriveDealStatus?: string | null;
    client?: { name: string } | null;
    contact?: { name: string } | null;
    quotes: {
        id: string;
        updatedAt: string;
        creator: { id: string; name: string | null; email: string | null } | null;
    }[];
    pipedriveOwnerName?: string | null;
    _count?: {
        quotes: number;
    };
    expectedCloseDate?: string | Date | null;
}

export interface GroupedProjectCardItem {
    name: string;
    normalizedName: string;
    projects: ProjectCardItem[];
    totalDealValue: number;
    totalQuotes: number;
    latestActivity: Date;
    expectedCloseDate?: Date | null;
    clients: Set<string>;
    companies: Set<string>;
}

interface MobileProjectCardProps {
    project: ProjectCardItem;
    onOpen?: (project: ProjectCardItem) => void;
    onEdit?: (project: ProjectCardItem) => void;
    onDelete?: (project: ProjectCardItem) => void;
}

export default function MobileProjectCard({
    project,
    onOpen,
    onEdit,
    onDelete,
}: MobileProjectCardProps) {
    const latestEstimator = (() => {
        if (!project.quotes || project.quotes.length === 0) return null;
        const sorted = [...project.quotes].sort((a, b) => {
            const dateA = a.updatedAt ? new Date(a.updatedAt).getTime() : 0;
            const dateB = b.updatedAt ? new Date(b.updatedAt).getTime() : 0;
            return dateB - dateA;
        });
        return sorted.find((q) => q.creator)?.creator || null;
    })();

    const company = getProjectCompanyDisplay(project);
    const contact = getProjectClientDisplay(project);
    const quoteCount = project._count?.quotes ?? project.quotes?.length ?? 0;

    return (
        <div
            onClick={() => onOpen?.(project)}
            className={cn(
                'rounded-xl border border-border bg-card p-4 transition-[border-color,box-shadow,background-color] duration-[var(--motion-fast)] ease-[var(--motion-ease)] hover:border-blue-300/80 dark:hover:border-blue-800/80',
                onOpen && 'cursor-pointer'
            )}
        >
            <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                    <h3 className="text-sm font-semibold text-foreground leading-snug line-clamp-2">
                        {project.projectName}
                    </h3>
                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                        <span className="inline-flex items-center gap-1 min-w-0">
                            <Building2 className="size-3 shrink-0" aria-hidden="true" />
                            <span className="truncate">{company}</span>
                        </span>
                        {contact !== 'No Contact' && (
                            <span className="inline-flex items-center gap-1 min-w-0">
                                <User className="size-3 shrink-0" aria-hidden="true" />
                                <span className="truncate">{contact}</span>
                            </span>
                        )}
                    </div>
                </div>

                <DropdownMenu>
                    <DropdownMenuTrigger asChild onClick={(e) => e.stopPropagation()}>
                        <Button
                            type="button"
                            variant="ghost"
                            size="icon-xs"
                            aria-label={`Actions for ${project.projectName}`}
                            className="text-muted-foreground hover:text-foreground shrink-0"
                        >
                            <MoreHorizontal className="size-4" aria-hidden="true" />
                        </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-44" onClick={(e) => e.stopPropagation()}>
                        <DropdownMenuItem onClick={() => onEdit?.(project)}>
                            <Edit2 className="size-3.5" aria-hidden="true" />
                            Edit Project
                        </DropdownMenuItem>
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
                                    href={project.quoteFolder.startsWith('http') ? project.quoteFolder : `https://${project.quoteFolder}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                >
                                    <FolderOpen className="size-3.5" aria-hidden="true" />
                                    Quote Folder
                                </a>
                            </DropdownMenuItem>
                        )}
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                            className="text-destructive focus:text-destructive focus:bg-destructive/10"
                            onClick={() => onDelete?.(project)}
                        >
                            <Trash2 className="size-3.5" aria-hidden="true" />
                            Delete Project
                        </DropdownMenuItem>
                    </DropdownMenuContent>
                </DropdownMenu>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-1.5">
                <ProjectStatusBadge status={project.projectStatus} />
                <DealStatusBadge status={project.pipedriveDealStatus} />
            </div>

            <div className="mt-3 pt-3 border-t border-border/70 grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
                <div>
                    <p className="text-[11px] text-muted-foreground">Deal Value</p>
                    <p className="font-semibold text-foreground tabular-nums">
                        {project.dealValue ? formatCurrency(project.dealValue, 0) : '—'}
                    </p>
                </div>
                <div className="text-right">
                    <p className="text-[11px] text-muted-foreground">Expected Close</p>
                    <CloseDateDisplay date={project.expectedCloseDate} align="right" />
                </div>
            </div>

            <div className="mt-3 pt-2.5 border-t border-border/70 flex items-center justify-between gap-2 text-xs text-muted-foreground">
                <div className="flex items-center gap-2 min-w-0">
                    <span className="inline-flex items-center gap-1 tabular-nums">
                        <FileText className="size-3 shrink-0" aria-hidden="true" />
                        {quoteCount} {quoteCount === 1 ? 'quote' : 'quotes'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="truncate">{formatRelativeActivity(project.updatedAt || project.createdAt)}</span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                    {project.pipedriveOwnerName && (
                        <PersonAvatar name={project.pipedriveOwnerName} roleLabel="Deal Owner" size="xs" />
                    )}
                    {latestEstimator && (
                        <PersonAvatar
                            name={latestEstimator.name}
                            subtitle={latestEstimator.email}
                            roleLabel="Estimator"
                            size="xs"
                        />
                    )}
                </div>
            </div>
        </div>
    );
}

export function MobileGroupedProjectCard({
    group,
    onClick,
}: {
    group: GroupedProjectCardItem;
    onClick: () => void;
}) {
    const latestProject = group.projects[0];
    const firstCompany = group.companies.size > 0 ? Array.from(group.companies)[0] : 'No Company';
    const dealCounts = getGroupDealStatusCounts(group.projects);
    const rollupDealStatus = dealCounts.distinctCount === 1 ? getGroupRollupPipedriveDealStatus(group.projects) : null;

    const latestEstimator = (() => {
        const allQuotes = group.projects.flatMap((p) => p.quotes || []);
        if (allQuotes.length === 0) return null;
        const sorted = [...allQuotes].sort((a, b) => {
            const dateA = a.updatedAt ? new Date(a.updatedAt).getTime() : 0;
            const dateB = b.updatedAt ? new Date(b.updatedAt).getTime() : 0;
            return dateB - dateA;
        });
        return sorted.find((q) => q.creator)?.creator || null;
    })();

    return (
        <button
            type="button"
            onClick={onClick}
            className="w-full text-left rounded-xl border border-border bg-card p-4 transition-[border-color,box-shadow,background-color] duration-[var(--motion-fast)] ease-[var(--motion-ease)] hover:border-blue-300/80 dark:hover:border-blue-800/80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--q2c-focus,#0062b8)] group"
        >
            <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                        <h3 className="text-sm font-semibold text-foreground leading-snug line-clamp-2 group-hover:text-[var(--q2c-action,#0062b8)] transition-colors">
                            {group.name}
                        </h3>
                        {group.projects.length > 1 && (
                            <span className="inline-flex items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-1.5 py-0.5 text-[11px] font-medium text-blue-700 dark:border-blue-800/70 dark:bg-blue-950/50 dark:text-blue-300 shrink-0 tabular-nums">
                                <Layers className="size-3" aria-hidden="true" />
                                {group.projects.length}
                            </span>
                        )}
                    </div>
                    <div className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
                        <Building2 className="size-3 shrink-0" aria-hidden="true" />
                        <span className="truncate">
                            {firstCompany}
                            {group.companies.size > 1 && (
                                <span className="ml-1 text-[var(--q2c-action,#0062b8)] font-medium">
                                    +{group.companies.size - 1} more
                                </span>
                            )}
                        </span>
                    </div>
                </div>
                <ChevronRight
                    className="size-4 text-muted-foreground group-hover:text-foreground group-hover:translate-x-0.5 transition-all shrink-0 mt-0.5"
                    aria-hidden="true"
                />
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-1.5">
                <ProjectStatusBadge status={latestProject.projectStatus} />
                {rollupDealStatus ? (
                    <DealStatusBadge status={rollupDealStatus} />
                ) : dealCounts.distinctCount > 1 ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted/40 px-2.5 py-0.5 text-xs font-medium text-foreground tabular-nums">
                        {dealCounts.open > 0 && <span>{dealCounts.open} Open</span>}
                        {dealCounts.won > 0 && <span>{dealCounts.won} Won</span>}
                        {dealCounts.lost > 0 && <span>{dealCounts.lost} Lost</span>}
                    </span>
                ) : null}
            </div>

            <div className="mt-3 pt-3 border-t border-border/70 grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
                <div>
                    <p className="text-[11px] text-muted-foreground">Aggregated Value</p>
                    <p className="font-semibold text-foreground tabular-nums">
                        {group.totalDealValue > 0 ? formatCurrency(group.totalDealValue, 0) : '—'}
                    </p>
                </div>
                <div className="text-right">
                    <p className="text-[11px] text-muted-foreground">Expected Close</p>
                    <CloseDateDisplay date={group.expectedCloseDate ?? latestProject.expectedCloseDate} align="right" />
                </div>
            </div>

            <div className="mt-3 pt-2.5 border-t border-border/70 flex items-center justify-between gap-2 text-xs text-muted-foreground">
                <div className="flex items-center gap-2 min-w-0 tabular-nums">
                    <span className="inline-flex items-center gap-1">
                        <FileText className="size-3 shrink-0" aria-hidden="true" />
                        {group.totalQuotes} {group.totalQuotes === 1 ? 'quote' : 'quotes'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="truncate">{formatRelativeActivity(group.latestActivity)}</span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                    {latestProject.pipedriveOwnerName && (
                        <PersonAvatar name={latestProject.pipedriveOwnerName} roleLabel="Deal Owner" size="xs" />
                    )}
                    {latestEstimator && (
                        <PersonAvatar
                            name={latestEstimator.name}
                            subtitle={latestEstimator.email}
                            roleLabel="Estimator"
                            size="xs"
                        />
                    )}
                </div>
            </div>
        </button>
    );
}
