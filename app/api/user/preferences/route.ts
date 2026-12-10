import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { isValidWorkspaceMode } from '@/lib/workspace-preference';
import {
  getUserWorkspacePreference,
  setUserWorkspacePreference,
} from '@/lib/user-preferences-service';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, max-age=0',
};

export async function GET() {
  const session = await getServerSession(authOptions);
  const userId = (session?.user as { id?: string } | undefined)?.id;
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: NO_STORE_HEADERS });
  }

  try {
    const workspacePreference = await getUserWorkspacePreference(userId);
    return NextResponse.json({ workspacePreference }, { headers: NO_STORE_HEADERS });
  } catch (err) {
    console.error('[Preferences] Failed to load workspacePreference:', err);
    return NextResponse.json(
      { error: 'Failed to load workspace preference' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function PATCH(request: Request) {
  const session = await getServerSession(authOptions);
  const userId = (session?.user as { id?: string } | undefined)?.id;
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: NO_STORE_HEADERS });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400, headers: NO_STORE_HEADERS });
  }

  const requested = (body as { workspacePreference?: unknown })?.workspacePreference;
  if (!isValidWorkspaceMode(requested)) {
    return NextResponse.json(
      { error: 'Invalid workspacePreference. Expected "classic" or "new".' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const saved = await setUserWorkspacePreference(userId, requested);
    return NextResponse.json(
      {
        workspacePreference: saved,
        persisted: true,
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error('[Preferences] Failed to persist workspacePreference:', err);
    return NextResponse.json(
      { error: 'Failed to save workspace preference' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
