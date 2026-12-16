'use client';

import { useState, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { PanelLeftClose, PanelLeftOpen, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { AdminNavigation } from './AdminNavigation';
import { getAdminLocation } from '@/lib/admin-navigation';
import { cn } from '@/lib/utils';
import { adminContainer } from '@/lib/admin-layout';

function MobileAdminNavigation({ pathname }: { pathname: string }) {
  const [open, setOpen] = useState(false);

  return (
    <div className="sticky top-16 z-30 border-b border-border bg-card lg:hidden">
      <div className={cn(adminContainer, 'flex h-12 items-center gap-2')}>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetTrigger asChild>
          <Button variant="ghost" size="icon" className="-ml-3 size-11 text-muted-foreground hover:text-foreground" aria-label="Open administration navigation">
            <PanelLeftOpen aria-hidden="true" />
          </Button>
        </SheetTrigger>
        <SheetContent side="left" className="z-[60] w-[min(18rem,calc(100%_-_2rem))] gap-0 bg-background font-sans data-[state=closed]:duration-150 data-[state=open]:duration-200 motion-reduce:animate-none motion-reduce:transition-none" showCloseButton={false}>
          <SheetHeader className="flex h-14 shrink-0 flex-row items-center justify-between border-b border-border px-4 py-1">
            <SheetTitle className="text-sm font-semibold text-foreground">Administration</SheetTitle>
            <SheetDescription className="sr-only">Choose an administration page.</SheetDescription>
            <SheetClose asChild>
              <Button variant="ghost" size="icon" aria-label="Close administration navigation" className="size-11">
                <X aria-hidden="true" />
              </Button>
            </SheetClose>
          </SheetHeader>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
            <AdminNavigation id="admin-navigation-mobile" pathname={pathname} onNavigate={() => setOpen(false)} />
          </div>
        </SheetContent>
      </Sheet>
      <span className="truncate text-sm font-medium text-muted-foreground">{getAdminLocation(pathname).label}</span>
      </div>
    </div>
  );
}

export function AdminShell({ children, initiallyCollapsed }: { children: ReactNode; initiallyCollapsed: boolean }) {
  const pathname = usePathname() ?? '/admin';
  const [collapsed, setCollapsed] = useState(initiallyCollapsed);
  const toggleLabel = collapsed ? 'Expand administration sidebar' : 'Collapse administration sidebar';

  function toggleSidebar() {
    const next = !collapsed;
    setCollapsed(next);
    document.cookie = 'q2c_admin_rail=' + (next ? 'collapsed' : 'expanded') + '; Path=/admin; Max-Age=31536000; SameSite=Lax';
  }

  return (
    <div className="min-h-[calc(100dvh-4rem)] bg-background font-sans text-foreground">
      <a
        href="#admin-content"
        onClick={event => {
          const content = document.getElementById('admin-content');
          if (content) {
            event.preventDefault();
            content.focus();
          }
        }}
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-4 focus:z-[70] focus:rounded-md focus:bg-card focus:px-3 focus:py-2 focus:text-sm focus:text-primary-emphasis focus:outline-2 focus:outline-ring"
      >
        Skip to administration content
      </a>
      <MobileAdminNavigation key={pathname} pathname={pathname} />
      <div
        className={cn(
          adminContainer, 'py-5 lg:grid lg:items-start lg:gap-5',
          collapsed ? 'lg:grid-cols-[3.5rem_minmax(0,1fr)]' : 'lg:grid-cols-[clamp(14rem,22%,18rem)_minmax(0,1fr)]',
        )}
      >
        <aside className="sticky top-20 hidden max-h-[calc(100dvh-6rem)] flex-col overflow-hidden rounded-xl border border-border bg-card lg:flex">
          <div className={cn('flex h-12 shrink-0 items-center border-b border-border px-2', collapsed ? 'justify-center' : 'justify-between pl-4')}>
            {!collapsed && <span className="text-sm font-semibold text-foreground">Administration</span>}
            <Button variant="ghost" size="icon-sm" type="button" onClick={toggleSidebar} aria-controls="admin-navigation-desktop" aria-expanded={!collapsed} aria-label={toggleLabel} title={toggleLabel} className="text-muted-foreground hover:text-foreground">
              {collapsed ? <PanelLeftOpen aria-hidden="true" /> : <PanelLeftClose aria-hidden="true" />}
            </Button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
            <AdminNavigation id="admin-navigation-desktop" pathname={pathname} collapsed={collapsed} />
          </div>
        </aside>
        <main id="admin-content" tabIndex={-1} className="min-w-0 scroll-mt-32 focus:outline-none lg:scroll-mt-20">
          {children}
        </main>
      </div>
    </div>
  );
}
