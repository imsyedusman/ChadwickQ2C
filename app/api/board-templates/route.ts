import { NextResponse } from 'next/server';
import crypto from 'crypto';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import prisma from '@/lib/prisma';
import { buildBoardTemplateSnapshot } from '@/lib/estimator-productivity';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store, max-age=0' };

interface TemplateSummaryRow {
  id: string;
  name: string;
  description: string | null;
  boardType: string | null;
  enclosureType: string | null;
  itemCount: number;
  createdBy: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export async function GET() {
  const session = await getServerSession(authOptions);
  const userId = (session?.user as { id?: string } | undefined)?.id;
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: NO_STORE_HEADERS });
  }

  try {
    const templates = await prisma.$queryRaw<TemplateSummaryRow[]>`
      SELECT "id", "name", "description", "boardType", "enclosureType", "itemCount", "createdBy", "createdAt", "updatedAt"
      FROM "BoardTemplate"
      ORDER BY "createdAt" DESC
    `;
    return NextResponse.json({ templates }, { headers: NO_STORE_HEADERS });
  } catch (err) {
    console.error('[BoardTemplates] Failed to list templates:', err);
    return NextResponse.json({ error: 'Failed to list board templates' }, { status: 500, headers: NO_STORE_HEADERS });
  }
}

export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  const userId = (session?.user as { id?: string } | undefined)?.id;
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: NO_STORE_HEADERS });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400, headers: NO_STORE_HEADERS });
  }

  const { boardId, name, description } = body as {
    boardId?: string;
    name?: string;
    description?: string;
  };

  const trimmedName = String(name || '').trim();
  if (!boardId || !trimmedName) {
    return NextResponse.json(
      { error: 'boardId and template name are required' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const sourceBoard = await prisma.board.findUnique({
      where: { id: boardId },
      include: { items: { orderBy: { order: 'asc' } } },
    });

    if (!sourceBoard) {
      return NextResponse.json({ error: 'Source board not found' }, { status: 404, headers: NO_STORE_HEADERS });
    }

    const snapshot = buildBoardTemplateSnapshot(sourceBoard as any);
    const id = crypto.randomUUID();
    const safeName = trimmedName.slice(0, 120);
    const safeDesc = description ? String(description).trim().slice(0, 400) : null;
    const itemsJsonStr = JSON.stringify(snapshot.items);

    const inserted = await prisma.$queryRaw<TemplateSummaryRow[]>`
      INSERT INTO "BoardTemplate" (
        "id", "name", "description", "boardType", "enclosureType",
        "config", "mccbVariant", "itemsJson", "itemCount", "createdBy",
        "createdAt", "updatedAt"
      )
      VALUES (
        ${id}, ${safeName}, ${safeDesc}, ${snapshot.boardType}, ${snapshot.enclosureType},
        ${snapshot.config}, ${snapshot.mccbVariant}, ${itemsJsonStr}::jsonb, ${snapshot.itemCount}, ${userId},
        NOW(), NOW()
      )
      RETURNING "id", "name", "description", "boardType", "enclosureType", "itemCount", "createdBy", "createdAt", "updatedAt"
    `;

    return NextResponse.json({ template: inserted[0] }, { status: 201, headers: NO_STORE_HEADERS });
  } catch (err) {
    console.error('[BoardTemplates] Failed to save board template:', err);
    return NextResponse.json({ error: 'Failed to save board template' }, { status: 500, headers: NO_STORE_HEADERS });
  }
}
