import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import test from 'node:test';
import { brandAsset } from '../../lib/catalogue-brands';
import { catalogueCost, costFreshness, supplierPriceState } from '../../lib/catalogue-cost';
import { canViewSupplierPricing, shapeProductDetails, type DetailsInput } from '../../lib/catalogue-details';
import { getBrandOptions } from '../../lib/catalog-selector-utils';
import { verificationGate, priceBlockers, type ObservationFacts } from '../../lib/suppliers/pricing';
import { BrandLogo } from '../../components/Catalogue/BrandLogo';
import { ManufacturerFilter } from '../../components/Catalogue/ManufacturerFilter';
import { ProductDetailsView } from '../../components/Catalogue/ProductDetails';

const root = path.join(__dirname, '../..');
const now = new Date('2026-12-12T12:00:00Z');
const daysAgo = (days: number) => new Date(now.getTime() - days * 86_400_000);

/* ---------- Brand assets ---------- */

test('only reviewed manufacturers resolve to local, optimised brand assets', () => {
  for (const spelling of ['Schneider Electric', 'schneider electric', 'NHP', 'nhp']) {
    const asset = brandAsset(spelling);
    assert.ok(asset, spelling);
    assert.match(asset!.src, /^\/brands\/[a-z-]+\.(svg|webp|png)$/);
    assert.ok(fs.existsSync(path.join(root, 'public', asset!.src)), asset!.src);
  }
  assert.equal(brandAsset('Acme'), null);
  assert.equal(brandAsset(null), null);
  assert.equal(brandAsset('SCHNEIDER ELECTRIC PTY'), null);
});

test('the brand logo asset is small enough to load for every catalogue row', () => {
  const asset = brandAsset('Schneider Electric')!;
  assert.ok(fs.statSync(path.join(root, 'public', asset.src)).size < 8 * 1024);
  assert.ok(fs.statSync(path.join(root, 'public', brandAsset('NHP')!.src)).size < 8 * 1024);
});

test('a logo-only mark keeps an accessible name and a text-only brand adds no image request', () => {
  const alone = renderToStaticMarkup(createElement(BrandLogo, { brand: 'schneider electric', logoOnly: true }));
  assert.match(alone, /alt="Schneider Electric"/);
  assert.match(alone, /loading="lazy"/);
  assert.doesNotMatch(renderToStaticMarkup(createElement(BrandLogo, { brand: 'Carlo Gavazzi', logoOnly: true })), /<img/);
});

/* ---------- Manufacturer filter ---------- */

test('manufacturer options merge reviewed spellings and count rows', () => {
  const options = getBrandOptions([
    { brand: 'schneider electric' }, { brand: 'Schneider Electric' }, { brand: 'NHP' }, { brand: 'Acme' }, { brand: null }, { brand: '' },
  ] as never);
  assert.deepEqual(options, [
    { name: 'Schneider Electric', count: 2 }, { name: 'Acme', count: 1 }, { name: 'NHP', count: 1 },
  ]);
});

test('the manufacturer filter exposes pressed state, counts and a clear control', () => {
  const html = renderToStaticMarkup(createElement(ManufacturerFilter, {
    options: [{ name: 'Schneider Electric', count: 12 }, { name: 'Acme', count: 3 }], value: 'Acme', onChange: () => undefined,
  }));
  assert.match(html, /aria-pressed="true"[^>]*>(?:(?!<button)[\s\S])*Acme/);
  assert.match(html, /aria-pressed="false"/);
  assert.match(html, />12</);
  assert.match(html, /All manufacturers/);
});

/* ---------- Costs: intentional zero vs missing ---------- */

test('an intentional zero catalogue cost is not the same as a missing cost', () => {
  assert.equal(catalogueCost({ unitPrice: 12.5, hasComponents: false, approvedZero: false }).state, 'priced');
  assert.equal(catalogueCost({ unitPrice: 0, hasComponents: true, approvedZero: false }).state, 'zero-by-design');
  assert.equal(catalogueCost({ unitPrice: 0, hasComponents: false, approvedZero: true }).state, 'zero-by-design');
  assert.equal(catalogueCost({ unitPrice: 0, hasComponents: false, approvedZero: false }).state, 'not-set');
  assert.equal(catalogueCost({ unitPrice: Number.NaN, hasComponents: false, approvedZero: false }).state, 'not-set');
  assert.equal(catalogueCost({ unitPrice: 0, hasComponents: true, approvedZero: false }).amount, 0);
  assert.equal(catalogueCost({ unitPrice: 0, hasComponents: false, approvedZero: false }).amount, null);
});

test('a supplier price of zero, or no price at all, is never shown or applied as a cost', () => {
  assert.equal(supplierPriceState(null), 'missing');
  assert.equal(supplierPriceState(Number.NaN), 'missing');
  assert.equal(supplierPriceState(-1), 'missing');
  assert.equal(supplierPriceState(0), 'zero');
  assert.equal(supplierPriceState(5), 'priced');
});

test('cost freshness comes from the approval date, never from a catalogue edit', () => {
  assert.equal(costFreshness(daysAgo(3), now).level, 'current');
  assert.equal(costFreshness(daysAgo(120), now).level, 'review');
  assert.equal(costFreshness(null, now).level, 'unrecorded');
  assert.match(costFreshness(daysAgo(3), now).label, /3 days/);
});

/* ---------- Commercial verification ---------- */

const verified: ObservationFacts = {
  currency: 'AUD', requestedQuantity: 1, netAmount: 90, listAmount: null, unitOfMeasure: null, priceBasisQuantity: null,
  taxTreatment: 'UNVERIFIED', accountKnown: false, retrievedAt: daysAgo(0), sourcePriceDate: daysAgo(0),
};
const product = { partNumber: 'X1', category: 'Contactors', isCopperPriced: false, hasComponents: false, formulaPriced: false };

test('unknown GST, unit or account context needs documented verification, not just a tick', () => {
  const { unverified } = priceBlockers(product, verified, now);
  assert.equal(unverified.length, 3);
  assert.equal(verificationGate(unverified, { acknowledge: unverified }).ok, false);
  assert.equal(verificationGate(unverified, { acknowledge: unverified, verification: { reference: '  ' } }).ok, false);
  assert.equal(verificationGate(unverified, { acknowledge: unverified, verification: { reference: 'ok' } }).ok, false);
  assert.equal(verificationGate(unverified, { acknowledge: [], verification: { reference: 'Schneider email 2026-12-10, AU price list terms' } }).ok, false);
  const gate = verificationGate(unverified, { acknowledge: unverified, verification: { reference: ' Schneider email 2026-12-10, AU price list terms ' } });
  assert.deepEqual(gate, { ok: true, reference: 'Schneider email 2026-12-10, AU price list terms' });
});

test('fully verified prices need no documentation', () => {
  assert.deepEqual(verificationGate([], { acknowledge: [] }), { ok: true, reference: null });
});

test('approval and the pricing route enforce the documented verification', () => {
  const store = fs.readFileSync(path.join(root, 'lib/suppliers/pricing-store.ts'), 'utf8');
  assert.match(store, /verificationGate\(/);
  assert.match(store, /VERIFICATION_REQUIRED/);
  assert.match(fs.readFileSync(path.join(root, 'lib/suppliers/pricing-labels.ts'), 'utf8'), /VERIFICATION_REQUIRED/);
  assert.match(fs.readFileSync(path.join(root, 'app/api/admin/catalogue/pricing/route.ts'), 'utf8'), /verification/);
});

/* ---------- Details shaping ---------- */

const base: DetailsInput = {
  now, canViewSupplierPricing: false, verifiedTargets: new Map(),
  catalogue: { id: 'c1', brand: 'schneider electric', partNumber: 'LC1D09M7', description: 'Chadwick 9A contactor', unitPrice: 42, updatedAt: daysAgo(1), hasComponents: false, imageUrl: null },
  product: {
    manufacturerName: 'Schneider Electric', manufacturerDescription: 'TeSys D contactor 3P 9A', sourceLocale: 'en-AU',
    specifications: { schneider: { dimensions: { netLength: '85 mm', netWidth: '45 mm', netWeight: '' } } },
    lifecycle: 'CURRENT', lifecycleEffectiveAt: null, lifecycleReason: null, lifecycleRetrievedAt: daysAgo(2),
    textPolicies: [{ field: 'DESCRIPTION', mode: 'OVERRIDE', overrideValue: 'Chadwick 9A contactor' }],
    attributes: [
      { system: 'ETIM', version: '9', code: 'EF000041', name: 'Rated current', position: 0, textValue: null, numericValue: '9', numericUpper: null, booleanValue: null, unit: 'A', originalText: null },
      { system: 'ETIM', version: '9', code: 'EF000999', name: 'Has auxiliary', position: 0, textValue: null, numericValue: null, numericUpper: null, booleanValue: true, unit: null, originalText: null },
    ],
    assets: [
      { kind: 'product_image', url: 'https://download.schneider-electric.com/a.jpg', locale: null, label: 'Front' },
      { kind: 'instruction_sheet', url: 'https://www.se.com/doc.pdf', locale: 'en', label: 'Instruction sheet' },
      { kind: 'product_image', url: 'http://download.schneider-electric.com/insecure.jpg', locale: null, label: null },
      { kind: 'cad', url: 'https://evil.example.com/x.step', locale: null, label: null },
    ],
    relationships: [
      { kind: 'ACCESSORY', targetPartNumber: 'LADN22', quantity: '1', targetManufacturerName: 'Schneider Electric', groupKey: '' },
      { kind: 'REPLACEMENT', targetPartNumber: 'NOTINCATALOGUE', quantity: null, targetManufacturerName: 'Schneider Electric', groupKey: '' },
    ],
  },
  approval: { effectiveFrom: daysAgo(5), approvedCost: 42 }, approvedZero: false, supplierObservation: null,
};

test('Chadwick and manufacturer descriptions stay separate and the override is explained', () => {
  const details = shapeProductDetails(base);
  assert.equal(details.descriptions.chadwick, 'Chadwick 9A contactor');
  assert.equal(details.descriptions.manufacturer, 'TeSys D contactor 3P 9A');
  assert.equal(details.descriptions.source, 'chadwick-override');
  const noManufacturer = shapeProductDetails({ ...base, product: null });
  assert.equal(noManufacturer.descriptions.manufacturer, null);
  assert.equal(noManufacturer.descriptions.source, 'chadwick');
});

test('only recorded specifications and dimensions are shown, with nothing invented', () => {
  const details = shapeProductDetails(base);
  assert.deepEqual(details.specifications.map(s => [s.code, s.value]), [['EF000999', 'Yes'], ['EF000041', '9 A']]);
  assert.deepEqual(details.dimensions, [{ label: 'Length', value: '85 mm' }, { label: 'Width', value: '45 mm' }]);
  const bare = shapeProductDetails({ ...base, product: null });
  assert.deepEqual([bare.specifications, bare.dimensions, bare.images, bare.documents, bare.relationships], [[], [], [], [], []]);
});

test('assets must be secure supplier-hosted links and are split into images and documents', () => {
  const details = shapeProductDetails(base);
  assert.deepEqual(details.images.map(i => i.url), ['https://download.schneider-electric.com/a.jpg']);
  assert.deepEqual(details.documents.map(d => d.url), ['https://www.se.com/doc.pdf']);
});

test('only relationships whose target is a known catalogue product are shown', () => {
  const targets = new Map([['LADN22', { id: 'c2', description: 'Aux contact block' }]]);
  const details = shapeProductDetails({ ...base, verifiedTargets: targets });
  assert.deepEqual(details.relationships.map(r => [r.kind, r.partNumber, r.catalogueId]), [['ACCESSORY', 'LADN22', 'c2']]);
  assert.equal(details.unverifiedRelationships, 1);
});

test('lifecycle is reported as recorded and unknown when nothing is recorded', () => {
  assert.equal(shapeProductDetails(base).lifecycle.status, 'CURRENT');
  assert.equal(shapeProductDetails({ ...base, product: null }).lifecycle.status, 'UNVERIFIED');
});

test('supplier pricing is withheld from users without catalogue permission', () => {
  const observation = { netAmount: 31.1, currency: 'AUD', retrievedAt: daysAgo(0), sourcePriceDate: daysAgo(0), taxTreatment: 'UNVERIFIED', unitOfMeasure: null };
  const hidden = shapeProductDetails({ ...base, supplierObservation: observation });
  assert.equal(hidden.supplierPricing, null);
  assert.doesNotMatch(JSON.stringify(hidden), /31\.1/);
  const shown = shapeProductDetails({ ...base, canViewSupplierPricing: true, supplierObservation: observation });
  assert.equal(shown.supplierPricing?.netAmount, 31.1);
  assert.equal(shown.supplierPricing?.state, 'priced');
  assert.equal(shapeProductDetails({ ...base, canViewSupplierPricing: true, supplierObservation: { ...observation, netAmount: 0 } }).supplierPricing?.state, 'zero');
});

test('supplier pricing is visible to administrators and catalogue managers only', () => {
  assert.equal(canViewSupplierPricing({ role: 'ADMIN' }), true);
  assert.equal(canViewSupplierPricing({ role: 'ESTIMATOR', permissions: ['catalog:manage'] }), true);
  assert.equal(canViewSupplierPricing({ role: 'ESTIMATOR', permissions: ['quotes:edit'] }), false);
  assert.equal(canViewSupplierPricing(undefined), false);
});

test('the details route needs a signed-in user and never imports supplier price code for estimators by default', async t => {
  const auth = require('next-auth/next');
  const { GET } = await import('../../app/api/catalog/[id]/details/route');
  t.mock.method(auth, 'getServerSession', async () => null);
  assert.equal((await GET(new Request('http://local/x'), { params: Promise.resolve({ id: 'c1' }) })).status, 401);
  const source = fs.readFileSync(path.join(root, 'app/api/catalog/[id]/details/route.ts'), 'utf8');
  assert.match(source, /canViewSupplierPricing/);
  assert.match(source, /no-store/);
});

/* ---------- Details view ---------- */

test('the details view distinguishes descriptions, shows cost state and loads no images up front', () => {
  const targets = new Map([['LADN22', { id: 'c2', description: 'Aux contact block' }]]);
  const details = shapeProductDetails({ ...base, verifiedTargets: targets });
  const html = renderToStaticMarkup(createElement(ProductDetailsView, { details, onOpenProduct: () => undefined }));
  assert.match(html, /Chadwick description/);
  assert.match(html, /Manufacturer description/);
  assert.match(html, /Rated current/);
  assert.match(html, /85 mm/);
  assert.match(html, /LADN22/);
  assert.doesNotMatch(html, /<img[^>]*download\.schneider-electric\.com/);
  assert.match(html, /Show images/);
  assert.doesNotMatch(html, /Supplier price/);
});

test('a zero cost by design reads differently from a missing cost', () => {
  const zero = shapeProductDetails({ ...base, catalogue: { ...base.catalogue, unitPrice: 0, hasComponents: true }, approval: null });
  assert.match(renderToStaticMarkup(createElement(ProductDetailsView, { details: zero, onOpenProduct: () => undefined })), /Zero cost by design/);
  const missing = shapeProductDetails({ ...base, catalogue: { ...base.catalogue, unitPrice: 0 }, approval: null });
  assert.match(renderToStaticMarkup(createElement(ProductDetailsView, { details: missing, onOpenProduct: () => undefined })), /No cost set/);
});

test('the shared drawer is used by estimating and catalogue administration and fetches on demand', () => {
  const drawer = fs.readFileSync(path.join(root, 'components/QuoteBuilder/NewWorkspace/SmartCatalogDrawer.tsx'), 'utf8');
  const sheet = fs.readFileSync(path.join(root, 'components/Catalogue/ProductSheet.tsx'), 'utf8');
  assert.match(drawer, /ProductDetailsDrawer/);
  assert.match(drawer, /ManufacturerFilter/);
  assert.match(sheet, /ProductDetailsDrawer|ProductDetailsPanel/);
  const component = fs.readFileSync(path.join(root, 'components/Catalogue/ProductDetails.tsx'), 'utf8');
  assert.match(component, /\/details/);
  assert.match(component, /AbortController|signal/);
});

test('synchronised ETIM specifications are shown with names, units and device type, and take precedence over typed rows', () => {
  const synced = { schneider: { classifications: [{ version: '9', classCode: 'EC000066', className: 'Power contactor, AC switching', features: [
    { code: 'EF001392', name: 'Rated operation current Ie at AC-3, 400 V', unit: 'EU570459', unitName: 'Ampere', values: ['9'] },
    { code: 'EF008242', name: 'Voltage type for actuating', unit: null, valueNames: ['AC'], values: ['EV000460'] },
    { code: 'EF008495', name: 'Rated operation current Ie at AC-4, 400 V', unit: 'EU570459', values: ['-'] },
  ] }] } };
  const details = shapeProductDetails({ ...base, product: { ...base.product!, specifications: synced } });
  assert.deepEqual(details.specifications.map(s => [s.code, s.name, s.value]), [
    ['EF001392', 'Rated operation current Ie at AC-3, 400 V', '9 A'],
    ['EF008242', 'Voltage type for actuating', 'AC'],
  ], 'not-applicable values are omitted, never shown as zero');
  assert.equal(details.deviceType, 'Power contactor, AC switching');
  assert.equal(shapeProductDetails(base).deviceType, null);
});
