import { cookies } from 'next/headers';
import { AdminShell } from '@/components/Admin/AdminShell';

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const initiallyCollapsed = (await cookies()).get('q2c_admin_rail')?.value === 'collapsed';
  return <AdminShell initiallyCollapsed={initiallyCollapsed}>{children}</AdminShell>;
}
