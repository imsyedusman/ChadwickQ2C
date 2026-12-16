import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { isValidWorkspaceMode, type WorkspaceMode } from '@/lib/workspace-preference';
import { isValidThemePreference, type ThemePreference } from '@/lib/theme-preference';
import {
  getUserPreferences,
  updateUserPreferences,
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
    const preferences = await getUserPreferences(userId);
    return NextResponse.json(preferences, { headers: NO_STORE_HEADERS });
  } catch (err) {
    console.error('[Preferences] Failed to load user preferences:', err);
    return NextResponse.json(
      { error: 'Failed to load user preferences' },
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

  if (!body || typeof body !== 'object') {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400, headers: NO_STORE_HEADERS });
  }

  const payload = body as {
    workspacePreference?: unknown;
    themePreference?: unknown;
  };

  const hasWorkspace = Object.prototype.hasOwnProperty.call(payload, 'workspacePreference');
  const hasTheme = Object.prototype.hasOwnProperty.call(payload, 'themePreference');

  if (!hasWorkspace && !hasTheme) {
    return NextResponse.json(
      { error: 'At least one preference ("workspacePreference" or "themePreference") must be provided.' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const updates: {
    workspacePreference?: WorkspaceMode;
    themePreference?: ThemePreference;
  } = {};

  if (hasWorkspace) {
    if (!isValidWorkspaceMode(payload.workspacePreference)) {
      return NextResponse.json(
        { error: 'Invalid workspacePreference. Expected "classic" or "new".' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    updates.workspacePreference = payload.workspacePreference;
  }

  if (hasTheme) {
    if (!isValidThemePreference(payload.themePreference)) {
      return NextResponse.json(
        { error: 'Invalid themePreference. Expected "light", "dark", or "system".' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    updates.themePreference = payload.themePreference;
  }

  try {
    const saved = await updateUserPreferences(userId, updates);
    return NextResponse.json(
      {
        ...saved,
        persisted: true,
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error('[Preferences] Failed to persist user preferences:', err);
    return NextResponse.json(
      { error: 'Failed to save user preferences' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
