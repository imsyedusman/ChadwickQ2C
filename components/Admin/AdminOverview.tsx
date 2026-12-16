import Link from 'next/link';
import type { ReactNode } from 'react';
import { AdminEmptyState, AdminPageHeader, AdminTable } from '@/components/Admin/AdminPrimitives';
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import type { AdminOverviewData } from '@/lib/admin-overview';

const number = new Intl.NumberFormat('en-AU');
const money = new Intl.NumberFormat('en-AU', { style: 'currency', currency: 'AUD' });
const percent = new Intl.NumberFormat('en-AU', { style: 'percent', maximumFractionDigits: 1 });
const date = new Intl.DateTimeFormat('en-AU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Australia/Sydney' });
const dateTime = new Intl.DateTimeFormat('en-AU', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Australia/Sydney' });

const plural = (count: number, word: string) => number.format(count) + ' ' + word + (count === 1 ? '' : 's');
const sentence = (value: string) => value.charAt(0).toUpperCase() + value.slice(1).toLowerCase().replace(/_/g, ' ');

const linkClass = 'rounded-sm font-semibold text-blue-800 dark:text-blue-300 underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700';
const headClass = 'h-9 px-4 text-xs font-semibold text-muted-foreground';

function Unavailable() {
  return <AdminEmptyState title="Unavailable" description="This information couldn’t be read. Reload the page to try again." />;
}

function Section({ id, title, link, children }: { id: string; title: string; link?: { href: string; label: string }; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="min-w-0">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 id={id} className="text-base font-semibold text-foreground">{title}</h2>
        {link && <Link href={link.href} className={linkClass + ' text-sm'}>{link.label}</Link>}
      </div>
      {children}
    </section>
  );
}

export function AdminOverview({ data }: { data: AdminOverviewData }) {
  const { team, catalogue, costing, templates, pipedrive, imports, activity } = data;

  const setup: { href: string; area: string; state: string | null; detail?: string }[] = [
    {
      href: '/admin/users', area: 'Users',
      state: team && plural(team.active, 'active user'),
      detail: team ? plural(team.admins, 'administrator') + ', ' + number.format(team.disabled) + ' disabled' : undefined,
    },
    {
      href: '/admin/catalog', area: 'Catalogue',
      state: catalogue && plural(catalogue.products, 'product'),
      detail: catalogue ? 'Across ' + plural(catalogue.brands, 'brand') : undefined,
    },
    {
      href: '/admin/costing', area: 'Costing defaults',
      state: costing === undefined ? null : costing === null ? 'Not saved yet'
        : money.format(costing.labourRate) + ' per labour hour, ' + percent.format(costing.targetMarginPct) + ' target margin',
      detail: costing ? percent.format(costing.overheadPct) + ' overheads. Settings updated ' + date.format(costing.updatedAt) : undefined,
    },
    {
      href: '/admin/templates', area: 'Tender templates',
      state: templates && plural(templates.total, 'template'),
      detail: templates ? (templates.defaultName ? 'Default: ' + templates.defaultName : 'No default selected') : undefined,
    },
    {
      href: '/admin/pipedrive', area: 'Pipedrive',
      state: pipedrive && (pipedrive.configured ? 'API token saved' : 'No API token'),
    },
  ];

  return (
    <>
      <AdminPageHeader title="Admin Control Centre" description="Current setup and recent changes across Q2C." />
      <div className="space-y-8">
        <Section id="admin-setup-title" title="Current setup">
          <AdminTable aria-labelledby="admin-setup-title">
            <TableHeader className="sr-only">
              <TableRow><TableHead scope="col">Area</TableHead><TableHead scope="col">Current state</TableHead></TableRow>
            </TableHeader>
            <TableBody>
              {setup.map(row => (
                <TableRow key={row.href} className="border-border hover:bg-transparent">
                  <TableCell className="w-2/5 px-4 py-3 align-top whitespace-normal sm:w-1/4">
                    <Link href={row.href} className={linkClass}>{row.area}</Link>
                  </TableCell>
                  <TableCell className="px-4 py-3 whitespace-normal tabular-nums">
                    <span className="block text-foreground">{row.state ?? 'Unavailable'}</span>
                    {row.detail && <span className="mt-0.5 block text-muted-foreground">{row.detail}</span>}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </AdminTable>
        </Section>

        <Section id="admin-imports-title" title="Recent catalogue imports" link={{ href: '/admin/catalog', label: 'Open catalogues' }}>
          {!imports || imports.length === 0 ? (
            <div className="rounded-xl border border-border bg-card">
              {imports ? <AdminEmptyState title="No imports recorded" description="Excel price list imports will be listed here." /> : <Unavailable />}
            </div>
          ) : (
            <AdminTable aria-labelledby="admin-imports-title">
              <TableHeader>
                <TableRow className="border-border">
                  <TableHead scope="col" className={headClass}>File</TableHead>
                  <TableHead scope="col" className={headClass}>Brand</TableHead>
                  <TableHead scope="col" className={headClass + ' text-right'}>Added</TableHead>
                  <TableHead scope="col" className={headClass + ' text-right'}>Updated</TableHead>
                  <TableHead scope="col" className={headClass}>Imported</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {imports.map(entry => (
                  <TableRow key={entry.id} className="border-border">
                    <TableCell className="max-w-56 px-4 py-2.5">
                      <span className="block truncate font-medium text-foreground" title={entry.filename}>{entry.filename}</span>
                      {entry.status !== 'SUCCESS' && <span className="block text-red-700 dark:text-red-300">{sentence(entry.status)}</span>}
                    </TableCell>
                    <TableCell className="px-4 py-2.5 text-foreground/85">{entry.brand ?? 'Not recorded'}</TableCell>
                    <TableCell className="px-4 py-2.5 text-right tabular-nums">{number.format(entry.itemsCreated)}</TableCell>
                    <TableCell className="px-4 py-2.5 text-right tabular-nums">{number.format(entry.itemsUpdated)}</TableCell>
                    <TableCell className="px-4 py-2.5 text-muted-foreground">
                      <span className="block tabular-nums">{date.format(entry.timestamp)}</span>
                      {entry.user && <span className="block">{entry.user.name || entry.user.email}</span>}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </AdminTable>
          )}
        </Section>

        <Section id="admin-activity-title" title="Recent activity" link={{ href: '/admin/audit', label: 'Open audit log' }}>
          {!activity || activity.length === 0 ? (
            <div className="rounded-xl border border-border bg-card">
              {activity ? <AdminEmptyState title="No activity recorded" description="User and system changes will be listed here." /> : <Unavailable />}
            </div>
          ) : (
            <AdminTable aria-labelledby="admin-activity-title">
              <TableHeader>
                <TableRow className="border-border">
                  <TableHead scope="col" className={headClass}>Action</TableHead>
                  <TableHead scope="col" className={headClass}>User</TableHead>
                  <TableHead scope="col" className={headClass}>When</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {activity.map(log => (
                  <TableRow key={log.id} className="border-border">
                    <TableCell className="px-4 py-2.5 font-medium whitespace-normal text-foreground">{sentence(log.action)}</TableCell>
                    <TableCell className="px-4 py-2.5 text-foreground/85">{log.actor}</TableCell>
                    <TableCell className="px-4 py-2.5 text-muted-foreground tabular-nums">{dateTime.format(log.timestamp)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </AdminTable>
          )}
        </Section>
      </div>
    </>
  );
}
