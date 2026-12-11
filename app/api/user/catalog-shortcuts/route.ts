import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import prisma from '@/lib/prisma';
import {
  normalizeShortcutsPayload,
  recordRecentShortcut,
  toggleFavouriteShortcut,
  type SavedCatalogShortcut,
} from '@/lib/estimator-productivity';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store, max-age=0' };

interface PrefRow {
  favourites: unknown;
  recents: unknown;
}

export async function GET() {
  const session = await getServerSession(authOptions);
  const userId = (session?.user as { id?: string } | undefined)?.id;
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: NO_STORE_HEADERS });
  }

  try {
    const rows = await prisma.$queryRaw<PrefRow[]>`
      SELECT "favourites", "recents"
      FROM "UserCatalogPreference"
      WHERE "userId" = ${userId}
      LIMIT 1
    `;
    const record = rows[0] || null;
    const normalized = normalizeShortcutsPayload(
      record ? { favourites: record.favourites, recents: record.recents } : null
    );
    return NextResponse.json(normalized, { headers: NO_STORE_HEADERS });
  } catch (err) {
    console.error('[CatalogShortcuts] Failed to load shortcuts:', err);
    return NextResponse.json(
      { favourites: [], recents: [], error: 'Failed to load account shortcuts' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function PATCH(request: Request) {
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

  const payload = body as {
    action?: 'toggle_favourite' | 'record_recent' | 'record_recents';
    product?: SavedCatalogShortcut;
    products?: SavedCatalogShortcut[];
  };

  if (!payload?.action) {
    return NextResponse.json({ error: 'Missing action' }, { status: 400, headers: NO_STORE_HEADERS });
  }

  try {
    const rows = await prisma.$queryRaw<PrefRow[]>`
      SELECT "favourites", "recents"
      FROM "UserCatalogPreference"
      WHERE "userId" = ${userId}
      LIMIT 1
    `;
    const existing = rows[0] || null;
    const current = normalizeShortcutsPayload(
      existing ? { favourites: existing.favourites, recents: existing.recents } : null
    );

    let nextFavourites = current.favourites;
    let nextRecents = current.recents;

    if (payload.action === 'toggle_favourite' && payload.product) {
      nextFavourites = toggleFavouriteShortcut(current.favourites, payload.product);
    } else if (payload.action === 'record_recent' && payload.product) {
      nextRecents = recordRecentShortcut(current.recents, payload.product);
    } else if (payload.action === 'record_recents' && Array.isArray(payload.products)) {
      for (const p of payload.products) {
        nextRecents = recordRecentShortcut(nextRecents, p);
      }
    } else {
      return NextResponse.json({ error: 'Invalid action or product payload' }, { status: 400, headers: NO_STORE_HEADERS });
    }

    const favJson = JSON.stringify(nextFavourites);
    const recJson = JSON.stringify(nextRecents);

    await prisma.$executeRaw`
      INSERT INTO "UserCatalogPreference" ("userId", "favourites", "recents", "updatedAt")
      VALUES (${userId}, ${favJson}::jsonb, ${recJson}::jsonb, NOW())
      ON CONFLICT ("userId")
      DO UPDATE SET
        "favourites" = EXCLUDED."favourites",
        "recents" = EXCLUDED."recents",
        "updatedAt" = NOW()
    `;

    return NextResponse.json(
      { favourites: nextFavourites, recents: nextRecents },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error('[CatalogShortcuts] Failed to update shortcuts:', err);
    return NextResponse.json(
      { error: 'Failed to save account shortcuts' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
