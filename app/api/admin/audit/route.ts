import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';
import { toAuditView } from '@/lib/audit-view';

export async function GET() {
    try {
        const session = await getServerSession(authOptions);
        if (!session || !(await hasPermission('admin:audit_view'))) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
        }

        const logs = await (prisma as any).auditLog.findMany({
            take: 100,
            orderBy: { timestamp: 'desc' },
        });

        const users = await (prisma as any).user.findMany({
            where: { id: { in: [...new Set(logs.map((log: any) => log.userId).filter(Boolean))] } },
            select: { id: true, name: true, email: true, role: { select: { name: true } } },
        });

        return NextResponse.json(logs.map((log: any) => toAuditView(log, users)));
    } catch (error) {
        console.error('Failed to fetch audit logs:', error);
        return NextResponse.json({ error: 'Failed' }, { status: 500 });
    }
}
