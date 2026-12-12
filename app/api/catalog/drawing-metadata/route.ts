import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { loadDrawingMetadata } from '@/lib/drawing-metadata-store';
import { basePrisma } from '@/lib/prisma';

/** Manufacturer dimensions and identity for a board's part numbers. Read-only, session required, no prices. */
export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const body = await request.json().catch(() => null) as { partNumbers?: unknown } | null;
  const partNumbers = Array.isArray(body?.partNumbers) ? body!.partNumbers.filter((value): value is string => typeof value === 'string' && value.length > 0 && value.length <= 80) : null;
  if (!partNumbers || partNumbers.length === 0 || partNumbers.length > 60) return NextResponse.json({ error: 'Send one to sixty part numbers' }, { status: 400 });
  try {
    return NextResponse.json({ products: await loadDrawingMetadata(basePrisma, partNumbers) }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    console.error('Drawing metadata failed', error);
    return NextResponse.json({ error: 'Manufacturer data could not be loaded' }, { status: 500 });
  }
}
