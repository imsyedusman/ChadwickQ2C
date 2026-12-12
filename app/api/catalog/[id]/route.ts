import { Prisma } from '@prisma/client';
import { CatalogueInUse, deleteCatalogueProducts } from '@/lib/catalogue-deletion';
import { NextResponse } from 'next/server';
import prisma, { basePrisma } from '@/lib/prisma';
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
        const body = await request.json().catch(() => null);
        if (!body || typeof body !== 'object' || Array.isArray(body) || (body.id !== undefined && body.id !== id) ||
            Object.keys(body).some(key => !Object.prototype.hasOwnProperty.call(Prisma.CatalogItemScalarFieldEnum, key))) {
            return NextResponse.json({ error: 'Invalid catalogue fields' }, { status: 400 });
        }
        const { id: _id, createdAt: _createdAt, updatedAt: _updatedAt, ...data } = body;

        const updatedItem = await prisma.catalogItem.update({
            where: { id },
            data,
        });

        await logAction(session.user.id, 'CATALOGUE_ITEM_UPDATE', 'CATALOGUE', id, { partNumber: updatedItem.partNumber, fields: Object.keys(data) });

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

        const removed = await deleteCatalogueProducts(basePrisma, { id });
        if (!removed.count) return NextResponse.json({ error: 'Product not found' }, { status: 404 });

        await logAction(session.user.id, 'CATALOGUE_ITEM_DELETE', 'CATALOGUE', id, { partNumber: removed.partNumber });

        return NextResponse.json({ success: true });
    } catch (error) {
        if (error instanceof CatalogueInUse) return NextResponse.json({ error: error.message }, { status: 409 });
        console.error('Failed to delete catalog item', error);
        return NextResponse.json({ error: 'Failed to delete catalog item' }, { status: 500 });
    }
}
