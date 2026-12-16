import type { ComponentProps, ReactNode } from 'react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Table } from '@/components/ui/table';
import { CircleAlert } from 'lucide-react';

export function AdminPageHeader({ title, description, actions }: { title: string; description?: string; actions?: ReactNode }) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-2xl leading-8 font-semibold tracking-tight text-foreground sm:text-[28px] sm:leading-9">{title}</h1>
        {description && <p className="mt-1 max-w-[65ch] text-sm leading-6 text-muted-foreground">{description}</p>}
      </div>
      {actions && <AdminToolbar>{actions}</AdminToolbar>}
    </header>
  );
}

export function AdminTable(props: ComponentProps<typeof Table>) {
  return (
    <div className="overflow-hidden rounded-xl border border-border bg-card">
      <Table {...props} />
    </div>
  );
}

export function AdminToolbar({ children }: { children: ReactNode }) {
  return <div className="flex min-w-0 flex-wrap items-center gap-2">{children}</div>;
}

export function AdminEmptyState({ title, description, action }: { title: string; description?: string; action?: ReactNode }) {
  return (
    <div className="px-4 py-8 text-center">
      <p className="text-sm font-semibold text-foreground">{title}</p>
      {description && <p className="mx-auto mt-1 max-w-md text-sm leading-5 text-muted-foreground">{description}</p>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}

export function AdminLoadingState({ label = 'Loading administration' }: { label?: string } = {}) {
  return (
    <div role="status" aria-busy="true" className="space-y-3 py-3">
      <span className="sr-only">{label}</span>
      <div aria-hidden="true" className="h-6 w-2/5 max-w-56 rounded bg-muted motion-safe:animate-pulse" />
      <div aria-hidden="true" className="h-4 w-3/5 max-w-80 rounded bg-muted motion-safe:animate-pulse" />
      <div aria-hidden="true" className="h-16 rounded-lg bg-muted/70 motion-safe:animate-pulse" />
    </div>
  );
}

export function AdminErrorState({ title, description, action }: { title: string; description: string; action?: ReactNode }) {
  return (
    <Alert variant="destructive" className="max-w-xl">
      <CircleAlert aria-hidden="true" />
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription>
        <p>{description}</p>
        {action}
      </AlertDescription>
    </Alert>
  );
}
