import * as auth from 'next-auth/next';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  compareProducts, crossCheckAutomation, describedValues, evaluateSpecs, extractReferenceCandidates, isReferenceOnlyQuery,
  mapAttributes, promptLine, supplierAttributes, type SupplierAttribute,
} from '../../lib/technical-evidence';
import { reviewedAttributes, type ReviewedAttribute } from '../../lib/technical-attribute-registry';
import { scoreAndRankCatalogCandidates, type CatalogCandidateRecord, type CatalogSearchIntent } from '../../lib/catalog-retrieval';
import { ACCESSORY_MAP } from '../../lib/automation-rules';
import { automationAccessoryPairs } from '../../lib/automation-crosscheck';

const root = path.join(__dirname, '../..');

// Fixture-only registry. Real entries need review against the supplier's feature catalogue.
const fixtureRegistry: ReviewedAttribute[] = [
  { system: 'ETIM', version: '9', code: 'FIXTURE-AMPS', name: 'fixture', classes: ['EC1'], reviewStatus: 'pending', checkedAgainst: [], key: 'currentRatingAmps', unit: 'A', reviewedBy: 'fixture', reviewedOn: '2026-12-12' },
  { system: 'ETIM', version: '9', code: 'FIXTURE-POLES', name: 'fixture', classes: ['EC1'], reviewStatus: 'pending', checkedAgainst: [], key: 'poles', unit: null, reviewedBy: 'fixture', reviewedOn: '2026-12-12' },
  { system: 'ETIM', version: '9', code: 'FIXTURE-KA', name: 'fixture', classes: ['EC1'], reviewStatus: 'pending', checkedAgainst: [], key: 'breakingCapacityKa', unit: 'kA', reviewedBy: 'fixture', reviewedOn: '2026-12-12' },
];
const attr = (code: string, values: (string | number | boolean)[], unit: string | null, version: string | null = '9'): SupplierAttribute =>
  ({ system: 'ETIM', version, classCode: 'EC1', code, name: code, unit, values, source: 'supplier-metadata' });

/* ---------- Registry and attribute reading ---------- */

test('the shipped registry lists only reviewed attributes and never guesses a code', () => {
  for (const entry of reviewedAttributes) {
    assert.ok(entry.reviewedBy && entry.reviewedOn && entry.code && entry.version, entry.code);
  }
  assert.deepEqual(mapAttributes([attr('EF000041', [100], 'A')]), {});
});

test('attributes are read from the synchronised supplier metadata only', () => {
  const specifications = { schneider: { classifications: [
    { version: '9', classCode: 'EC000066', features: [{ code: 'FIXTURE-AMPS', name: 'Rated current', unit: 'A', values: [100] }, { code: 'X', name: null, unit: null, values: [] }] },
    { unspsc: '39121000' },
  ] } };
  const found = supplierAttributes({ specifications });
  assert.deepEqual(found.map(item => [item.code, item.classCode, item.source]), [['FIXTURE-AMPS', 'EC000066', 'supplier-metadata']]);
  assert.deepEqual(supplierAttributes({ specifications: null }), []);
  assert.deepEqual(supplierAttributes({ specifications: { schneider: { classifications: 'bad' } } }), []);
});

test('only reviewed codes, releases and units become verified values', () => {
  const mapped = mapAttributes([
    attr('FIXTURE-AMPS', [100], 'A'), attr('FIXTURE-AMPS', [500], 'mA'), attr('FIXTURE-AMPS', [7], 'V'),
    attr('FIXTURE-AMPS', [63], 'A', '10'), attr('FIXTURE-KA', [36000], 'A'), attr('FIXTURE-KA', ['not a number'], 'kA'),
    attr('FIXTURE-POLES', ['3'], null), attr('FIXTURE-POLES', [3], 'mm'), { ...attr('FIXTURE-AMPS', [5], 'A'), classCode: 'EC9' },
  ], fixtureRegistry);
  assert.deepEqual(mapped, { currentRatingAmps: [100, 0.5], breakingCapacityKa: [36], poles: [3] });
});

/* ---------- Spec status ---------- */

test('descriptions yield a value only when it is unambiguous', () => {
  assert.deepEqual(describedValues('Compact NSX100F 3P 36kA 100A MCCB'), { currentRatingAmps: 100, poles: 3, breakingCapacityKa: 36 });
  assert.deepEqual(describedValues('Contactor 9A or 12A'), {});
});

test('specifications are verified, inferred, conflicting or missing', () => {
  const [verified, inferred, conflicting, missing] = [
    evaluateSpecs({ currentRatingAmps: 100 }, { currentRatingAmps: [100] }, {})[0],
    evaluateSpecs({ currentRatingAmps: 100 }, {}, { currentRatingAmps: 100 })[0],
    evaluateSpecs({ currentRatingAmps: 100 }, { currentRatingAmps: [63] }, { currentRatingAmps: 100 })[0],
    evaluateSpecs({ currentRatingAmps: 100 }, {}, {})[0],
  ];
  assert.deepEqual([verified.status, inferred.status, conflicting.status, missing.status], ['verified', 'inferred', 'conflicting', 'missing']);
  assert.equal(conflicting.descriptionDisagrees, true);
  assert.equal(evaluateSpecs({ poles: 3 }, { poles: [3] }, { poles: 4 })[0].descriptionDisagrees, true);
  assert.equal(evaluateSpecs({ poles: 3 }, {}, { poles: 4 })[0].status, 'missing');
  assert.deepEqual(evaluateSpecs({ poles: null, currentRatingAmps: undefined }, {}, {}), []);
});

/* ---------- Ranking ---------- */

const intent = (over: Partial<CatalogSearchIntent> = {}): CatalogSearchIntent => ({
  exactPartNumbers: [], productType: null, brand: null, currentRatingAmps: null, poles: null, breakingCapacityKa: null,
  tripUnitType: null, meterType: null, compositeOnly: false, keywords: [], missingOrAmbiguous: [], ...over,
});
const row = (id: string, partNumber: string, description: string, over: Partial<CatalogCandidateRecord> = {}): CatalogCandidateRecord =>
  ({ id, partNumber, description, brand: 'Schneider Electric', category: 'Switchboard', subcategory: '', unitPrice: 10, labourHours: 1, updatedAt: null, ...over }) as CatalogCandidateRecord;
const evidenceFor = (amps: number[]) => ({ source: 'manufacturer-metadata' as const, specs: [], mapped: { currentRatingAmps: amps } });

test('a verified manufacturer rating outranks a description that merely says the same', () => {
  const candidates = [row('d', 'DESC-1', 'MCCB 100A 3P'), row('v', 'VERIFIED-1', 'MCCB compact breaker')];
  const search = intent({ currentRatingAmps: 100, keywords: ['MCCB'] });
  const approved = { ...evidenceFor([100]), approvedKeys: ['currentRatingAmps' as const] };
  const ranked = scoreAndRankCatalogCandidates(candidates, search, { evidence: new Map([['v', approved]]) });
  assert.equal(ranked[0].id, 'v');
  assert.ok(ranked[0].matchReasons.some(reason => /manufacturer/i.test(reason)));
  assert.ok(ranked.find(item => item.id === 'd'));
});

test('an unapproved manufacturer rating ranks below a description that states it', () => {
  const candidates = [row('d', 'DESC-1', 'MCCB 100A 3P'), row('v', 'PENDING-1', 'MCCB compact breaker')];
  const ranked = scoreAndRankCatalogCandidates(candidates, intent({ currentRatingAmps: 100, keywords: ['MCCB'] }),
    { evidence: new Map([['v', evidenceFor([100])]]) });
  assert.deepEqual(ranked.map(item => [item.id, item.matchStatus]), [['d', 'confirmed'], ['v', 'review']]);
});

test('a description can never outrank or rescue a product the manufacturer contradicts', () => {
  const candidates = [row('liar', 'LIAR-1', 'MCCB 100A 3P'), row('ok', 'OK-1', 'MCCB 100A 3P')];
  const ranked = scoreAndRankCatalogCandidates(candidates, intent({ currentRatingAmps: 100, keywords: ['MCCB'] }),
    { evidence: new Map([['liar', evidenceFor([63])], ['ok', evidenceFor([100])]]) });
  assert.deepEqual(ranked.map(item => item.id), ['ok']);
});

test('an exact part number still outranks verified specifications', () => {
  const candidates = [row('exact', 'LC1D09M7', 'Contactor'), row('verified', 'OTHER-1', 'Breaker 100A')];
  const ranked = scoreAndRankCatalogCandidates(candidates, intent({ exactPartNumbers: ['LC1D09M7'], currentRatingAmps: 100 }),
    { evidence: new Map([['verified', evidenceFor([100])]]) });
  assert.equal(ranked[0].id, 'exact');
});

test('without any manufacturer metadata ranking is identical to the existing behaviour', () => {
  const candidates = [row('a', 'NSX100-1', 'MCCB 100A 3P 36kA'), row('b', 'NSX160-1', 'MCCB 160A 3P 36kA'), row('c', 'X', 'Contactor 9A')];
  const search = intent({ currentRatingAmps: 100, poles: '3P', keywords: ['MCCB'] });
  const without = scoreAndRankCatalogCandidates(candidates, search);
  assert.deepEqual(scoreAndRankCatalogCandidates(candidates, search, { evidence: new Map() }), without);
  assert.deepEqual(scoreAndRankCatalogCandidates(candidates, search, { evidence: new Map([['zzz', evidenceFor([5])]]) }), without);
});

/* ---------- Comparison ---------- */

test('comparison matches attributes by code and never claims compatibility', () => {
  const result = compareProducts([
    { id: '1', partNumber: 'A', attributes: [attr('F1', [100], 'A'), attr('F2', [3], null), attr('F3', ['IP20'], null)] },
    { id: '2', partNumber: 'B', attributes: [attr('F1', [63], 'A'), attr('F2', [3], null), attr('F4', [true], null)] },
  ]);
  const byCode = Object.fromEntries(result.rows.map(item => [item.code, item]));
  assert.equal(byCode.F1.status, 'different');
  assert.deepEqual(byCode.F1.values, ['100 A', '63 A']);
  assert.equal(byCode.F2.status, 'same');
  assert.equal(byCode.F3.status, 'partial');
  assert.equal(byCode.F4.values[0], null);
  assert.equal(result.rows[0].status, 'different');
  assert.doesNotMatch(JSON.stringify(result), /compatib|interchang|equivalen/i);
  const sameCodeOtherRelease = compareProducts([{ id: '1', partNumber: 'A', attributes: [attr('F1', [1], null, '9')] }, { id: '2', partNumber: 'B', attributes: [attr('F1', [1], null, '10')] }]);
  assert.equal(sameCodeOtherRelease.rows.length, 2);
});

/* ---------- Automation cross-check ---------- */

test('automation accessory pairs come from the existing rules without changing them', () => {
  const before = JSON.stringify(ACCESSORY_MAP);
  const pairs = automationAccessoryPairs([{ partNumber: 'NSX-A', productFrame: 'NSX100-250' }, { partNumber: 'NSX-B', productFrame: 'unknown-frame' }, { partNumber: null, productFrame: 'NSX100-250' }]);
  assert.deepEqual(pairs.map(pair => [pair.parent, pair.accessory]), [['NSX-A', 'LV429517'], ['NSX-A', 'LV429338T']]);
  assert.equal(JSON.stringify(ACCESSORY_MAP), before);
});

test('cross-check reports confirmed, not confirmed and manufacturer-only without editing anything', () => {
  const pairs = Object.freeze([Object.freeze({ parent: 'P', accessory: 'A1', rule: 'r1' }), Object.freeze({ parent: 'P', accessory: 'A2', rule: 'r2' })]);
  const relations = Object.freeze([
    Object.freeze({ parent: 'P', target: 'A1', kind: 'ACCESSORY' }), Object.freeze({ parent: 'P', target: 'A3', kind: 'REQUIRED' }),
    Object.freeze({ parent: 'P', target: 'A4', kind: 'SPARE_PART' }), Object.freeze({ parent: 'Q', target: 'A5', kind: 'ACCESSORY' }),
  ]);
  const rows = crossCheckAutomation(pairs, relations);
  assert.deepEqual(rows.map(item => [item.accessory, item.status]), [['A1', 'confirmed'], ['A2', 'not-confirmed'], ['A3', 'manufacturer-only']]);
  assert.doesNotMatch(JSON.stringify(rows), /compatib|incorrect|wrong/i);
});

test('the cross-check module only reads automation rules', () => {
  const source = fs.readFileSync(path.join(root, 'lib/automation-crosscheck.ts'), 'utf8');
  assert.doesNotMatch(source, /\.(create|update|upsert|delete|deleteMany|updateMany)\(/);
});

/* ---------- Reference detection and AI avoidance ---------- */

test('manufacturer references are found inside longer queries and ratings are not references', () => {
  assert.deepEqual(extractReferenceCandidates('price for lc1d09m7 and TPRST025, please'), ['LC1D09M7', 'TPRST025']);
  assert.deepEqual(extractReferenceCandidates('250A 3P MCCB 36kA'), []);
  assert.deepEqual(extractReferenceCandidates('contactor'), []);
  assert.equal(isReferenceOnlyQuery('price for lc1d09m7 and TPRST025', ['LC1D09M7', 'TPRST025']), false);
  assert.equal(isReferenceOnlyQuery('find LC1D09M7 and TPRST025 please', ['LC1D09M7', 'TPRST025']), true);
  assert.equal(isReferenceOnlyQuery('LC1D09M7 for a 400A feeder', ['LC1D09M7']), false);
  assert.equal(isReferenceOnlyQuery('anything', []), false);
});

test('prompt context is compact, flags conflicts and lifecycle, and never contains a price', () => {
  const line = promptLine({
    partNumber: 'NSX100F', brand: 'Schneider Electric', description: 'Compact MCCB 3P 100A',
    evidence: { source: 'manufacturer-metadata', mapped: {}, specs: [
      { key: 'currentRatingAmps', requested: 100, status: 'verified', manufacturerValues: [100], descriptionValue: 100, descriptionDisagrees: false },
      { key: 'poles', requested: 4, status: 'conflicting', manufacturerValues: [3], descriptionValue: null, descriptionDisagrees: false },
    ] },
    lifecycleNotice: { reference: 'NSX100F', replacements: ['NSX100H'] },
  });
  assert.match(line, /rating A 100 manufacturer data, mapping pending review/);
  assert.match(line, /poles 4 conflicting \(manufacturer 3\)/);
  assert.match(line, /DISCONTINUED; manufacturer replacement NSX100H/);
  assert.doesNotMatch(line, /\$|price|cost|unitPrice/i);
  assert.ok(line.length < 220);
  assert.match(promptLine({ partNumber: 'X', brand: null, description: 'd', lifecycleNotice: { reference: 'X', replacements: [] } }), /no replacement confirmed/);
});

test('retrieval, assistant, SLD and comparison code never read supplier prices', () => {
  for (const file of ['lib/catalog-retrieval.ts', 'lib/technical-evidence.ts', 'lib/catalogue-evidence-store.ts', 'lib/sld-extractor.ts', 'lib/ai-assistant.ts',
    'app/api/ai/assist/route.ts', 'app/api/catalog/intelligent-search/route.ts', 'app/api/catalog/technical-compare/route.ts', 'app/api/admin/catalogue/automation-crosscheck/route.ts']) {
    assert.doesNotMatch(fs.readFileSync(path.join(root, file), 'utf8'), /supplierPriceObservation|pricing-store|netAmount/, file);
  }
});

test('technical comparison and the cross-check route require a session or an administrator', async t => {
  const { POST } = await import('../../app/api/catalog/technical-compare/route');
  const session = t.mock.method(auth, 'getServerSession', async () => null);
  assert.equal((await POST(new Request('http://local/x', { method: 'POST', body: '{"ids":["a","b"]}' }))).status, 401);
  session.mock.mockImplementation(async () => ({ user: { id: 'u', role: 'ESTIMATOR' } }) as never);
  assert.equal((await POST(new Request('http://local/x', { method: 'POST', body: '{"ids":["a"]}' }))).status, 400);
  const cross = await import('../../app/api/admin/catalogue/automation-crosscheck/route');
  assert.equal((await cross.GET(new Request('http://local/x'))).status, 403);
});

test('values from a mapping still awaiting review are not presented as verified', () => {
  const line = promptLine({ partNumber: 'X1', brand: 'Schneider Electric', description: 'MCCB', evidence: { source: 'manufacturer-metadata', mapped: { currentRatingAmps: [100] },
    specs: evaluateSpecs({ currentRatingAmps: 100 }, { currentRatingAmps: [100] }, {}) } });
  assert.match(line, /rating A 100 manufacturer data, mapping pending review/);
  assert.doesNotMatch(line, /verified/);
});
