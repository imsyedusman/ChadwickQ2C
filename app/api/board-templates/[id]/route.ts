import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import prisma from '@/lib/prisma';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store, max-age=0' };

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getServerSession(authOptions);
  const user = session?.user as { id?: string; role?: string } | undefined;
  if (!user?.id) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: NO_STORE_HEADERS });
  }

  const { id } = await params;

  try {
    const rows = await prisma.$queryRaw<Array<{ id: string; createdBy: string | null }>>`
      SELECT "id", "createdBy" FROM "BoardTemplate" WHERE "id" = ${id} LIMIT 1
    `;
    const existing = rows[0];
    if (!existing) {
      return NextResponse.json({ error: 'Template not found' }, { status: 404, headers: NO_STORE_HEADERS });
    }

    const isAdmin = String(user.role || '').toUpperCase() === 'ADMIN';
    if (existing.createdBy && existing.createdBy !== user.id && !isAdmin) {
      return NextResponse.json(
        { error: 'Only the template creator or an administrator can delete this template' },
        { status: 403, headers: NO_STORE_HEADERS }
      );
    }

    await prisma.$executeRaw`DELETE FROM "BoardTemplate" WHERE "id" = ${id}`;
    return NextResponse.json({ success: true }, { headers: NO_STORE_HEADERS });
  } catch (err) {
    console.error('[BoardTemplates] Failed to delete template:', err);
    return NextResponse.json({ error: 'Failed to delete board template' }, { status: 500, headers: NO_STORE_HEADERS });
  }
}
