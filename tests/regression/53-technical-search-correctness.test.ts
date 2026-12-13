import { hybridSearch } from '../../lib/retrieval/hybrid';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  interpretCatalogSearchWithAi, mergeCatalogSearchIntents, parseCatalogQueryDeterministically as parse,
  scoreAndRankCatalogCandidates as rank, type CatalogCandidateRecord,
} from '@/lib/catalog-retrieval';
import { DEFAULT_AI_CONFIG } from '@/lib/ai-settings-service';
import { specVerdict } from '@/lib/retrieval/spec-filter';
import { extractSldRequirements } from '@/lib/sld-extractor';

// Synthetic products only. The wording styles follow the ones found in the real catalogue.
const row = (id: string, description: string, extra: Partial<CatalogCandidateRecord> = {}): CatalogCandidateRecord =>
  ({ id, partNumber: `SYN-${id}`, description, category: 'Switchboard', subcategory: 'Synthetic', brand: 'Fict', unitPrice: 1, labourHours: 0, ...extra });
const ids = (query: string, rows: CatalogCandidateRecord[]) => rank(rows, parse(query)).map(item => item.id).sort();
/** Result id to 'confirmed' or 'review'. */
const statuses = (query: string, rows: CatalogCandidateRecord[]) =>
  Object.fromEntries(rank(rows, parse(query)).map(item => [item.id, item.matchStatus]));

/* ---------- Trip curve ---------- */

test('a requested trip curve is read from the query, and residual type or trip codes are not curves', () => {
  for (const query of ['16A C curve MCB', 'MCB curve C 16A', '16A type C MCB', 'C16A MCB', 'MCB C16']) {
    assert.equal(parse(query).tripCurve, 'C', query);
  }
  assert.equal(parse('C16A MCB').currentRatingAmps, 16);
  assert.equal(parse('MCB C16').currentRatingAmps, 16);
  assert.equal(parse('63A 30mA type A RCD').tripCurve, null);
  assert.equal(parse('250A TM250D MCCB').tripCurve, null);
  assert.equal(parse('63A RCD type AC').currentKind, null, 'residual type AC is not an AC supply');
});

test('another trip curve is never an answer, and an unstated one needs review', () => {
  const rows = [row('c', 'Fict iC60N 1P C 16A MCB'), row('d', 'Fict iC60N 1P D 16A MCB'), row('silent', 'Fict MCB 1P 16A'), row('word', 'Fict MCB 1P 16A C Curve')];
  assert.deepEqual(statuses('16A 1P C curve MCB', rows), { c: 'confirmed', word: 'confirmed', silent: 'review' });
});

/* ---------- Voltage, coil voltage and AC/DC ---------- */

test('coil voltage and AC/DC are enforced on contactors', () => {
  const rows = [
    row('dc24', 'Fict 3P CTR 9A AC3 4KW 24VDC'), row('ac24', 'Fict 3P CTR 9A AC3 4KW 24VAC COIL'),
    row('ac240', 'Fict 3P CTR9A AC3 4KW1NO1NC240VAC SPRING'), row('silent', 'Fict contactor 3P 9A AC3'),
    row('range', 'Fict contactor 3P 9A AC3 24-60V AC/DC coil'),
  ];
  const query = '9A 3P contactor 24VDC coil';
  assert.equal(parse(query).coilVoltage, 24);
  assert.equal(parse(query).currentKind, 'DC');
  assert.equal(parse(query).ratedVoltage, null);
  assert.deepEqual(statuses(query, rows), { dc24: 'confirmed', range: 'confirmed', silent: 'review' });
  assert.equal(parse('24VDC contactor').coilVoltage, 24, 'a DC voltage on a contactor is its coil');
});

test('a bare or AC voltage on a contactor is not guessed to be the coil voltage', () => {
  const rows = [row('a', 'Fict 3P CTR 9A AC3 240VAC COIL'), row('b', 'Fict 3P CTR 9A AC3 24VAC COIL')];
  const intent = parse('9A contactor 415V');
  assert.equal(intent.coilVoltage, null);
  assert.equal(intent.ratedVoltage, null);
  assert.ok(intent.missingOrAmbiguous.some(note => /coil/i.test(note)));
  assert.deepEqual(statuses('9A contactor 415V', rows), { a: 'review', b: 'review' });
});

test('rated voltage excludes lower ratings and marks near or higher ratings for review', () => {
  const rows = [
    row('exact', 'Fict MCB 1P C 16A 415V'), row('pair', 'Fict MCB 1P C 16A 240/415V'), row('near', 'Fict MCB 1P C 16A 400V'),
    row('low', 'Fict MCB 1P C 16A 230V'), row('silent', 'Fict MCB 1P C 16A'),
  ];
  assert.equal(parse('16A MCB 415V').ratedVoltage, 415);
  assert.deepEqual(statuses('16A MCB 415V', rows), { exact: 'confirmed', pair: 'confirmed', near: 'review', silent: 'review' });
});

test('a DC request excludes AC-only devices and is not read as a part number', () => {
  const rows = [row('dc', 'Fict MCB 2P C 10A 500V-DC'), row('both', 'Fict NSX MCB 2P 10A AC-DC'), row('ac', 'Fict MCB 2P C 10A 415VAC'), row('silent', 'Fict MCB 2P C 10A')];
  assert.deepEqual(statuses('10A 2P DC MCB', rows), { dc: 'confirmed', both: 'confirmed', silent: 'review' });
  assert.deepEqual(parse('10A AC-DC MCB').exactPartNumbers, []);
});

/* ---------- Manufacturer ---------- */

test('another manufacturer is never an answer, but a distributor or unbranded row needs review', () => {
  const rows = [
    row('se', 'Fict MCB 1P 16A', { brand: 'Schneider Electric' }), row('abb', 'Fict MCB 1P 16A', { brand: 'ABB' }),
    row('dist', 'Fict MCB 1P 16A', { brand: 'NHP' }), row('none', 'Fict MCB 1P 16A', { brand: null }),
  ];
  assert.deepEqual(statuses('Schneider 16A MCB', rows), { se: 'confirmed', dist: 'review', none: 'review' });
});

/* ---------- Device form ---------- */

const mccbs = [
  row('full', 'Fict NSX250N 50kA AC 3P3D 250A TMD MCCB'),
  row('frame', 'Fict BASIC FRAME NSX250F 36kA AC 3P 250A'),
  row('bare', 'Fict 3P NSX250F WITHOUT TRIP UNIT 250A'),
  row('unit', 'Fict TRIP UNIT NSX250 AC 3P3D 250A TMD', { mccbRole: 'TRIP_UNIT' }),
  row('kit', 'Fict NSX250 250A MCCB assembly', { components: [{ partNumber: 'SYN-x', quantity: 1 }] }),
  row('handle', 'Fict direct rotary handle for NSX250 250A MCCB'),
  row('shunt', 'Fict shunt trip MX 24VDC for NSX250 MCCB 250A'),
  row('shield', 'Fict terminal shield NSX250 250A 3P'),
  row('aux', 'Fict auxiliary contact NSX250 MCCB'),
];

test('accessories never appear as devices, while frames, trip units and assemblies are review candidates', () => {
  assert.deepEqual(statuses('250A MCCB', mccbs), { full: 'confirmed', frame: 'review', bare: 'review', unit: 'review', kit: 'review' });
  const [first, ...rest] = rank(mccbs, parse('250A MCCB'));
  assert.equal(first.id, 'full');
  assert.ok(rest.find(item => item.id === 'unit')!.matchReasons.some(reason => /trip unit only/i.test(reason)));
  assert.ok(rest.find(item => item.id === 'frame')!.matchReasons.some(reason => /frame only/i.test(reason)));
});

test('accessories, frames and trip units are found when asked for', () => {
  assert.deepEqual(ids('250A NSX250 rotary handle', mccbs), ['handle']);
  assert.deepEqual(ids('NSX250 shunt trip', mccbs), ['shunt']);
  assert.deepEqual(ids('250A NSX250 base frame', mccbs), ['bare', 'frame']);
  assert.deepEqual(ids('250A trip unit', mccbs), ['unit']);
  assert.equal(rank(mccbs, parse('SYN-shield'))[0].id, 'shield');
});

test('a contactor with a coil or auxiliary wording is a device, a spare coil is not', () => {
  const rows = [row('ctr', 'Fict contactor 3P 9A AC3 1NC AUX 24VDC COIL'), row('coil', 'Fict COIL FOR D09-D38 24VDC contactor 9A')];
  assert.deepEqual(ids('9A contactor 24VDC coil', rows), ['ctr']);
  assert.deepEqual(ids('contactor coil for D09 24VDC', rows), ['coil']);
  assert.deepEqual(ids('9A isolator', [row('i', 'Fict isolator 9A with padlockable cover'), row('p', 'Fict padlocking device isolator 9A')]), ['i']);
});

/* ---------- Which current ---------- */

test('frame current and trip current are different requirements', () => {
  const rows = [row('a', 'Fict NSX400F 36kA AC 3P 250A TMD MCCB'), row('b', 'Fict NSX250N AC 3P3D 250A TMD MCCB'), row('c', 'Fict NSX400F AC 3P 400A TMD MCCB')];
  const intent = parse('400AF 250AT MCCB');
  assert.equal(intent.frameCurrentAmps, 400);
  assert.equal(intent.currentRatingAmps, 250);
  assert.deepEqual(ids('400AF 250AT MCCB', rows), ['a']);
  assert.equal(parse('400A frame MCCB').frameCurrentAmps, 400);
  assert.equal(parse('400A frame MCCB').currentRatingAmps, null);
  assert.deepEqual(ids('400A frame MCCB', rows), ['a', 'c']);
});

test('a frame size alone does not confirm a trip current', () => {
  assert.deepEqual(statuses('250A MCCB', [row('n', 'Fict NSX250F 36kA MCCB 3P'), row('a', 'Fict MCCB 250A 3P')]), { n: 'review', a: 'confirmed' });
});

test('an adjustable range covers a current without confirming it', () => {
  const rows = [row('in', 'Fict overload relay 17-23A'), row('out', 'Fict overload relay 2.5-4.0A'), row('fixed', 'Fict motor breaker 20A')];
  assert.deepEqual(statuses('20A motor breaker', rows), { in: 'review', fixed: 'confirmed' });
  assert.deepEqual(parse('17-23A overload relay').currentRange, { min: 17, max: 23 });
  assert.equal(parse('17-23A overload relay').currentRatingAmps, null);
  assert.deepEqual(statuses('17-23A overload relay', rows), { in: 'confirmed', fixed: 'review' });
});

test('contactor duty ratings are kept apart', () => {
  const rows = [row('ac3', 'Fict 3P CTR 32A AC3 15KW'), row('ac1', 'Fict 4P CONT 32A AC-1'), row('both', 'Fict contactor 18A AC3 32A AC1')];
  assert.equal(parse('32A AC3 contactor').utilisation, 'AC3');
  assert.deepEqual(statuses('32A AC3 contactor', rows), { ac3: 'confirmed', ac1: 'review' });
  assert.deepEqual(statuses('32A contactor', rows), { ac3: 'confirmed', ac1: 'review', both: 'review' });
  assert.deepEqual(statuses('32A AC1 contactor', rows), { ac1: 'confirmed', both: 'confirmed', ac3: 'review' });
});

test('short contactor and MCB wording found in catalogues is read', () => {
  const [ctr] = rank([row('t', 'Fict TeSys3PCTR38A AC3 18.5KW 24VDC')], parse('38A 3P contactor 24VDC'));
  assert.equal(ctr?.matchStatus, 'confirmed');
  const [mcb] = rank([row('m', 'Fict C120N MCB 1P C 63A 10000A 415V')], parse('63A 1P 10kA MCB'));
  assert.equal(mcb?.matchStatus, 'confirmed');
});

/* ---------- Ambiguity, exact references and consistency ---------- */

test('two ratings or pole counts in one request are not guessed between', () => {
  const intent = parse('MCCB 100A or 160A 3P/4P');
  assert.equal(intent.currentRatingAmps, null);
  assert.equal(intent.poles, null);
  assert.equal(intent.missingOrAmbiguous.filter(note => /more than one/i.test(note)).length, 2);
  assert.deepEqual(statuses('MCCB 100A or 160A', [row('a', 'Fict MCCB 100A 3P')]), { a: 'review' });
});

test('an exact part number is returned with every mismatch said first', () => {
  const [result] = rank([row('x', 'Fict ABB handle 2P 24VAC', { brand: 'ABB', partNumber: 'SYN-X100' })], parse('SYN-X100 Schneider 3P contactor 24VDC'));
  assert.equal(result.id, 'x');
  assert.equal(result.matchStatus, 'review');
  assert.match(result.matchReasons[0], /exact sku/i);
  assert.match(result.matchReasons[1], /^Differs from request: .*poles/);
  assert.match(result.matchReasons[1], /manufacturer/);
});

test('refinements keep the new requirements, and the AI interpreter cannot drop them', async () => {
  const merged = mergeCatalogSearchIntents(parse('Schneider 16A C curve MCB 415V'), parse('make it 20A'), 'make it 20A');
  assert.deepEqual([merged.tripCurve, merged.ratedVoltage, merged.currentRatingAmps], ['C', 415, 20]);

  const reply = { exactPartNumbers: [], productType: 'MCCB', brand: null, currentRatingAmps: 400, poles: null, breakingCapacityKa: null, tripUnitType: null, meterType: null, compositeOnly: false, keywords: [], missingOrAmbiguous: [] };
  const ai = await interpretCatalogSearchWithAi({
    query: '400AF 250AT DC MCCB', config: DEFAULT_AI_CONFIG, apiKey: 'test-key',
    fetchImpl: (async () => new Response(JSON.stringify({ id: 'r', status: 'completed', output_text: JSON.stringify(reply), usage: {} }), { status: 200 })) as typeof fetch,
  });
  assert.equal(ai.mode, 'ai');
  assert.deepEqual([ai.intent.frameCurrentAmps, ai.intent.currentRatingAmps, ai.intent.currentKind], [400, 250, 'DC']);
});

test('the hybrid layer judges the new requirements the same way', () => {
  const requested = parse('16A C curve MCB 415V');
  assert.equal(specVerdict({ description: 'Fict MCB C 16A 415V' }, requested), 'match');
  assert.equal(specVerdict({ description: 'Fict MCB D 16A 415V' }, requested), 'conflict');
  assert.equal(specVerdict({ description: 'Fict MCB 16A' }, requested), 'unstated');
});

/* ---------- The three consumers ---------- */

test('SLD matching searches with every specification the drawing gave for a device', async () => {
  const device = (searchQuery: string, extra: Record<string, unknown>) => ({
    role: 'outgoing_feeder', label: 'F1', deviceType: 'MCCB', ratingAmps: 250, poles: '3P', breakingCapacityKa: 36, tripUnit: null,
    quantity: 1, quantityStatus: 'explicit', brand: 'Schneider', specifiedPartNumber: null, status: 'explicit', sourcePage: 1, evidence: null, searchQuery, ...extra,
  });
  const reply = { boards: [{ boardKey: 'B', boardName: 'B', devices: [
    device('MCCB', { tripUnit: 'ELECT' }),
    device('250A 4P MCCB', {}),
    device('shunt trip 24VDC', { role: 'accessory', deviceType: 'Shunt trip', ratingAmps: null, poles: null, breakingCapacityKa: null, brand: null }),
  ] }] };
  const searched: string[] = [];
  await extractSldRequirements({
    quoteId: 'q', boardId: 'b', filename: 'a.pdf', mimeType: 'application/pdf', buffer: Buffer.from('x'), skipCache: true, apiKey: 'test-key',
    config: { ...DEFAULT_AI_CONFIG, enabled: true, enableSldExtraction: true },
    catalogMatcher: async query => { searched.push(query); return []; },
    fetchImpl: (async () => new Response(JSON.stringify({ id: 'r', status: 'completed', output_text: JSON.stringify(reply), usage: {} }), { status: 200 })) as typeof fetch,
  });
  const [bare, own, accessory] = searched.map(query => parse(query));
  assert.deepEqual([bare.currentRatingAmps, bare.poles, bare.breakingCapacityKa, bare.brand], [250, '3P', 36, 'Schneider Electric']);
  assert.deepEqual([own.currentRatingAmps, own.poles, own.breakingCapacityKa], [250, '4P', 36], 'wording already in the query is kept');
  assert.equal(accessory.form, 'accessory');
  assert.equal(bare.tripUnitType, 'ELECT');
});

test('every screen that offers a product says when it needs review', () => {
  const source = (name: string) => fs.readFileSync(path.join(process.cwd(), 'components', 'QuoteBuilder', 'NewWorkspace', name), 'utf8');
  for (const name of ['SmartCatalogDrawer.tsx', 'AiAssistantDrawer.tsx', 'SldExtractionReviewCard.tsx']) {
    assert.match(source(name), /matchStatus === 'review'/, name);
  }
});

/* ---------- Cases found by running real catalogue wording ---------- */

test('without a recognised device type, a rating alone does not confirm a product', () => {
  const rows = [row('r', 'Fict overload relay 20A'), row('s', 'Fict socket outlet 20A')];
  assert.deepEqual(statuses('20A overload relay', rows), { r: 'confirmed', s: 'review' });
});

test('a frame named in the request is a requirement, including for frames and accessories', () => {
  const rows = [row('f1', 'Fict BASIC FRAME NSX100F 36kA AC 3P 100A'), row('f2', 'Fict BASIC FRAME NSX250F 36kA AC 3P 250A')];
  assert.deepEqual(statuses('NSX250 base frame', rows), { f2: 'confirmed' });
  const handles = [row('yes', 'Fict rotary handle NSX100-250'), row('no', 'Fict rotary handle NSX400-630'), row('bare', 'Fict rotary handle NSX ext 400-630'), row('silent', 'Fict rotary handle NSX universal')];
  assert.deepEqual(statuses('NSX160 rotary handle', handles), { yes: 'confirmed', silent: 'review' });
});

test('shunt, undervoltage and closing releases are not interchangeable', () => {
  const rows = [
    row('mx', 'Fict shunt trip MX 24 V DC and AC 50 and 60Hz'), row('mn', 'Fict MN 24 VDC undervoltage release'),
    row('xf', 'Fict closing coil XF 24 V DC and AC 50 and 60Hz'), row('hz', 'Fict MX 24V 50/60HZ SHUNT RELEASE'),
  ];
  assert.deepEqual(statuses('shunt trip 24VDC', rows), { mx: 'confirmed' });
  assert.deepEqual(ids('undervoltage release 24VDC', rows), ['mn']);
});

test('punctuation, G trip codes, plural accessories and Vigi wording are read correctly', () => {
  assert.deepEqual(statuses('63A isolator', [row('d', 'Fict MAIN SWITCH.DISCON.63A')]), { d: 'confirmed' });
  assert.deepEqual(ids('250A electronic trip unit', [row('g', 'Fict 3P3D TM125G DC TRIP UNIT NSX100-250')]), []);
  const acb = [row('ad', 'Fict 4P VERTICAL CONNECTION ADAPTERS 2000A ACB'), row('kit', 'Fict 3P 2000A ACB INS CON KIT'), row('v', 'Fict Vigi 4P 2000A block for ACB'), row('a', 'Fict ACB 4P 2000A')];
  assert.deepEqual(ids('2000A 4P ACB', acb), ['a']);
  assert.deepEqual(statuses('40A RCBO', [row('r', 'Fict iDPN N Vigi 1PN C 40A 30mA RCBO'), row('b', 'Fict Vigi block RCBO 40A add-on')]), { r: 'confirmed' });
});

test('confirmed matches are listed before candidates that need review', () => {
  const results = rank([row('s', 'Fict socket outlet 20A'), row('r', 'Fict thermal overload relay 20A')], parse('20A overload relay'));
  assert.deepEqual(results.map(item => [item.id, item.matchStatus]), [['r', 'confirmed'], ['s', 'review']]);
  const ranged = rank([row('s', 'Fict socket outlet 20A'), row('o', 'Fict thermal overload relay 17-23A')], parse('20A overload relay'));
  assert.equal(ranged[0].id, 'o', 'a setting range that covers the current outranks an unrelated fixed rating');
});

test('an unapproved manufacturer mapping never lowers the status of wording that already states the value', () => {
  const mapping = new Map([['linked', { source: 'manufacturer-metadata' as const, specs: [], mapped: { currentRatingAmps: [250] } }]]);
  const rows = [row('plain', 'Fict MCCB 250A 3P'), row('linked', 'Fict MCCB 250A 3P'), row('silent', 'Fict MCCB 3P')];
  mapping.set('silent', mapping.get('linked')!);
  const results = rank(rows, parse('250A MCCB'), { evidence: mapping });
  assert.deepEqual(Object.fromEntries(results.map(item => [item.id, item.matchStatus])), { plain: 'confirmed', linked: 'confirmed', silent: 'review' });
});

test('every review candidate, unapproved ones included, follows the confirmed matches and says why', () => {
  const evidence = new Map([['pending', { source: 'manufacturer-metadata' as const, specs: [], mapped: { currentRatingAmps: [250], poles: [3], breakingCapacityKa: [36] } }]]);
  const rows = [
    row('pending', 'Fict MCCB'), row('confirmed', 'Fict MCCB 250A 3P 36kA'), row('unit', 'Fict TRIP UNIT NSX250 250A 3P 36kA'),
    row('silent', 'Fict MCCB 250A 3P'), row('exact', 'Fict MCCB 160A 3P 36kA'),
  ];
  const results = rank(rows, parse('SYN-exact 250A 3P 36kA MCCB'), { evidence });
  const listed = rank(rows.slice(0, 4), parse('250A 3P 36kA MCCB'), { evidence });
  for (const list of [results.slice(1), listed]) {
    const order = list.map(item => item.matchStatus);
    assert.deepEqual(order, [...order].sort((a, b) => Number(a === 'review') - Number(b === 'review')), list.map(item => item.id).join());
  }
  for (const item of [...results, ...listed].filter(entry => entry.matchStatus === 'review')) {
    assert.ok(item.matchReasons.some(reason => /^(Differs|Not stated|Review|Manufacturer and)/.test(reason)), item.id);
  }
});

test('a bare rating with no device or wording does not confirm anything', () => {
  assert.deepEqual(statuses('400A', [row('a', 'Fict MCCB 400A'), row('b', 'Fict isolator 400A')]), { a: 'review', b: 'review' });
});

test('a paired trip unit names the base the pairing rule adds instead of asking for a frame', () => {
  const [unit] = rank([row('u', 'Fict TRIP UNIT NSX250 250A')], parse('250A MCCB'), { mccbPairingMap: { 'SYN-u': 'SYN-BASE' } });
  assert.equal(unit.matchStatus, 'review');
  const reasons = unit.matchReasons.join(' | ');
  assert.match(reasons, /trip unit only, its base SYN-BASE is added by the pairing rule/);
  assert.doesNotMatch(reasons, /needs a breaker frame/);
});

test('the hybrid layer also lists confirmed matches before unapproved ones', async () => {
  const evidence = new Map([['pending', { source: 'manufacturer-metadata' as const, specs: [], mapped: { currentRatingAmps: [250] } }]]);
  const intent = parse('250A MCCB');
  const lexical = rank([row('pending', 'Fict MCCB')], intent, { evidence });
  const semantic = { available: async () => true, nearest: async () => [row('stated', 'Fict MCCB 250A')] };
  const outcome = await hybridSearch({ query: '250A MCCB', intent, lexical, limit: 5, semantic });
  assert.deepEqual(outcome.results.map(item => item.id), ['stated', 'pending']);
});
