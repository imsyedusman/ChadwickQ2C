import Link from 'next/link';
import { adminGroups, adminOverview, getAdminLocation } from '@/lib/admin-navigation';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import type { LucideIcon } from 'lucide-react';

interface AdminNavigationProps {
  pathname: string;
  collapsed?: boolean;
  id: string;
  onNavigate?: () => void;
}

export function AdminNavigation({ pathname, collapsed = false, id, onNavigate }: AdminNavigationProps) {
  const active = getAdminLocation(pathname).href;
  const renderLink = ({ href, label, icon: Icon }: { href: string; label: string; icon: LucideIcon }) => {
    const link = (
      <Link
        href={href}
        aria-current={href === active ? 'page' : undefined}
        aria-label={collapsed ? label : undefined}
        onNavigate={onNavigate}
        className={cn(
          'flex min-h-11 items-center gap-3 rounded-lg border px-3 text-[13px] leading-5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring motion-reduce:transition-none lg:min-h-9',
          href === active
            ? 'border-[var(--status-info-border)] bg-[var(--status-info-bg)] font-semibold text-[var(--status-info-fg)]'
            : 'border-transparent font-medium text-muted-foreground hover:bg-muted hover:text-foreground',
          collapsed && 'justify-center px-0',
        )}
      >
        <Icon className="size-4 shrink-0" aria-hidden="true" />
        {!collapsed && <span>{label}</span>}
      </Link>
    );
    if (!collapsed) return <li key={href}>{link}</li>;
    return (
      <li key={href}>
        <Tooltip>
          <TooltipTrigger asChild>{link}</TooltipTrigger>
          <TooltipContent side="right" className="motion-reduce:animate-none">{label}</TooltipContent>
        </Tooltip>
      </li>
    );
  };

  return (
    <TooltipProvider delayDuration={200}>
      <nav aria-label="Administration" id={id} className="p-2">
        <ul>{renderLink(adminOverview)}</ul>
        {adminGroups.map(group => (
          <div key={group.label} className={cn('border-t border-border', collapsed ? 'mt-2 pt-2' : 'mt-3 pt-3')}>
            <p className={cn('px-3 pb-1.5 text-[11px] font-medium leading-4 text-muted-foreground', collapsed && 'sr-only')}>{group.label}</p>
            <ul aria-label={group.label} className="space-y-0.5">{group.items.map(renderLink)}</ul>
          </div>
        ))}
      </nav>
    </TooltipProvider>
  );
}
