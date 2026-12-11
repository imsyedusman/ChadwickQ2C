import {
  Activity, BarChart3, Blocks, Calculator, ClipboardCheck, DatabaseBackup, FileText, Gauge,
  LayoutDashboard, ListChecks, Package, Plug, ShieldCheck, Sparkles, Trash2, Users,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

interface AdminDestination {
  href: string;
  label: string;
  icon: LucideIcon;
}

export const adminOverview = { href: '/admin', label: 'Overview', icon: LayoutDashboard };

export const adminGroups: { label: string; items: AdminDestination[] }[] = [
  {
    label: 'People and access',
    items: [
      { href: '/admin/users', label: 'Users', icon: Users },
      { href: '/admin/permissions', label: 'Permissions', icon: ShieldCheck },
    ],
  },
  {
    label: 'Catalogues',
    items: [
      { href: '/admin/catalog', label: 'External catalogues', icon: Package },
      { href: '/admin/basics', label: 'Basic items', icon: Blocks },
      { href: '/admin/busbars', label: 'Busbars', icon: Gauge },
      { href: '/admin/integrity', label: 'Catalogue integrity', icon: ClipboardCheck },
    ],
  },
  {
    label: 'Estimating',
    items: [
      { href: '/admin/costing', label: 'Costing defaults', icon: Calculator },
      { href: '/admin/templates', label: 'Tender templates', icon: FileText },
    ],
  },
  {
    label: 'Integrations',
    items: [
      { href: '/admin/pipedrive', label: 'Pipedrive', icon: Plug },
      { href: '/admin/ai', label: 'AI assistant', icon: Sparkles },
    ],
  },
  {
    label: 'System',
    items: [
      { href: '/admin/analytics', label: 'Analytics', icon: BarChart3 },
      { href: '/admin/audit', label: 'Audit log', icon: Activity },
      { href: '/admin/backup', label: 'Backup and restore', icon: DatabaseBackup },
      { href: '/admin/reset', label: 'Data reset', icon: Trash2 },
    ],
  },
];

const legacy = { href: '/admin/settings', label: 'Legacy catalogue settings', icon: ListChecks };
const modules = adminGroups.flatMap(group => group.items);

export function getAdminLocation(pathname: string): { href: string | null; label: string } {
  const path = pathname.replace(/\/+$/, '');
  if (path === adminOverview.href) return adminOverview;
  return [...modules, legacy].find(item => path === item.href || path.startsWith(item.href + '/'))
    ?? { href: null, label: 'Administration' };
}

export const adminShortcuts = [
  { href: '/admin/catalog', title: 'Review supplier catalogue data', description: 'Search products, compare an Excel price list or export a brand.' },
  { href: '/admin/users', title: 'Manage team access', description: 'Add users, update roles and manage account access.' },
  { href: '/admin/costing', title: 'Review costing defaults', description: 'Check margins, labour rates and overheads used for estimating.' },
  { href: '/admin/templates', title: 'Manage tender templates', description: 'Maintain the DOCX templates used for tender exports.' },
  { href: '/admin/pipedrive', title: 'Manage the Pipedrive connection', description: 'Review connection settings and test CRM access.' },
];
