export type ThemePreference = 'light' | 'dark' | 'system';
export type ResolvedTheme = 'light' | 'dark';

export const DEFAULT_THEME_PREFERENCE: ThemePreference = 'system';
export const THEME_PREFERENCES: readonly ThemePreference[] = ['light', 'dark', 'system'] as const;
export const THEME_BROADCAST_CHANNEL = 'q2c-theme-preference';

export function isValidThemePreference(value: unknown): value is ThemePreference {
  return value === 'light' || value === 'dark' || value === 'system';
}

export function normalizeThemePreference(value: unknown): ThemePreference {
  if (value === 'light' || value === 'dark' || value === 'system') {
    return value;
  }
  return DEFAULT_THEME_PREFERENCE;
}

export function resolveThemePreference(
  preference: ThemePreference,
  systemPrefersDark: boolean
): ResolvedTheme {
  if (preference === 'dark') return 'dark';
  if (preference === 'light') return 'light';
  return systemPrefersDark ? 'dark' : 'light';
}

/**
 * Static early-initialisation script executed synchronously in <head> before first paint.
 * Reads only the server-validated `data-theme-preference` attribute on <html> and OS
 * `prefers-color-scheme` so there is zero interpolated user input and no theme flash.
 */
export const THEME_INIT_SCRIPT = `(function(){try{var d=document.documentElement;var p=d.getAttribute('data-theme-preference');var dark=p==='dark'||(p!=='light'&&window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches);if(dark){d.classList.add('dark');d.style.colorScheme='dark';}else{d.classList.remove('dark');d.style.colorScheme='light';}}catch(e){}})();`;
