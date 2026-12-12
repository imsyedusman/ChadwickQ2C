import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { basePrisma } from '@/lib/prisma';
import { canViewSupplierPricing, loadProductDetails } from '@/lib/catalogue-details';

/** On-demand product detail for any signed-in user. Supplier net prices are included only for catalogue managers. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getServerSession(authOptions);
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const { id } = await params;
  if (!id || id.length > 64) return NextResponse.json({ error: 'Invalid product' }, { status: 400 });
  try {
    const details = await loadProductDetails(basePrisma, id, {
      canViewSupplierPricing: canViewSupplierPricing(session.user as { role?: string; permissions?: string[] }),
    });
    if (!details) return NextResponse.json({ error: 'Product not found' }, { status: 404 });
    return NextResponse.json(details, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    console.error('Failed to load product details', error);
    return NextResponse.json({ error: 'Failed to load product details' }, { status: 500 });
  }
}
