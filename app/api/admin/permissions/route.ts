import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';
import { permissionCategories } from '@/lib/permission-matrix';

export async function GET() {
    try {
        const session = await getServerSession(authOptions);
        if (!session || !(await hasPermission('admin:permissions_view'))) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
        }

        const roles = await (prisma as any).role.findMany({
            include: {
                rolePermissions: {
                    include: {
                        permission: true,
                    },
                },
            }
        });

        return NextResponse.json({
            roles,
            categories: permissionCategories
        });
    } catch (error) {
        console.error('Failed to fetch permissions:', error);
        return NextResponse.json({ error: 'Failed' }, { status: 500 });
    }
}
