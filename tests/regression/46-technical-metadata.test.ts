import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { parseCatalogue } from '../../lib/suppliers/schneider-response';
import { reviewedAttributes } from '../../lib/technical-attribute-registry';
import { compareProducts, supplierAttributes } from '../../lib/technical-evidence';
import { normaliseMetadata, parseFeatureValue } from '../../lib/technical-metadata';

/** Live Schneider ETIM 9 responses (feature definitions only), parsed by the production parser and stored the way sync stores them. */
interface Sample { products: { version: string; class: string; className: unknown[]; features: unknown[] }[] }
const sample = JSON.parse(readFileSync(__dirname + '/fixtures/etim-synthetic-sample.json', 'utf8')) as Sample;
const stored = sample.products.map((entry, index) => {
  const [parsed] = parseCatalogue({ products: [{ identifiers: { manufacturerPID: 'R' + index }, manufacturer: { name: 'Schneider Electric' }, etim: [entry] }] }, ['R' + index]);
  return { classCode: entry.class, specifications: { schneider: { classifications: parsed.etim } } };
});
const ofClass = (code: string, nth = 0) => normaliseMetadata(stored.filter(item => item.classCode === code)[nth].specifications);

test('the live sample is stored with ETIM release "9", which is what the registry must match', () => {
  assert.ok(sample.products.every(entry => entry.version === '9'));
  assert.ok(reviewedAttributes.length > 0 && reviewedAttributes.every(entry => entry.version === '9'));
});

test('a miniature circuit breaker yields rating and poles; its breaking capacity is not on the official class page and stays unmapped', () => {
  const mcb = ofClass('EC000042');
  assert.equal(mcb.deviceType?.label, 'Miniature circuit breaker (MCB)');
  assert.deepEqual(mcb.specs.currentRatingAmps, [40]);
  assert.deepEqual(mcb.specs.poles, [1]);
  assert.equal(mcb.specs.breakingCapacityKa, undefined, 'EF009556 (Icn) and EF009557 (Icu) are different quantities');
  assert.ok(mcb.features.some(feature => feature.code === 'EF009556' && feature.key === null));
});

test('a moulded-case style breaker uses its permanent current, pole count and Icu at 400 V', () => {
  const mccb = ofClass('EC000228');
  assert.deepEqual([mccb.specs.currentRatingAmps, mccb.specs.poles, mccb.specs.breakingCapacityKa, mccb.specs.ratedVoltageV], [[160], [3], [36], [400]]);
});

test('a contactor AC-3 current is its own specification, not a generic rating, and it has no breaking capacity', () => {
  const contactor = ofClass('EC000066');
  assert.equal(contactor.specs.currentRatingAmps, undefined, 'AC-3 operational current is not a generic rated current');
  assert.deepEqual(contactor.specs.ac3OperationalCurrentAmps, [12]);
  assert.equal(contactor.specs.breakingCapacityKa, undefined);
  assert.deepEqual([contactor.specs.widthMm, contactor.specs.heightMm, contactor.specs.depthMm], [[50], [80], [90]]);
});

test('an earth leakage breaker counts total poles, not protected poles, and uses Icn per EN 61009-1', () => {
  const rcbo = ofClass('EC000905');
  assert.deepEqual(rcbo.specs.poles, [2]);
  assert.deepEqual(rcbo.specs.breakingCapacityKa, [6]);
  assert.deepEqual(rcbo.specs.ratedVoltageV, [230]);
});

test('features that look like a rating but measure something else are never mapped', () => {
  const meter = ofClass('EC002301');
  assert.equal(meter.specs.currentRatingAmps, undefined);
  assert.ok(meter.features.some(feature => feature.code === 'EF008873' && feature.key === null), 'nominal CT input stays unmapped');
  assert.equal(ofClass('EC000216').specs.breakingCapacityKa, undefined);
  assert.equal(ofClass('EC001605').specs.currentRatingAmps, undefined);
});

test('an enclosure yields dimensions only', () => {
  const enclosure = ofClass('EC000261');
  assert.deepEqual([enclosure.specs.heightMm, enclosure.specs.widthMm, enclosure.specs.depthMm], [[1800], [800], [400]]);
  assert.equal(enclosure.specs.currentRatingAmps, undefined);
});

test('the same code under another class or another release is not matched', () => {
  const moved = JSON.parse(JSON.stringify(stored.find(item => item.classCode === 'EC000042')!.specifications));
  moved.schneider.classifications[0].classCode = 'EC000066';
  assert.equal(normaliseMetadata(moved).specs.currentRatingAmps, undefined, 'EF000227 is reviewed for breakers, not contactors');
  const later = JSON.parse(JSON.stringify(stored.find(item => item.classCode === 'EC000042')!.specifications));
  later.schneider.classifications[0].version = '10';
  assert.deepEqual(normaliseMetadata(later).specs, {});
});

test('no class has two reviewed attributes for the same specification', () => {
  const seen = new Set<string>();
  for (const entry of reviewedAttributes) for (const classCode of entry.classes) {
    const id = `${entry.version}|${classCode}|${entry.key}`;
    assert.ok(!seen.has(id), 'duplicate ' + id);
    seen.add(id);
    assert.ok(entry.standard !== undefined || !/breaking/i.test(entry.key), 'breaking capacity entries record their standard');
  }
});

test('feature values keep their meaning: numbers, ranges, not-applicable, booleans, choices', () => {
  assert.deepEqual(parseFeatureValue({ code: 'A', name: null, unit: null, values: ['12'] }), { kind: 'number', value: 12 });
  assert.deepEqual(parseFeatureValue({ code: 'A', name: null, unit: null, values: ['44', '277'] }), { kind: 'range', min: 44, max: 277 });
  assert.deepEqual(parseFeatureValue({ code: 'A', name: null, unit: null, values: ['-'] }), { kind: 'not-applicable' });
  assert.deepEqual(parseFeatureValue({ code: 'A', name: null, unit: null, values: ['TRUE'] }), { kind: 'boolean', value: true });
  assert.deepEqual(parseFeatureValue({ code: 'A', name: null, unit: null, values: [false] }), { kind: 'boolean', value: false });
  assert.deepEqual(parseFeatureValue({ code: 'A', name: null, unit: null, values: ['EV000460'], valueNames: ['AC'] }), { kind: 'choice', code: 'EV000460', label: 'AC' });
  assert.deepEqual(parseFeatureValue({ code: 'A', name: null, unit: null, values: ['EV000460'] }), { kind: 'choice', code: 'EV000460', label: null });
  assert.deepEqual(parseFeatureValue({ code: 'A', name: null, unit: null, values: [] }), { kind: 'not-applicable' });
});

test('an overload setting range never becomes a rating, and "-" is never read as zero', () => {
  const specifications = { schneider: { classifications: [{ version: '9', classCode: 'EC000228', features: [
    { code: 'EF001389', name: 'Rated permanent current Iu', unit: 'EU570459', values: ['-'] },
    { code: 'EF002336', name: 'Overload release current setting', unit: 'EU570459', values: ['0', '100'] },
  ] }] } };
  assert.equal(normaliseMetadata(specifications).specs.currentRatingAmps, undefined);
});

test('stored metadata from before names were captured still normalises', () => {
  const older = { schneider: { classifications: [{ version: '9', classCode: 'EC000042', features: [{ code: 'EF000227', name: 'Rated current', unit: 'EU570459', values: ['16'] }] }] } };
  const result = normaliseMetadata(older);
  assert.deepEqual(result.specs.currentRatingAmps, [16]);
  assert.equal(result.deviceType?.label, 'Miniature circuit breaker (MCB)', 'falls back to the reviewed class name');
  const empty = normaliseMetadata(null);
  assert.deepEqual([empty.deviceType, empty.specs, empty.features, empty.physical.productDimensions.source, empty.physical.clearances.status], [null, {}, [], 'none', 'not-stated']);
});

test('displayed values carry the unit symbol from the supplier unit code', () => {
  const mcb = ofClass('EC000042');
  const rated = mcb.features.find(feature => feature.code === 'EF000227')!;
  assert.equal(rated.display, '40 A');
  assert.equal(rated.key, 'currentRatingAmps');
});

test('comparison shows readable values with unit symbols, ignores not-applicable features, and states the device type', () => {
  const contactors = stored.filter(item => item.classCode === 'EC000066');
  const compared = compareProducts(contactors.map((item, index) => ({ id: 'c' + index, partNumber: 'P' + index, attributes: supplierAttributes({ specifications: item.specifications }) })));
  const rating = compared.rows.find(row => row.code === 'EF001392')!;
  assert.deepEqual(rating.values, ['12 A', '95 A']);
  assert.equal(rating.status, 'different');
  const width = compared.rows.find(row => row.code === 'EF000008')!;
  assert.deepEqual(width.values, ['50 mm', '105 mm']);
  assert.ok(compared.rows.every(row => row.values.every(value => value !== '-' && value !== 'Not applicable')));
  assert.deepEqual(compared.products.map(product => product.deviceType), ['Power contactor, AC switching', 'Power contactor, AC switching']);
});

test('catalogue integrity administration shows the manufacturer relationship cross-check and tolerates a non-admin response', () => {
  const source = readFileSync(__dirname + '/../../components/Admin/IntegrityReport.tsx', 'utf8');
  assert.match(source, /\/api\/admin\/catalogue\/automation-crosscheck/);
  assert.match(source, /status === 403|response\.status === 403/);
  assert.match(source, /data\.note/, 'shows the route\'s explanation that not confirmed is not an error in the rule');
  const route = readFileSync(__dirname + '/../../app/api/admin/catalogue/automation-crosscheck/route.ts', 'utf8');
  assert.match(route, /requireAdmin\(\)/);
  assert.match(route, /Not confirmed means/);
});

test('the comparison control is wired to the existing comparison endpoint and shows no price', () => {
  const component = readFileSync(__dirname + '/../../components/Catalogue/TechnicalComparison.tsx', 'utf8');
  assert.match(component, /\/api\/catalog\/technical-compare/);
  assert.doesNotMatch(component, /unitPrice|supplierPricing|netAmount/);
  assert.match(readFileSync(__dirname + '/../../components/QuoteBuilder/NewWorkspace/SmartCatalogDrawer.tsx', 'utf8'), /<TechnicalComparison /);
});

test('the part number lookup index is an additive migration that sorts after every earlier one and matches the schema', () => {
  const root = __dirname + '/../..';
  const directories = readdirSync(root + '/prisma/migrations').filter(name => /^\d{8}_/.test(name)).sort();
  const index = directories.find(name => /manufacturer_part_number/.test(name));
  assert.ok(index, 'migration present');
  assert.equal(directories[directories.length - 1], index, 'applies after the zero-cost migration');
  assert.ok(directories.indexOf(index!) > directories.findIndex(name => /catalogue_zero_cost/.test(name)));
  const sql = readFileSync(`${root}/prisma/migrations/${index}/migration.sql`, 'utf8').replace(/^--.*$/gm, '');
  assert.match(sql, /CREATE INDEX IF NOT EXISTS "ManufacturerProduct_partNumber_idx" ON "ManufacturerProduct"\("partNumber"\)/);
  assert.doesNotMatch(sql, /DROP |ALTER TABLE|UPDATE |INSERT INTO|DELETE /i);
  const schema = readFileSync(root + '/prisma/schema.prisma', 'utf8');
  assert.match(schema.slice(schema.indexOf('model ManufacturerProduct {')).split('\n}')[0], /@@index\(\[partNumber\]\)/);
});

test('every reviewed attribute carries an explicit review status and the releases its meaning was checked against', () => {
  for (const entry of reviewedAttributes) {
    assert.equal(entry.reviewStatus, 'pending', `${entry.code}: no Chadwick reviewer has confirmed this mapping`);
    assert.equal(entry.version, '9', 'matched against the supplier release stored with the product');
    for (const classCode of entry.classes) {
      assert.ok(entry.checkedAgainst.some(source => source.release === '9.0' && source.source.includes(`viewer.etim-international.com/class/${classCode}/`)), `${entry.code} confirmed on the ETIM 9.0 viewer page for ${classCode}`);
    }
    assert.ok(entry.checkedAgainst.some(source => source.release === '9' && /supplier/i.test(source.source)), 'supplier-declared ETIM 9 name');
  }
});

test('modular width is a count of modules and never a millimetre dimension', () => {
  const mcb = ofClass('EC000042');
  assert.ok(mcb.specs.widthModules, 'EF002950 is mapped for classes that list it');
  assert.equal(mcb.specs.widthMm, undefined);
  assert.ok(reviewedAttributes.find(entry => entry.key === 'widthModules')!.unit === null);
});

test('physical data separates product dimensions, mounting footprint, installation clearances and packed size', () => {
  const contactor = ofClass('EC000066').physical;
  assert.deepEqual(contactor.productDimensions, { widthMm: 50, heightMm: 80, depthMm: 90, source: 'manufacturer-etim', reviewStatus: 'pending' });
  assert.deepEqual(contactor.clearances, { status: 'not-stated' }, 'no source states installation clearances, so none is ever assumed');
  assert.deepEqual(contactor.mountingFootprint, { widthModules: null, status: 'not-stated' });
  const mcb = ofClass('EC000042').physical;
  assert.equal(mcb.productDimensions.source, 'none', 'breakers have no ETIM dimensions in the reviewed registry');
  assert.deepEqual([mcb.productDimensions.widthMm, mcb.productDimensions.heightMm], [null, null]);
  assert.deepEqual(mcb.mountingFootprint, { widthModules: 1, status: 'modules-only' }, 'modules are counted, never converted to millimetres');
});

test('supplier net dimensions are logistics data without orientation and never become product dimensions', () => {
  const withNet = { schneider: { dimensions: { netLength: '85 mm', netWidth: '45 mm', netHeight: '', netWeight: '0.2 kg' }, classifications: [] } };
  const result = normaliseMetadata(withNet).physical;
  assert.deepEqual(result.productDimensions, { widthMm: null, heightMm: null, depthMm: null, source: 'none', reviewStatus: null });
  assert.deepEqual(result.packedSize, [{ label: 'Length', value: '85 mm' }, { label: 'Width', value: '45 mm' }, { label: 'Weight', value: '0.2 kg' }]);
});

test('each mapped feature carries the review status of its mapping', () => {
  const rated = ofClass('EC000042').features.find(feature => feature.code === 'EF000227')!;
  assert.equal(rated.reviewStatus, 'pending');
  const unmapped = ofClass('EC000042').features.find(feature => feature.key === null)!;
  assert.equal(unmapped.reviewStatus, null);
});
