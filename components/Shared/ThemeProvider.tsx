'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useSession } from 'next-auth/react';
import { toast } from 'sonner';
import {
  DEFAULT_THEME_PREFERENCE,
  THEME_BROADCAST_CHANNEL,
  isValidThemePreference,
  normalizeThemePreference,
  resolveThemePreference,
  type ResolvedTheme,
  type ThemePreference,
} from '@/lib/theme-preference';

interface ThemeContextValue {
  themePreference: ThemePreference;
  resolvedTheme: ResolvedTheme;
  systemTheme: ResolvedTheme;
  isSaving: boolean;
  setThemePreference: (next: ThemePreference) => Promise<void>;
}

const ThemeContext = createContext<ThemeContextValue | undefined>(undefined);

function applyThemeToDocument(preference: ThemePreference, resolved: ResolvedTheme) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.setAttribute('data-theme-preference', preference);
  root.classList.toggle('dark', resolved === 'dark');
  root.style.colorScheme = resolved;
}

function readSystemPrefersDark(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export function ThemeProvider({
  initialThemePreference = DEFAULT_THEME_PREFERENCE,
  children,
}: {
  initialThemePreference?: ThemePreference;
  children: React.ReactNode;
}) {
  const { data: session, status } = useSession();
  const userId = (session?.user as { id?: string } | undefined)?.id ?? null;

  const [themePreference, setThemePreferenceState] = useState<ThemePreference>(() =>
    normalizeThemePreference(initialThemePreference)
  );
  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState(false);

  const lastSyncedUserIdRef = useRef<string | null | undefined>(undefined);
  const preferenceRef = useRef<ThemePreference>(themePreference);
  preferenceRef.current = themePreference;

  const resolvedTheme = useMemo<ResolvedTheme>(
    () => resolveThemePreference(themePreference, systemPrefersDark),
    [themePreference, systemPrefersDark]
  );

  const systemTheme: ResolvedTheme = systemPrefersDark ? 'dark' : 'light';

  // Keep OS prefers-color-scheme in sync automatically
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }

    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    const syncMedia = () => {
      setSystemPrefersDark(mediaQuery.matches);
    };

    syncMedia();

    if (typeof mediaQuery.addEventListener === 'function') {
      mediaQuery.addEventListener('change', syncMedia);
      return () => mediaQuery.removeEventListener('change', syncMedia);
    }

    mediaQuery.addListener(syncMedia);
    return () => mediaQuery.removeListener(syncMedia);
  }, []);

  // Apply resolved theme class and color-scheme whenever preference or system changes
  useEffect(() => {
    applyThemeToDocument(themePreference, resolvedTheme);
  }, [themePreference, resolvedTheme]);

  // Sync across open tabs in the same browser session
  useEffect(() => {
    if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') {
      return;
    }
    const channel = new BroadcastChannel(THEME_BROADCAST_CHANNEL);
    const onMessage = (event: MessageEvent) => {
      const data = event.data as { themePreference?: unknown; userId?: string | null } | null;
      if (!data || !isValidThemePreference(data.themePreference)) return;
      if (data.userId && userId && data.userId !== userId) return;
      setThemePreferenceState(data.themePreference);
    };
    channel.addEventListener('message', onMessage);
    return () => {
      channel.removeEventListener('message', onMessage);
      channel.close();
    };
  }, [userId]);

  // Re-sync account preference when auth user changes (e.g. login / logout / account switch)
  useEffect(() => {
    if (status === 'loading') return;

    if (lastSyncedUserIdRef.current === undefined) {
      lastSyncedUserIdRef.current = userId;
      return;
    }

    if (lastSyncedUserIdRef.current === userId) {
      return;
    }
    lastSyncedUserIdRef.current = userId;

    if (!userId) {
      setThemePreferenceState(DEFAULT_THEME_PREFERENCE);
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/user/preferences', { cache: 'no-store' });
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as { themePreference?: unknown };
        if (!cancelled && isValidThemePreference(data.themePreference)) {
          setThemePreferenceState(data.themePreference);
        }
      } catch {
        // Keep current active theme on transient network error
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [status, userId]);

  const setThemePreference = useCallback(
    async (next: ThemePreference) => {
      if (!isValidThemePreference(next)) return;

      const previous = preferenceRef.current;
      const nextResolved = resolveThemePreference(next, readSystemPrefersDark());

      // Optimistically apply immediately
      setThemePreferenceState(next);
      applyThemeToDocument(next, nextResolved);

      if (!userId) {
        return;
      }

      setIsSaving(true);
      try {
        const res = await fetch('/api/user/preferences', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          cache: 'no-store',
          body: JSON.stringify({ themePreference: next }),
        });

        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }

        const data = (await res.json()) as { themePreference?: unknown };
        const confirmed = isValidThemePreference(data.themePreference)
          ? data.themePreference
          : next;

        setThemePreferenceState(confirmed);

        if (typeof BroadcastChannel !== 'undefined') {
          const channel = new BroadcastChannel(THEME_BROADCAST_CHANNEL);
          channel.postMessage({ themePreference: confirmed, userId });
          channel.close();
        }
      } catch (err) {
        console.error('[ThemeProvider] Failed to save themePreference:', err);
        setThemePreferenceState(previous);
        applyThemeToDocument(previous, resolveThemePreference(previous, readSystemPrefersDark()));
        toast.error('Unable to save appearance preference. Please try again.');
      } finally {
        setIsSaving(false);
      }
    },
    [userId]
  );

  const value = useMemo<ThemeContextValue>(
    () => ({
      themePreference,
      resolvedTheme,
      systemTheme,
      isSaving,
      setThemePreference,
    }),
    [themePreference, resolvedTheme, systemTheme, isSaving, setThemePreference]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return ctx;
}
