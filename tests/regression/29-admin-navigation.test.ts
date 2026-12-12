import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { encode } from 'next-auth/jwt';
import { NextRequest } from 'next/server';
import type { NextFetchEvent } from 'next/server';
import test from 'node:test';
import { adminGroups, getAdminLocation, adminShortcuts } from '../../lib/admin-navigation';
import { AdminShell } from '../../components/Admin/AdminShell';
import { AdminNavigation } from '../../components/Admin/AdminNavigation';
import { AdminEmptyState, AdminLoadingState, AdminPageHeader } from '../../components/Admin/AdminPrimitives';
import { proxy } from '../../proxy';

function discoverPages(directory: string, href: string): string[] {
  const entries = readdirSync(directory, { withFileTypes: true });
  return [
    ...(entries.some(entry => entry.name === 'page.tsx') ? [href] : []),
    ...entries.filter(entry => entry.isDirectory())
      .flatMap(entry => discoverPages(join(directory, entry.name), href + '/' + entry.name)),
  ];
}

test('all admin destinations are accounted for with unique links and canonical shortcuts', () => {
  const links = adminGroups.flatMap(group => group.items.map(item => item.href));
  assert.equal(new Set(links).size, links.length);
  assert.deepEqual([...links, '/admin', '/admin/settings'].sort(), discoverPages(join(process.cwd(), 'app', 'admin'), '/admin').sort());
  assert.ok(links.includes('/admin/integrity'));
  assert.equal(new Set(adminShortcuts.map(item => item.href)).size, adminShortcuts.length);
  assert.ok(adminShortcuts.every(item => links.includes(item.href)));
});

test('active admin location is segment-aware for direct links, parent routes and trailing slashes', () => {
  assert.equal(getAdminLocation('/admin/').href, '/admin');
  assert.equal(getAdminLocation('/admin/catalog/').href, '/admin/catalog');
  assert.equal(getAdminLocation('/admin/users/review').href, '/admin/users');
  assert.equal(getAdminLocation('/admin/users-old').href, null);
  assert.equal(getAdminLocation('/admin/settings').label, 'Legacy catalogue settings');
});

test('navigation exposes the current page and preserves accessible names in the icon rail', () => {
  const html = renderToStaticMarkup(createElement(AdminNavigation, { pathname: '/admin/catalog', collapsed: true, id: 'admin-nav' }));
  assert.match(html, /<nav[^>]*aria-label="Administration"/);
  assert.equal(html.match(/aria-current="page"/g)?.length, 1);
  assert.match(html, /aria-label="External catalogues"/);
  assert.match(html, /href="\/admin\/catalog"/);
  assert.doesNotMatch(html, /href="\/admin\/settings"/);
});

test('admin page primitives expose accessible headings, a loading status and meaningful empty copy', () => {
  const heading = renderToStaticMarkup(createElement(AdminPageHeader, { title: 'Admin Control Centre', description: 'Manage Q2C.' }));
  assert.match(heading, /<h1[^>]*>Admin Control Centre<\/h1>/);
  const status = renderToStaticMarkup(createElement(AdminLoadingState));
  assert.match(status, /role="status"/);
  assert.match(status, /aria-busy="true"/);
  const empty = renderToStaticMarkup(createElement(AdminEmptyState, { title: 'No events found', description: 'Try a different filter.' }));
  assert.match(empty, /No events found/);
  assert.match(empty, /Try a different filter/);
});

test('shared layout supplies a skip target, one content landmark and an accessible rail control', () => {
  // eslint-disable-next-line react/no-children-prop -- children is a required prop, so the typed createElement needs it here
  const html = renderToStaticMarkup(createElement(AdminShell, {
    initiallyCollapsed: true,
    // eslint-disable-next-line react/no-children-prop
    children: createElement('h1', null, 'Module heading'),
  }));
  assert.equal(html.match(/<main\b/g)?.length, 1);
  assert.match(html, /href="#admin-content"/);
  assert.match(html, /<main[^>]*id="admin-content"/);
  assert.match(html, /aria-controls="admin-navigation-desktop"/);
  assert.match(html, /aria-label="Expand administration sidebar"/);
  assert.match(html, /Module heading/);
});

test('direct admin pages and admin API routes retain role enforcement', async () => {
  const secret = 'local-admin-navigation-test-secret';
  const oldSecret = process.env.NEXTAUTH_SECRET;
  const oldUrl = process.env.NEXTAUTH_URL;
  process.env.NEXTAUTH_SECRET = secret;
  process.env.NEXTAUTH_URL = 'http://localhost:3096';
  try {
    const request = async (route: string, role?: string) => {
      const value = role && await encode({ secret, token: { id: 'fixture', sub: 'fixture', role } });
      const headers = new Headers(value ? { cookie: 'next-auth.session-token=' + value } : {});
      return proxy(new NextRequest('http://localhost:3096' + route, { headers }) as Parameters<typeof proxy>[0], {} as NextFetchEvent);
    };
    assert.equal(new URL((await request('/admin/catalog', 'ESTIMATOR'))!.headers.get('location')!).pathname, '/');
    assert.equal((await request('/api/admin/users', 'ESTIMATOR'))?.status, 403);
    assert.equal((await request('/admin/catalog', 'ADMIN'))?.headers.get('location') ?? null, null);
    const anonymous = await request('/admin/catalog');
    assert.ok(anonymous && anonymous.status >= 300 && anonymous.status < 400);
  } finally {
    if (oldSecret === undefined) delete process.env.NEXTAUTH_SECRET; else process.env.NEXTAUTH_SECRET = oldSecret;
    if (oldUrl === undefined) delete process.env.NEXTAUTH_URL; else process.env.NEXTAUTH_URL = oldUrl;
  }
});
