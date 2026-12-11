import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import prisma from '@/lib/prisma';
import { requireAdmin } from '@/lib/api-auth';
import { logAction } from '@/lib/audit';
import { authOptions } from '@/lib/auth';
import { schneiderManufacturer } from '@/lib/catalogue-brands';
import { createPreviewHandler, schneiderStatus } from '@/lib/suppliers/preview-service';
import { readPreviewSnapshot } from '@/lib/suppliers/reconciliation-store';
import { getSchneiderClient } from '@/lib/suppliers/schneider-server';

const preview = createPreviewHandler({
  getClient: getSchneiderClient,
  readSnapshot: references => readPreviewSnapshot(prisma as never, references, schneiderManufacturer),
  record: (summary, actorId) => logAction(actorId, 'SUPPLIER_PREVIEW', 'CATALOGUE', undefined, { supplier: 'Schneider Electric', ...summary }),
});

export async function GET() {
  const denied = await requireAdmin();
  if (denied) return denied;
  let foundation: boolean | null = null;
  try {
    const [row] = await prisma.$queryRaw<{ present: boolean }[]>`SELECT to_regclass('"ManufacturerProduct"') IS NOT NULL AS present`;
    foundation = row.present;
  } catch (error) {
    console.error('Could not check the supplier schema', error);
  }
  return NextResponse.json({ ...schneiderStatus(), foundation });
}

export async function POST(request: Request) {
  const denied = await requireAdmin();
  if (denied) return denied;
  const session = await getServerSession(authOptions);
  return preview(request, (session?.user as { id: string }).id);
}
