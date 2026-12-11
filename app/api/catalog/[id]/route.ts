import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/auth";
import { logAction } from "@/lib/audit";

export async function PUT(
    request: Request,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        const session = await getServerSession(authOptions);
        if (session?.user?.role !== 'ADMIN') {
            return NextResponse.json({ error: 'Unauthorized. Admin access required.' }, { status: 403 });
        }

        const { id } = await params;
        const body = await request.json();

        const updatedItem = await prisma.catalogItem.update({
            where: { id },
            data: body,
        });

        await logAction(session.user.id, 'CATALOGUE_ITEM_UPDATE', 'CATALOGUE', id, { partNumber: updatedItem.partNumber, fields: Object.keys(body) });

        return NextResponse.json(updatedItem);
    } catch (error) {
        console.error('Failed to update catalog item', error);
        return NextResponse.json({ error: 'Failed to update catalog item' }, { status: 500 });
    }
}

export async function DELETE(
    request: Request,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        const session = await getServerSession(authOptions);
        if (session?.user?.role !== 'ADMIN') {
            return NextResponse.json({ error: 'Unauthorized. Admin access required.' }, { status: 403 });
        }

        const { id } = await params;

        const removed = await prisma.catalogItem.delete({
            where: { id }
        });

        await logAction(session.user.id, 'CATALOGUE_ITEM_DELETE', 'CATALOGUE', id, { partNumber: removed.partNumber });

        return NextResponse.json({ success: true });
    } catch (error) {
        console.error('Failed to delete catalog item', error);
        return NextResponse.json({ error: 'Failed to delete catalog item' }, { status: 500 });
    }
}
