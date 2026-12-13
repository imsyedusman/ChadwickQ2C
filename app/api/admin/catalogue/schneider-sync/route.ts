import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { basePrisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/api-auth';
import { logAction } from '@/lib/audit';
import { authOptions } from '@/lib/auth';
import { schneiderStatus } from '@/lib/suppliers/preview-service';
import {
  controlSync, dismissReviews, rollbackJob, saveSyncSettings, startSync, syncBatches, SyncError, syncStatus,
} from '@/lib/suppliers/sync-job';
import { launchSync } from '@/lib/suppliers/sync-runner';

const actions = ['start', 'pause', 'resume', 'cancel', 'settings', 'dismiss', 'rollbackJob'];

const reviewKinds = ['NEW_PRODUCT', 'REMOVED', 'METADATA', 'TEXT', 'LIFECYCLE', 'IDENTITY', 'PRICE'] as const;

export async function GET(request?: Request) {
  const denied = await requireAdmin();
  if (denied) return denied;
  const params = new URL(request?.url ?? 'http://local').searchParams;
  try {
    const batches = params.get('batches');
    if (batches) return NextResponse.json(await syncBatches(basePrisma, batches, { after: params.get('after') ?? undefined }));
    const kind = reviewKinds.find(value => value === params.get('kind'));
    return NextResponse.json({ connection: schneiderStatus(), ...await syncStatus(basePrisma, { kind }) });
  } catch (error) {
    console.error('Could not load synchronisation status', error);
    return NextResponse.json({ code: 'SYNC_UNAVAILABLE' }, { status: 503 });
  }
}

export async function POST(request: Request) {
  const denied = await requireAdmin();
  if (denied) return denied;
  const session = await getServerSession(authOptions);
  const actor = (session?.user as { id?: string } | undefined)?.id;
  if (!actor) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const body = await request.json().catch(() => null) as Record<string, any> | null;
  const action = body?.action;
  if (!body || !actions.includes(action)) return NextResponse.json({ code: 'INVALID_REQUEST' }, { status: 400 });
  try {
    if ((action === 'start' || action === 'resume') && !schneiderStatus().configured) {
      return NextResponse.json({ code: 'INVALID_CONFIG' }, { status: 409 });
    }
    switch (action) {
      case 'start': {
        const job = await startSync(basePrisma, actor, { full: body.full === true });
        launchSync(job.id);
        await logAction(actor, 'SUPPLIER_SYNC_START', 'CATALOGUE', job.id, { total: job.total, full: job.full });
        return NextResponse.json({ jobId: job.id });
      }
      case 'pause':
      case 'resume':
      case 'cancel': {
        const job = await controlSync(basePrisma, actor, String(body.jobId ?? ''), action);
        if (action === 'resume') launchSync(job.id);
        await logAction(actor, `SUPPLIER_SYNC_${action.toUpperCase()}`, 'CATALOGUE', job.id);
        return NextResponse.json({ jobId: job.id, status: job.status });
      }
      case 'settings': {
        const settings = await saveSyncSettings(basePrisma, body.settings);
        await logAction(actor, 'SUPPLIER_SYNC_SETTINGS', 'CATALOGUE', undefined, settings);
        return NextResponse.json({ settings });
      }
      case 'dismiss': {
        const { count } = await dismissReviews(basePrisma, actor, body.ids);
        await logAction(actor, 'SUPPLIER_SYNC_DISMISS', 'CATALOGUE', undefined, { count });
        return NextResponse.json({ count });
      }
      default: {
        const outcome = await rollbackJob(basePrisma, actor, String(body.jobId ?? ''));
        await logAction(actor, 'SUPPLIER_SYNC_ROLLBACK_JOB', 'CATALOGUE', String(body.jobId), outcome);
        return NextResponse.json(outcome);
      }
    }
  } catch (error) {
    if (error instanceof SyncError) {
      const status = error.code === 'BULK_NOT_APPROVED' ? 403 : error.code === 'INVALID_SETTINGS' ? 400 : 409;
      return NextResponse.json({ code: error.code }, { status });
    }
    console.error('Synchronisation request failed', error);
    return NextResponse.json({ code: 'SYNC_FAILED' }, { status: 500 });
  }
}
