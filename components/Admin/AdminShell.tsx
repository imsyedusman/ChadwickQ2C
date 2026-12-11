'use client';

import { useState, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { PanelLeftClose, PanelLeftOpen, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { AdminNavigation } from './AdminNavigation';
import { getAdminLocation } from '@/lib/admin-navigation';
import { cn } from '@/lib/utils';

function MobileAdminNavigation({ pathname }: { pathname: string }) {
  const [open, setOpen] = useState(false);

  return (
    <div className="sticky top-16 z-30 flex h-12 items-center gap-2 border-b border-slate-200 bg-white px-3 lg:hidden">
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetTrigger asChild>
          <Button variant="ghost" size="icon" className="size-11 text-slate-700" aria-label="Open administration navigation">
            <PanelLeftOpen aria-hidden="true" />
          </Button>
        </SheetTrigger>
        <SheetContent side="left" className="z-[60] w-[min(18rem,calc(100%_-_2rem))] gap-0 bg-slate-50 font-sans data-[state=closed]:duration-150 data-[state=open]:duration-200 motion-reduce:animate-none motion-reduce:transition-none" showCloseButton={false}>
          <SheetHeader className="flex h-14 shrink-0 flex-row items-center justify-between border-b border-slate-200 px-4 py-1">
            <SheetTitle className="text-sm font-semibold text-slate-950">Administration</SheetTitle>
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
      <span className="truncate text-sm font-medium text-slate-700">{getAdminLocation(pathname).label}</span>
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
    <div className="min-h-[calc(100dvh-4rem)] bg-slate-50 font-sans text-slate-900 selection:bg-blue-100 selection:text-blue-950">
      <a
        href="#admin-content"
        onClick={event => {
          const content = document.getElementById('admin-content');
          if (content) {
            event.preventDefault();
            content.focus();
          }
        }}
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-4 focus:z-[70] focus:rounded-md focus:bg-white focus:px-3 focus:py-2 focus:text-sm focus:text-blue-900 focus:outline-2 focus:outline-blue-700"
      >
        Skip to administration content
      </a>
      <MobileAdminNavigation key={pathname} pathname={pathname} />
      <div className="lg:flex">
        <aside className={cn('sticky top-16 hidden h-[calc(100dvh-4rem)] shrink-0 flex-col self-start border-r border-slate-200 bg-slate-50 lg:flex', collapsed ? 'w-14' : 'w-52')}>
          <div className={cn('flex h-12 shrink-0 items-center px-2', collapsed ? 'justify-center' : 'justify-between pl-4')}>
            {!collapsed && <span className="text-sm font-semibold text-slate-950">Administration</span>}
            <Button variant="ghost" size="icon-sm" type="button" onClick={toggleSidebar} aria-controls="admin-navigation-desktop" aria-expanded={!collapsed} aria-label={toggleLabel} title={toggleLabel} className="text-slate-600">
              {collapsed ? <PanelLeftOpen aria-hidden="true" /> : <PanelLeftClose aria-hidden="true" />}
            </Button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
            <AdminNavigation id="admin-navigation-desktop" pathname={pathname} collapsed={collapsed} />
          </div>
        </aside>
        <main id="admin-content" tabIndex={-1} className="min-w-0 flex-1 scroll-mt-28 bg-white focus:outline-none lg:scroll-mt-16">
          <div className="mx-auto max-w-[1440px] px-4 py-5 sm:px-6 lg:px-8 lg:py-6">
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
