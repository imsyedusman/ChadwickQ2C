import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { basePrisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/api-auth';
import { logAction } from '@/lib/audit';
import { authOptions } from '@/lib/auth';
import { schneiderStatus } from '@/lib/suppliers/preview-service';
import { automaticPriceApplyEnabled, priceRetentionEnabled } from '@/lib/suppliers/pricing-env';
import {
  approvePrices, autoApplyPrices, checkPrices, listPricing, PricingError, priceHistory, setPricePolicy,
} from '@/lib/suppliers/pricing-store';
import { getSchneiderClient } from '@/lib/suppliers/schneider-server';
import { describeSupplierError } from '@/lib/suppliers/preview-service';
import { SupplierApiError } from '@/lib/suppliers/schneider-response';

const conflicts = ['SUPERSEDED', 'STALE_PRICE', 'STALE_POLICY', 'REPLAY_CONFLICT', 'ROLLBACK_CONFLICT', 'IDENTITY_CONFLICT', 'BLOCKED', 'ACKNOWLEDGEMENT_REQUIRED', 'VERIFICATION_REQUIRED', 'POLICY_NOT_AUTOMATIC'];

export async function GET(request: Request) {
  const denied = await requireAdmin();
  if (denied) return denied;
  const params = new URL(request.url).searchParams;
  try {
    const history = params.get('history');
    if (history) return NextResponse.json({ history: await priceHistory(basePrisma, history) });
    const table = await basePrisma.$queryRaw<{ present: boolean }[]>`SELECT (to_regclass('"CatalogueCostApproval"') IS NOT NULL AND to_regclass('"CatalogueZeroCostDecision"') IS NOT NULL) AS present`;
    const status = { ...schneiderStatus(), retentionApproved: priceRetentionEnabled(), automaticEnabled: automaticPriceApplyEnabled(), ready: table[0]?.present === true };
    if (!status.ready) return NextResponse.json({ ...status, rows: [] });
    return NextResponse.json({ ...status, ...await listPricing(basePrisma, { search: params.get('search') ?? '', filter: params.get('filter') ?? 'all' }) });
  } catch (error) {
    console.error('Could not load supplier pricing', error);
    return NextResponse.json({ code: 'PRICING_UNAVAILABLE' }, { status: 503 });
  }
}

export async function POST(request: Request) {
  const denied = await requireAdmin();
  if (denied) return denied;
  const session = await getServerSession(authOptions);
  const actor = (session?.user as { id?: string } | undefined)?.id;
  if (!actor) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const body = await request.json().catch(() => null) as Record<string, any> | null;
  try {
    switch (body?.action) {
      case 'check': {
        if (!Array.isArray(body.references) || body.references.some((value: unknown) => typeof value !== 'string')) throw new PricingError('INVALID_SELECTION');
        const results = await checkPrices(basePrisma, getSchneiderClient(), { actor, references: body.references,
          quantity: body.quantity === undefined ? 1 : body.quantity, signal: request.signal });
        await logAction(actor, 'SUPPLIER_PRICE_CHECK', 'CATALOGUE', undefined, {
          supplier: 'Schneider Electric', requested: results.length, matched: results.filter(item => item.status === 'checked').length });
        return NextResponse.json({ results, stored: results.some(item => item.stored) });
      }
      case 'approve': {
        if (typeof body.key !== 'string' || typeof body.reason !== 'string' || !Array.isArray(body.items)) throw new PricingError('INVALID_SELECTION');
        // Documented verification travels with each item. Anything but a plain text reference is dropped, so the store rejects it.
        const items = body.items.map((item: any) => ({ ...item,
          verification: typeof item?.verification?.reference === 'string' ? { reference: item.verification.reference } : undefined }));
        const run = await approvePrices(basePrisma, actor, body.key, items, body.reason);
        await logAction(actor, 'SUPPLIER_PRICE_APPROVE', 'CATALOGUE', run.id, { items: body.items.length });
        return NextResponse.json({ id: run.id, status: run.status });
      }
      case 'policy': {
        if (typeof body.catalogueId !== 'string' || typeof body.reason !== 'string') throw new PricingError('INVALID_POLICY');
        const policy = await setPricePolicy(basePrisma, actor, body.catalogueId, {
          mode: body.mode, maxPercent: body.maxPercent ?? null, maxAbsolute: body.maxAbsolute ?? null,
          manualException: body.manualException === true, expectedRevision: body.expectedRevision ?? null }, body.reason);
        await logAction(actor, 'SUPPLIER_PRICE_POLICY', 'CATALOGUE', body.catalogueId, { mode: policy.mode });
        return NextResponse.json({ revision: policy.revision });
      }
      case 'auto': {
        const outcome = await autoApplyPrices(basePrisma);
        await logAction(actor, 'SUPPLIER_PRICE_AUTO', 'CATALOGUE', undefined, outcome);
        return NextResponse.json(outcome);
      }
      default:
        return NextResponse.json({ code: 'INVALID_SELECTION' }, { status: 400 });
    }
  } catch (error) {
    if (error instanceof SupplierApiError) return NextResponse.json(describeSupplierError(error), { status: 502 });
    if (error instanceof PricingError) {
      if (error.code === 'RETENTION_DISABLED') return NextResponse.json({ code: error.code }, { status: 403 });
      if (conflicts.includes(error.code)) return NextResponse.json({ code: error.code, detail: error.detail }, { status: 409 });
      return NextResponse.json({ code: error.code }, { status: 400 });
    }
    console.error('Supplier pricing request failed', error);
    return NextResponse.json({ code: 'PRICING_FAILED' }, { status: 500 });
  }
}
