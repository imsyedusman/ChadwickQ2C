import { redirect } from 'next/navigation';
import { getServerSession } from 'next-auth';
import { AdminOverview } from '@/components/Admin/AdminOverview';
import { authOptions } from '@/lib/auth';
import { loadAdminOverview } from '@/lib/admin-overview';

export const dynamic = 'force-dynamic';

export default async function AdminDashboard() {
  // The proxy already gates /admin; this keeps the data reads safe if its matcher changes.
  const session = await getServerSession(authOptions);
  if ((session?.user as { role?: string } | undefined)?.role !== 'ADMIN') redirect('/');

  return <AdminOverview data={await loadAdminOverview()} />;
}
