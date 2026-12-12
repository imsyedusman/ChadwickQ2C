import * as fs from 'node:fs';
import * as path from 'node:path';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import test from 'node:test';
import { AdminShell } from '../../components/Admin/AdminShell';
import { adminContainer } from '../../lib/admin-layout';

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');
const sources = (directory: string): string[] => readdirSync(join(process.cwd(), directory), { withFileTypes: true })
  .flatMap(entry => entry.isDirectory() ? sources(directory + '/' + entry.name)
    : entry.name.endsWith('.tsx') ? [directory + '/' + entry.name] : []);

test('the admin workspace and global navigation share the 1440px estimating container', () => {
  assert.match(adminContainer, /max-w-\[1440px\]/);
  // eslint-disable-next-line react/no-children-prop -- children is a required prop, so the typed createElement needs it here
  const html = renderToStaticMarkup(createElement(AdminShell, { initiallyCollapsed: false, children: 'x' }));
  assert.ok(html.includes('max-w-[1440px]'));
  assert.match(read('components/Shared/Navbar.tsx'), /isAdmin \? adminContainer/);
});

test('admin modules rely on the sidebar instead of their own back links', () => {
  for (const file of sources('app/admin')) {
    assert.doesNotMatch(read(file), /ArrowLeft|ChevronLeft/, file);
  }
});

test('visible admin copy uses the Australian spelling of catalogue', () => {
  // Capitalised "Catalog" followed by a space or tag, or "catalog" inside a sentence.
  const copy = /(>|title="|description="|confirm\('|Error\(')[^<>{}"'\n]*\b[Cc]atalog\b(?![-_./])/;
  for (const file of [...sources('app/admin'), ...sources('components/Admin'), ...sources('components/Catalogue')]) {
    for (const line of read(file).split('\n')) {
      if (/^\s*(import|\/\/|console\.|\{\/\*)/.test(line)) continue;
      assert.doesNotMatch(line, copy, file + ': ' + line.trim());
    }
  }
});

test('catalogue buttons keep white text readable: the brand blue-600 is too light behind it', () => {
  const folder = path.join(__dirname, '../../components/Catalogue');
  const offenders = fs.readdirSync(folder).filter((name: string) => /(?<![:-])bg-blue-600 (hover:bg-blue-700|text-white)/.test(fs.readFileSync(path.join(folder, name), 'utf8')));
  assert.deepEqual(offenders, []);
});
