export function getProjectClientDisplay(project: { contact?: { name: string } | null, clientName?: string | null }) {
    // Client (Person) Priority: contact.name -> clientName -> "No Contact"
    const name = project.contact?.name || project.clientName || 'No Contact';
    return name;
}

export function getProjectCompanyDisplay(project: { client?: { name: string } | null, companyName?: string | null }) {
    // Company (Organization) Priority: client.name -> companyName -> "No Company"
    const name = project.client?.name || project.companyName || 'No Company';
    return name;
}

export function getProjectContactDisplay(project: { contact?: { name: string } | null, clientName?: string | null }) {
    // Contact display Priority: contact.name -> clientName -> "No Contact"
    return project.contact?.name || project.clientName || 'No Contact';
}

/**
 * Normalizes a project name for grouping and routing.
 * Trims whitespace, converts to lowercase, and replaces multiple spaces with a single space.
 */
export function normalizeProjectName(name: string | null | undefined): string {
    if (!name) return 'unnamed project';
    return name
        .trim()
        .toLowerCase()
        .replace(/\s+/g, ' ');
}

/**
 * Returns consistent, dark-mode compatible semantic styling and labels for project statuses.
 */
export function getProjectStatusDisplay(status: string) {
    const statusMap: Record<string, { label: string; className: string; dotClassName: string }> = {
        'Budget': {
            label: 'Budget',
            className: 'bg-sky-50 text-sky-800 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800/70',
            dotClassName: 'bg-sky-500 dark:bg-sky-400',
        },
        'Tender': {
            label: 'Tender',
            className: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/70',
            dotClassName: 'bg-amber-500 dark:bg-amber-400',
        },
        'Live': {
            label: 'Live',
            className: 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/70',
            dotClassName: 'bg-emerald-500 dark:bg-emerald-400',
        },
    };
    return statusMap[status] || {
        label: status || 'Unknown',
        className: 'bg-muted text-muted-foreground border-border',
        dotClassName: 'bg-muted-foreground',
    };
}

/**
 * Returns consistent, dark-mode compatible semantic styling and labels for Pipedrive deal statuses.
 */
export function getDealStatusDisplay(status: string | null | undefined) {
    const normalized = status?.trim().toLowerCase() || '';
    const map: Record<string, { label: string; className: string; dotClassName: string }> = {
        open: {
            label: 'Open',
            className: 'bg-blue-50 text-blue-800 border-blue-200 dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-800/70',
            dotClassName: 'bg-blue-500 dark:bg-blue-400',
        },
        won: {
            label: 'Won',
            className: 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/70',
            dotClassName: 'bg-emerald-500 dark:bg-emerald-400',
        },
        lost: {
            label: 'Lost',
            className: 'bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/70',
            dotClassName: 'bg-rose-500 dark:bg-rose-400',
        },
        deleted: {
            label: 'Deleted',
            className: 'bg-muted text-muted-foreground border-border',
            dotClassName: 'bg-muted-foreground',
        },
    };
    if (!normalized) return null;
    return map[normalized] || {
        label: normalized.charAt(0).toUpperCase() + normalized.slice(1),
        className: 'bg-muted text-muted-foreground border-border',
        dotClassName: 'bg-muted-foreground',
    };
}

/**
 * Returns consistent, dark-mode compatible semantic styling and labels for quotation statuses.
 */
export function getQuoteStatusDisplay(status: string) {
    const normalized = (status || '').toUpperCase();
    const map: Record<string, { label: string; className: string; dotClassName: string }> = {
        DRAFT: {
            label: 'Draft',
            className: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/70',
            dotClassName: 'bg-amber-500 dark:bg-amber-400',
        },
        SENT: {
            label: 'Sent',
            className: 'bg-blue-50 text-blue-800 border-blue-200 dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-800/70',
            dotClassName: 'bg-blue-500 dark:bg-blue-400',
        },
        WON: {
            label: 'Won',
            className: 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/70',
            dotClassName: 'bg-emerald-500 dark:bg-emerald-400',
        },
        LOST: {
            label: 'Lost',
            className: 'bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/70',
            dotClassName: 'bg-rose-500 dark:bg-rose-400',
        },
    };
    return map[normalized] || {
        label: status || 'Draft',
        className: 'bg-muted text-muted-foreground border-border',
        dotClassName: 'bg-muted-foreground',
    };
}

/**
 * Priority-based rollup for Pipedrive deal status across a group of projects.
 * Priority order: Won > Open > Lost. Deleted/null/empty deals are ignored.
 */
export function getGroupRollupPipedriveDealStatus(projects: { pipedriveDealStatus?: string | null }[]): string | null {
    if (!projects || projects.length === 0) return null;

    const statuses = projects
        .map(p => p.pipedriveDealStatus?.trim().toLowerCase())
        .filter((s): s is string => !!s);

    if (statuses.includes('won')) return 'won';
    if (statuses.includes('open')) return 'open';
    if (statuses.includes('lost')) return 'lost';

    return null;
}

/**
 * Returns breakdown counts for valid Pipedrive deal statuses ('open', 'won', 'lost') across a group.
 * Ignores 'deleted', null, and empty statuses.
 */
export function getGroupDealStatusCounts(projects: { pipedriveDealStatus?: string | null }[]): {
    open: number;
    won: number;
    lost: number;
    distinctCount: number;
} {
    const counts = { open: 0, won: 0, lost: 0 };
    if (!projects || projects.length === 0) {
        return { ...counts, distinctCount: 0 };
    }

    projects.forEach(p => {
        const s = p.pipedriveDealStatus?.trim().toLowerCase();
        if (s === 'open') counts.open++;
        else if (s === 'won') counts.won++;
        else if (s === 'lost') counts.lost++;
    });

    let distinctCount = 0;
    if (counts.open > 0) distinctCount++;
    if (counts.won > 0) distinctCount++;
    if (counts.lost > 0) distinctCount++;

    return { ...counts, distinctCount };
}


