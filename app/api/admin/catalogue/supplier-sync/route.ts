import { rollbackPrices } from '@/lib/suppliers/pricing-store';
import { applyLifecycle, listLifecycle, rollbackLifecycle } from '@/lib/suppliers/lifecycle-store';
import { applySync, cancelTicket, rollbackSync, issueTicket, previewMetadata, retentionEnabled } from '@/lib/suppliers/sync-store';
import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import prisma, { basePrisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/api-auth';
import { logAction } from '@/lib/audit';
import { authOptions } from '@/lib/auth';
import { schneiderManufacturer } from '@/lib/catalogue-brands';
import { createPreviewHandler, schneiderStatus } from '@/lib/suppliers/preview-service';
import { readPreviewSnapshot } from '@/lib/suppliers/reconciliation-store';
import { getSchneiderClient } from '@/lib/suppliers/schneider-server';

const preview = createPreviewHandler({
  issueTicket,
  previewMetadata,
  getClient: getSchneiderClient,
  readSnapshot: references => readPreviewSnapshot(basePrisma, references, schneiderManufacturer),
  record: (summary, actorId) => logAction(actorId, 'SUPPLIER_PREVIEW', 'CATALOGUE', undefined, { supplier: 'Schneider Electric', ...summary }),
});

export async function GET(request: Request) {
  const denied = await requireAdmin();
  if (denied) return denied;
  const params = new URL(request.url).searchParams;
  if (params.get('view') === 'lifecycle') {
    try {
      return NextResponse.json(await listLifecycle(basePrisma, params));
    } catch {
      return NextResponse.json({ code: 'LIFECYCLE_UNAVAILABLE' }, { status: 503 });
    }
  }
  let foundation: boolean | null = null;
  try {
    const [row] = await prisma.$queryRaw<{ present: boolean }[]>`SELECT to_regclass('"ManufacturerProduct"') IS NOT NULL AS present`;
    foundation = row.present;
  } catch (error) {
    console.error('Could not check the supplier schema', error);
  }
  return NextResponse.json({ ...schneiderStatus(), foundation, retentionApproved: retentionEnabled() });
}

export async function POST(request: Request) {
  const denied = await requireAdmin();
  if (denied) return denied;
  const session = await getServerSession(authOptions);
  const actor = (session?.user as { id?: string } | undefined)?.id;
  if (!actor) return Response.json({ error: 'Unauthorized' }, { status: 401 });
  const body = await request.clone().json().catch(() => null);
  if (body?.action === undefined) return preview(request, actor);
  try {
    if (body?.action === 'cancel' && typeof body.ticket === 'string') {
      cancelTicket(actor, body.ticket);
      return new Response(null, { status: 202 });
    }
    if (body?.action === 'lifecycle' && typeof body.ticket === 'string' && typeof body.reason === 'string') {
      const run = await applyLifecycle(basePrisma, actor, body.ticket, body.choices, body.reason);
      return Response.json({ id: run.id, status: run.status });
    }
    if (body?.action === 'rollback' && typeof body.runId === 'string') {
      const run = await prisma.supplierSyncRun.findUnique({ where: { id: body.runId }, select: { idempotencyKey: true } });
      return Response.json(run?.idempotencyKey.startsWith('lifecycle:')
        ? await rollbackLifecycle(basePrisma, actor, body.runId)
        : run?.idempotencyKey.startsWith('price:') ? await rollbackPrices(basePrisma, actor, body.runId)
          : await rollbackSync(basePrisma, actor, body.runId, request.signal));
    }
    if (body?.action === 'apply' && typeof body.ticket === 'string' && typeof body.reason === 'string') {
      const run = await applySync(basePrisma, actor, body.ticket, body.choices, body.reason, request.signal);
      return Response.json(run.status === 'APPLIED' ? { id: run.id, status: run.status } : { code: run.failureCode }, { status: run.status === 'APPLIED' ? 200 : 409 });
    }
    return Response.json({ code: 'INVALID_SELECTION' }, { status: 400 });
  } catch (error) {
    const code = error instanceof Error ? error.message : '';
    if (['INVALID_PREVIEW', 'INCOMPLETE_PREVIEW', 'STALE_PREVIEW', 'ROLLBACK_CONFLICT', 'INVALID_RUN', 'CANCELLED', 'REPLAY_CONFLICT', 'ACTIVATION_UNVERIFIED', 'CONFIGURATION_REQUIRED'].includes(code)) {
      return Response.json({ code }, { status: 409 });
    }
    if (code === 'RETENTION_DISABLED') return Response.json({ code }, { status: 403 });
    if (code === 'INVALID_SELECTION') return Response.json({ code }, { status: 400 });
    return Response.json({ code: 'SYNC_FAILED' }, { status: 500 });
  }
}
