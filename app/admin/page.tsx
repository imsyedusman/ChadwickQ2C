import Link from 'next/link';
import { Activity, ArrowRight, DatabaseBackup, ScanSearch } from 'lucide-react';
import { AdminPageHeader, AdminTable } from '@/components/Admin/AdminPrimitives';
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { adminShortcuts } from '@/lib/admin-navigation';

const maintenance = [
  { href: '/admin/integrity', title: 'Catalogue integrity', description: 'Identify catalogue data issues.', icon: ScanSearch },
  { href: '/admin/audit', title: 'Audit log', description: 'Trace user and system activity.', icon: Activity },
  { href: '/admin/backup', title: 'Backup and restore', description: 'Export or restore quote and catalogue data.', icon: DatabaseBackup },
];

export default function AdminDashboard() {
  return (
    <>
      <AdminPageHeader title="Admin Control Centre" description="Manage team access, catalogue data and Q2C system settings." />
      <div className="grid gap-7 xl:grid-cols-[minmax(0,1fr)_minmax(232px,280px)] xl:gap-8">
        <section aria-labelledby="admin-tasks-title" className="min-w-0">
          <h2 id="admin-tasks-title" className="mb-3 text-base font-semibold text-slate-950">Common tasks</h2>
          <AdminTable aria-labelledby="admin-tasks-title">
            <TableHeader className="sr-only">
              <TableRow>
                <TableHead scope="col">Task</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {adminShortcuts.map(task => (
                <TableRow key={task.href} className="border-slate-200 hover:bg-slate-50">
                  <TableCell className="p-0 whitespace-normal">
                    <Link href={task.href} className="group flex min-h-14 items-center justify-between gap-3 px-3 py-2.5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-700 sm:px-4">
                      <span className="min-w-0">
                        <span className="block text-sm font-semibold leading-5 text-slate-900 group-hover:text-blue-800">{task.title}</span>
                        <span className="mt-0.5 block text-sm leading-5 text-slate-600">{task.description}</span>
                      </span>
                      <ArrowRight aria-hidden="true" className="size-4 shrink-0 text-slate-600 group-hover:text-blue-800" />
                    </Link>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </AdminTable>
        </section>
        <section aria-labelledby="maintenance-title" className="min-w-0 xl:border-l xl:border-slate-200 xl:pl-6">
          <h2 id="maintenance-title" className="mb-3 text-base font-semibold text-slate-950">Maintenance</h2>
          <ul className="divide-y divide-slate-200">
            {maintenance.map(({ href, title, description, icon: Icon }) => (
              <li key={href}>
                <Link href={href} className="group flex min-h-14 items-start gap-2.5 rounded-md px-2 py-2.5 hover:bg-slate-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-700">
                  <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-slate-600 group-hover:text-blue-800" />
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold text-slate-900 group-hover:text-blue-800">{title}</span>
                    <span className="mt-0.5 block text-sm leading-5 text-slate-600">{description}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </>
  );
}
