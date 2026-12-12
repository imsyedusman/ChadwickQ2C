import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { requireAdmin } from '@/lib/api-auth';
import { logAction } from '@/lib/audit';
import { authOptions } from '@/lib/auth';
import { decideZeroCost, listAmbiguousZeros, ZeroCostError } from '@/lib/catalogue-zero-cost';
import { basePrisma } from '@/lib/prisma';

export async function GET(request: Request) {
  const denied = await requireAdmin();
  if (denied) return denied;
  const take = Number(new URL(request.url).searchParams.get('take')) || 50;
  try {
    return NextResponse.json(await listAmbiguousZeros(basePrisma, { take }), { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('Could not list zero-cost products', error);
    return NextResponse.json({ code: 'ZERO_COST_UNAVAILABLE' }, { status: 503 });
  }
}

export async function POST(request: Request) {
  const denied = await requireAdmin();
  if (denied) return denied;
  const session = await getServerSession(authOptions);
  const actor = (session?.user as { id?: string } | undefined)?.id;
  if (!actor) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  if (!body || typeof body.catalogueId !== 'string' || typeof body.intentional !== 'boolean' || typeof body.reason !== 'string') {
    return NextResponse.json({ code: 'INVALID_REQUEST' }, { status: 400 });
  }
  try {
    const decision = await decideZeroCost(basePrisma, actor, { catalogueId: body.catalogueId, intentional: body.intentional, reason: body.reason });
    await logAction(actor, 'CATALOGUE_ZERO_COST_DECISION', 'CATALOGUE', body.catalogueId, { intentional: decision.intentional });
    return NextResponse.json({ intentional: decision.intentional });
  } catch (error) {
    if (error instanceof ZeroCostError) return NextResponse.json({ code: error.code }, { status: error.code === 'NOT_FOUND' ? 404 : error.code === 'REASON_REQUIRED' ? 400 : 409 });
    console.error('Zero-cost decision failed', error);
    return NextResponse.json({ code: 'ZERO_COST_FAILED' }, { status: 500 });
  }
}
