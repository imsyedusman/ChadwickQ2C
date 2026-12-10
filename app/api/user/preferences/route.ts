import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import prisma from '@/lib/prisma';
import {
  DEFAULT_WORKSPACE_MODE,
  isValidWorkspaceMode,
  normalizeWorkspaceMode,
} from '@/lib/workspace-preference';

export async function GET() {
  const session = await getServerSession(authOptions);
  const userId = (session?.user as { id?: string } | undefined)?.id;
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const rows = await prisma.$queryRaw<Array<{ workspacePreference: string | null }>>`
      SELECT "workspacePreference" FROM "User" WHERE "id" = ${userId} LIMIT 1
    `;
    return NextResponse.json({
      workspacePreference: normalizeWorkspaceMode(rows[0]?.workspacePreference),
    });
  } catch (err) {
    // Graceful fallback if migration has not yet been applied in a local environment
    console.warn('[Preferences] Falling back to default workspacePreference:', err);
    return NextResponse.json({
      workspacePreference: DEFAULT_WORKSPACE_MODE,
      fallback: true,
    });
  }
}

export async function PATCH(request: Request) {
  const session = await getServerSession(authOptions);
  const userId = (session?.user as { id?: string } | undefined)?.id;
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const requested = (body as { workspacePreference?: unknown })?.workspacePreference;
  if (!isValidWorkspaceMode(requested)) {
    return NextResponse.json(
      { error: 'Invalid workspacePreference. Expected "classic" or "new".' },
      { status: 400 }
    );
  }

  try {
    await prisma.$executeRaw`
      UPDATE "User" SET "workspacePreference" = ${requested} WHERE "id" = ${userId}
    `;
    return NextResponse.json({
      workspacePreference: requested,
      persisted: true,
    });
  } catch (err) {
    console.warn('[Preferences] Failed to persist workspacePreference to DB:', err);
    return NextResponse.json({
      workspacePreference: requested,
      persisted: false,
    });
  }
}
