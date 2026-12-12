import * as fs from 'node:fs';
import * as path from 'node:path';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import test from 'node:test';
import { brandName, groupBrands, schneiderManufacturer, spellingsFor } from '../../lib/catalogue-brands';
import { BrandLogo } from '../../components/Catalogue/BrandLogo';

test('reviewed spellings resolve to one manufacturer and unreviewed spellings pass through', () => {
  assert.equal(brandName('schneider electric'), 'Schneider Electric');
  assert.equal(brandName('internal'), 'Internal');
  assert.equal(brandName('nhp'), 'NHP');
  assert.equal(brandName('SCHNEIDER ELECTRIC'), 'SCHNEIDER ELECTRIC');
  assert.equal(brandName('Acme'), 'Acme');
  assert.equal(brandName(null), null);
  assert.equal(brandName(''), null);
});

test('brand groups keep each stored spelling and its count', () => {
  const groups = groupBrands([
    { brand: 'schneider electric', count: 28092 },
    { brand: 'Schneider Electric', count: 4 },
    { brand: null, count: 50 },
  ]);
  assert.deepEqual(groups, [
    { name: 'Schneider Electric', count: 28096, spellings: [{ brand: 'Schneider Electric', count: 4 }, { brand: 'schneider electric', count: 28092 }] },
    { name: null, count: 50, spellings: [{ brand: null, count: 50 }] },
  ]);
});

test('filtering by manufacturer expands to its reviewed spellings only', () => {
  assert.deepEqual(spellingsFor('Schneider Electric'), ['Schneider Electric', 'schneider electric']);
  assert.deepEqual(spellingsFor('Acme'), ['Acme']);
  assert.deepEqual([...schneiderManufacturer.verifiedNames], ['Schneider Electric', 'schneider electric']);
});

test('a logo beside its name is decorative, and a logo alone is labelled', () => {
  const beside = renderToStaticMarkup(createElement(BrandLogo, { brand: 'schneider electric' }));
  assert.match(beside, /<img[^>]*alt=""/);
  assert.match(beside, />Schneider Electric</);
  const alone = renderToStaticMarkup(createElement(BrandLogo, { brand: 'nhp', logoOnly: true }));
  assert.match(alone, /<img[^>]*alt="NHP"/);
  assert.doesNotMatch(alone, />NHP</);
});

test('brands without a logo, or without a name, still read as text', () => {
  const plain = renderToStaticMarkup(createElement(BrandLogo, { brand: 'Acme', logoOnly: true }));
  assert.doesNotMatch(plain, /<img/);
  assert.match(plain, />Acme</);
  assert.match(renderToStaticMarkup(createElement(BrandLogo, { brand: null })), /No brand/);
});

test('brand marks are served directly, because the image optimiser cannot pass the sign-in proxy', () => {
  const source = fs.readFileSync(path.join(__dirname, '../../components/Catalogue/BrandLogo.tsx'), 'utf8');
  assert.match(source, /<Image[^>]*\sunoptimized[\s/]/);
});
