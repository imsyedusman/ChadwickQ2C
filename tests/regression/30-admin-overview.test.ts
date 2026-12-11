import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import test from 'node:test';
import { AdminOverview } from '../../components/Admin/AdminOverview';

test('overview separates failed reads from genuinely empty data', () => {
  const html = renderToStaticMarkup(createElement(AdminOverview, {
    data: { team: null, catalogue: { products: 0, brands: 0 }, costing: null, templates: null, pipedrive: null, imports: [], activity: null },
  }));
  assert.match(html, /Unavailable/);
  assert.match(html, /0 products/);
  assert.match(html, /Not saved yet/);
  assert.match(html, /No imports recorded/);
  assert.doesNotMatch(html, /No activity recorded/);
});
