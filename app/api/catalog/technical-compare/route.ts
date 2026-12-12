import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { loadComparable } from '@/lib/catalogue-evidence-store';
import { basePrisma } from '@/lib/prisma';
import { compareProducts } from '@/lib/technical-evidence';

/** Side-by-side manufacturer attributes for 2 to 4 catalogue products. Attributes only: no prices, no compatibility claims. */
export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const body = await request.json().catch(() => null) as { ids?: unknown } | null;
  const ids = Array.isArray(body?.ids) ? [...new Set(body!.ids.filter((id): id is string => typeof id === 'string' && id.length > 0 && id.length <= 64))] : [];
  if (ids.length < 2 || ids.length > 4) return NextResponse.json({ error: 'Choose two to four products' }, { status: 400 });
  try {
    const products = await loadComparable(basePrisma, ids);
    const comparison = compareProducts(products);
    return NextResponse.json({
      ...comparison,
      products: comparison.products.map(product => ({ ...product, hasManufacturerData: products.find(item => item.id === product.id)?.hasManufacturerData ?? false })),
      note: 'Manufacturer attributes matched by feature code. This is a data comparison, not a compatibility check.',
    }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    console.error('Technical comparison failed', error);
    return NextResponse.json({ error: 'Comparison failed' }, { status: 500 });
  }
}
