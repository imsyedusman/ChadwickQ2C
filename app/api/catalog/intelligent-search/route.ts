import { basePrisma } from '@/lib/prisma';
import { withCatalogueLifecycle } from '@/lib/catalogue-lifecycle';
import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { requireQuoteEditAccess } from '@/lib/api-auth';
import {
  runIntelligentCatalogSearch,
  type CatalogSearchIntent,
} from '@/lib/catalog-retrieval';

export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  const userId = (session?.user as { id?: string } | undefined)?.id;
  if (!session?.user || !userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const query = typeof body.query === 'string' ? body.query.trim().slice(0, 500) : '';
  if (!query) {
    return NextResponse.json({ error: 'Search query is required' }, { status: 400 });
  }

  const quoteId = typeof body.quoteId === 'string' && body.quoteId.trim() ? body.quoteId.trim() : null;
  const boardId = typeof body.boardId === 'string' && body.boardId.trim() ? body.boardId.trim() : null;

  if (quoteId) {
    const accessError = await requireQuoteEditAccess(quoteId);
    if (accessError) return accessError;
  }

  const useAi = body.useAi !== false;
  const limit = Math.min(50, Math.max(1, Number(body.limit) || 30));
  const previousIntent =
    body.previousIntent && typeof body.previousIntent === 'object'
      ? (body.previousIntent as CatalogSearchIntent)
      : null;

  try {
    const response = await runIntelligentCatalogSearch({
      query,
      useAi,
      previousIntent,
      userId,
      quoteId,
      boardId,
      limit,
      signal: request.signal,
    });
    return NextResponse.json({ ...response, results: await withCatalogueLifecycle(basePrisma, response.results) });
  } catch (err: any) {
    if (err?.name === 'AbortError' || request.signal.aborted) {
      return NextResponse.json({ error: 'Search cancelled' }, { status: 499 });
    }
    console.error('Intelligent catalog search error:', err);
    return NextResponse.json({ error: 'Catalogue search failed' }, { status: 500 });
  }
}
