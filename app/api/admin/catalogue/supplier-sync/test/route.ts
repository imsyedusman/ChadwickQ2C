import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/api-auth';
import { describeSupplierError } from '@/lib/suppliers/preview-service';
import { getSchneiderClient } from '@/lib/suppliers/schneider-server';

export async function POST(request: Request) {
  const denied = await requireAdmin();
  if (denied) return denied;
  const started = Date.now();
  try {
    await getSchneiderClient().testConnection(request.signal);
    return NextResponse.json({ ok: true, milliseconds: Date.now() - started });
  } catch (error) {
    return NextResponse.json({ ok: false, ...describeSupplierError(error) });
  }
}
