import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/api-auth';
import { readAutomationCrossCheckInputs } from '@/lib/automation-crosscheck';
import { basePrisma } from '@/lib/prisma';
import { crossCheckAutomation } from '@/lib/technical-evidence';

/** Read-only report. It never changes an automation rule. */
export async function GET(_request: Request) {
  const denied = await requireAdmin();
  if (denied) return denied;
  try {
    const { pairs, relations } = await readAutomationCrossCheckInputs(basePrisma);
    const rows = crossCheckAutomation(pairs, relations);
    return NextResponse.json({
      rows, counts: { confirmed: rows.filter(row => row.status === 'confirmed').length, notConfirmed: rows.filter(row => row.status === 'not-confirmed').length,
        manufacturerOnly: rows.filter(row => row.status === 'manufacturer-only').length },
      note: 'Not confirmed means the manufacturer data does not list the pair. It does not mean the rule is wrong.',
    }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('Automation cross-check failed', error);
    return NextResponse.json({ code: 'CROSSCHECK_FAILED' }, { status: 500 });
  }
}
