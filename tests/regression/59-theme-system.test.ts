import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {
  DEFAULT_THEME_PREFERENCE,
  THEME_INIT_SCRIPT,
  THEME_PREFERENCES,
  isValidThemePreference,
  normalizeThemePreference,
  resolveThemePreference,
} from '@/lib/theme-preference';

function runInitScript(attrPreference: string | null, systemPrefersDark: boolean) {
  const classes = new Set<string>();
  const style: { colorScheme?: string } = {};
  const documentElement = {
    getAttribute(name: string) {
      return name === 'data-theme-preference' ? attrPreference : null;
    },
    classList: {
      add(cls: string) {
        classes.add(cls);
      },
      remove(cls: string) {
        classes.delete(cls);
      },
      contains(cls: string) {
        return classes.has(cls);
      },
    },
    style,
  };

  const sandbox = {
    document: { documentElement },
    window: {
      matchMedia(query: string) {
        return {
          matches: query === '(prefers-color-scheme: dark)' ? systemPrefersDark : false,
        };
      },
    },
  };

  vm.runInNewContext(THEME_INIT_SCRIPT, sandbox);
  return {
    hasDarkClass: classes.has('dark'),
    colorScheme: style.colorScheme,
  };
}

test('Theme preference validation, normalization, and system resolution', () => {
  assert.equal(DEFAULT_THEME_PREFERENCE, 'system');
  assert.deepEqual([...THEME_PREFERENCES], ['light', 'dark', 'system']);

  assert.equal(isValidThemePreference('light'), true);
  assert.equal(isValidThemePreference('dark'), true);
  assert.equal(isValidThemePreference('system'), true);
  assert.equal(isValidThemePreference('midnight'), false);
  assert.equal(isValidThemePreference(null), false);
  assert.equal(isValidThemePreference(undefined), false);
  assert.equal(isValidThemePreference(123), false);

  assert.equal(normalizeThemePreference('dark'), 'dark');
  assert.equal(normalizeThemePreference('light'), 'light');
  assert.equal(normalizeThemePreference('system'), 'system');
  assert.equal(normalizeThemePreference('unknown'), 'system');
  assert.equal(normalizeThemePreference(null), 'system');

  assert.equal(resolveThemePreference('light', false), 'light');
  assert.equal(resolveThemePreference('light', true), 'light');
  assert.equal(resolveThemePreference('dark', false), 'dark');
  assert.equal(resolveThemePreference('dark', true), 'dark');
  assert.equal(resolveThemePreference('system', false), 'light');
  assert.equal(resolveThemePreference('system', true), 'dark');
});

test('Early theme initialisation script prevents flash for Light, Dark, and System modes', () => {
  assert.deepEqual(runInitScript('dark', false), { hasDarkClass: true, colorScheme: 'dark' });
  assert.deepEqual(runInitScript('dark', true), { hasDarkClass: true, colorScheme: 'dark' });
  assert.deepEqual(runInitScript('light', false), { hasDarkClass: false, colorScheme: 'light' });
  assert.deepEqual(runInitScript('light', true), { hasDarkClass: false, colorScheme: 'light' });
  assert.deepEqual(runInitScript('system', false), { hasDarkClass: false, colorScheme: 'light' });
  assert.deepEqual(runInitScript('system', true), { hasDarkClass: true, colorScheme: 'dark' });
  assert.deepEqual(runInitScript(null, true), { hasDarkClass: true, colorScheme: 'dark' });
});

test('RootLayout, ThemeProvider, and Preferences API enforce hydration safety, system sync, and auth scoping', () => {
  const layoutSrc = fs.readFileSync(path.join(process.cwd(), 'app', 'layout.tsx'), 'utf8');
  const providerSrc = fs.readFileSync(
    path.join(process.cwd(), 'components', 'Shared', 'ThemeProvider.tsx'),
    'utf8'
  );
  const apiSrc = fs.readFileSync(
    path.join(process.cwd(), 'app', 'api', 'user', 'preferences', 'route.ts'),
    'utf8'
  );

  // SSR early init and hydration safety
  assert.match(layoutSrc, /suppressHydrationWarning/);
  assert.match(layoutSrc, /data-theme-preference=\{initialThemePreference\}/);
  assert.match(layoutSrc, /THEME_INIT_SCRIPT/);
  assert.match(layoutSrc, /getUserThemePreference/);
  assert.match(layoutSrc, /ThemeProvider/);
  assert.match(layoutSrc, /ThemedToaster/);

  // Provider listens to OS prefers-color-scheme changes and persists via API without un-scoped localStorage
  assert.match(providerSrc, /prefers-color-scheme:\s*dark/);
  assert.match(providerSrc, /addEventListener\('change'/);
  assert.match(providerSrc, /\/api\/user\/preferences/);
  assert.match(providerSrc, /cache:\s*'no-store'/);
  assert.doesNotMatch(providerSrc, /localStorage/);

  // Preferences API enforces auth, strict validation, and no-store headers
  assert.match(apiSrc, /status:\s*401/);
  assert.match(apiSrc, /isValidThemePreference/);
  assert.match(apiSrc, /status:\s*400/);
  assert.match(apiSrc, /no-store/);
});

test('Global CSS defines semantic Light/Dark tokens, global theme scope, print preservation, and reduced-motion support', () => {
  const cssSrc = fs.readFileSync(path.join(process.cwd(), 'app', 'globals.css'), 'utf8');

  assert.match(cssSrc, /--brand-chadwick:\s*#2B95FF/i);
  assert.match(cssSrc, /\.dark\s*\{/);
  assert.match(cssSrc, /--brand-action:\s*#0062b8/i);
  assert.match(cssSrc, /--brand-action-hover:\s*#00549f/i);
  assert.match(cssSrc, /@media\s+print/);
  assert.match(cssSrc, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);
  assert.doesNotMatch(cssSrc, /@apply\s+text-gray-900/);
});

test('Settings Appearance selector exposes Light, Dark, and System options with accessible radiogroup', () => {
  const selectorSrc = fs.readFileSync(
    path.join(process.cwd(), 'components', 'Settings', 'AppearanceSelector.tsx'),
    'utf8'
  );
  const settingsSrc = fs.readFileSync(
    path.join(process.cwd(), 'app', 'settings', 'page.tsx'),
    'utf8'
  );

  assert.match(selectorSrc, /role="radiogroup"/);
  assert.match(selectorSrc, /role="radio"/);
  assert.match(selectorSrc, /aria-checked=/);
  assert.match(selectorSrc, /value:\s*'light'/);
  assert.match(selectorSrc, /value:\s*'dark'/);
  assert.match(selectorSrc, /value:\s*'system'/);
  assert.match(settingsSrc, /AppearanceSelector/);
});

test('The main navigation and New Workspace use the same shadcn theme toggle', () => {
  const read = (file: string) => fs.readFileSync(path.join(process.cwd(), file), 'utf8');
  const toggle = read('components/Shared/ThemeToggle.tsx');
  assert.match(toggle, /<Button variant="outline" size="icon-sm"/);
  assert.match(toggle, /<DropdownMenuTrigger asChild>/);
  assert.match(toggle, /onValueChange=/);
  for (const option of THEME_PREFERENCES) {
    assert.ok(toggle.includes(`<DropdownMenuRadioItem value="${option}">`));
  }
  for (const file of [
    'components/Shared/Navbar.tsx',
    'components/QuoteBuilder/NewWorkspace/NewWorkspaceShell.tsx',
  ]) {
    assert.match(read(file), /<ThemeToggle \/>/);
  }
});
