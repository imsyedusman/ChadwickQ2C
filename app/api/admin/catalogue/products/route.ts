import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireAdmin } from '@/lib/api-auth';
import { listProducts } from '@/lib/catalogue-products';
import { parseCatalogueQuery } from '@/lib/catalogue-query';

export async function GET(request: Request) {
  const denied = await requireAdmin();
  if (denied) return denied;
  try {
    return NextResponse.json(await listProducts(prisma as never, parseCatalogueQuery(new URL(request.url).searchParams)));
  } catch (error) {
    console.error('Failed to list catalogue products', error);
    return NextResponse.json({ error: 'Failed to load products' }, { status: 500 });
  }
}
