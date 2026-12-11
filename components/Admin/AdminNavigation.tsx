import Link from 'next/link';
import { adminGroups, adminOverview, getAdminLocation } from '@/lib/admin-navigation';
import { Portal as TooltipPortal } from '@radix-ui/react-tooltip';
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
          'flex min-h-11 items-center gap-3 rounded-lg border px-3 text-[13px] leading-5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 motion-reduce:transition-none lg:min-h-9',
          href === active ? 'border-blue-200 bg-blue-50 font-semibold text-blue-700' : 'border-transparent font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-950',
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
          <TooltipPortal><TooltipContent side="right" className="motion-reduce:animate-none">{label}</TooltipContent></TooltipPortal>
        </Tooltip>
      </li>
    );
  };

  return (
    <TooltipProvider delayDuration={200}>
      <nav aria-label="Administration" id={id} className="p-2">
        <ul>{renderLink(adminOverview)}</ul>
        {adminGroups.map(group => (
          <div key={group.label} className={cn('border-t border-slate-100', collapsed ? 'mt-2 pt-2' : 'mt-3 pt-3')}>
            <p className={cn('px-3 pb-1.5 text-[11px] font-medium leading-4 text-slate-500', collapsed && 'sr-only')}>{group.label}</p>
            <ul aria-label={group.label} className="space-y-0.5">{group.items.map(renderLink)}</ul>
          </div>
        ))}
      </nav>
    </TooltipProvider>
  );
}
