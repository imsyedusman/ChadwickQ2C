import assert from 'node:assert/strict';
import test from 'node:test';
import {
  mergeCatalogSearchIntents, parseCatalogQueryDeterministically as parse, scoreAndRankCatalogCandidates as rank,
  type CatalogCandidateRecord,
} from '@/lib/catalog-retrieval';
import { hybridSearch, type SemanticSource } from '@/lib/retrieval/hybrid';
import { checkConstraints } from '@/lib/product-constraints';
import type { ProductEvidence } from '@/lib/technical-evidence';

// Synthetic products only.
const row = (id: string, description: string): CatalogCandidateRecord => ({ id, partNumber: `SYN-${id}`, description, category: 'Switchboard', subcategory: 'Synthetic', brand: 'Fict', unitPrice: 1, labourHours: 0 });
const ids = (query: string, rows: CatalogCandidateRecord[]) => rank(rows, parse(query)).map(item => item.id).sort();
const devices = [
  row('rccb', 'Fict RCCB 4P 63A 30mA'), row('rcd', 'Fict RCD 4P 63A 30mA'), row('rcbo', 'Fict RCBO 4P 63A C 30mA 6kA'),
  row('mcb', 'Fict MCB 4P 63A 6kA'), row('plain', 'Fict C60 4P 63A C'), row('socket', 'Fict SOCK SWT RCD 4P 63A 30mA'),
  row('relay', 'Fict earthleakage relay 63A 4P'), row('toroid', 'Fict toroid for residual current protection 63A 4P'),
];

test('RCD and RCBO wording are read as different devices', () => {
  const expected: [string, string | null][] = [
    ['63A 4P RCD 30mA', 'RCD'], ['RCCB 40A', 'RCD'], ['residual current device 63A', 'RCD'], ['63A RCBO', 'RCBO'],
    ['earth leakage breaker with overload protection', 'RCBO'], ['MCB with earth leakage 32A', 'RCBO'],
    ['MCCB 250A with earth leakage', 'MCCB'], ['earth leakage relay', null], ['RCD socket outlet', null],
  ];
  for (const [query, device] of expected) assert.equal(parse(query).productType, device, query);
  assert.equal(parse('63A RCD 30 mA').sensitivityMa, 30);
  assert.equal(parse('63A RCD').sensitivityMa, null);
  assert.equal(mergeCatalogSearchIntents(parse('40A 30mA RCD'), parse('make it 4 pole'), 'make it 4 pole').sensitivityMa, 30);
});

test('an RCD request returns only residual-current breakers, and an RCBO request only RCBOs', () => {
  assert.deepEqual(ids('63A 4P RCD', devices), ['rccb', 'rcd']);
  assert.deepEqual(ids('63A 4P RCBO', devices), ['rcbo']);
});

test('no result anywhere in the list states a value other than the one requested', () => {
  const rows = [
    row('ok', 'Fict RCCB 4P 63A 30mA'), row('amps', 'Fict RCCB 4P 40A 30mA'), row('poles', 'Fict RCCB 2P 63A 30mA'),
    row('ma', 'Fict RCCB 4P 63A 300mA'), row('nostate', 'Fict RCCB 63A'),
  ];
  const results = rank(rows, parse('63A 4P 30mA RCD'));
  assert.deepEqual(results.map(item => item.id), ['ok', 'nostate'], 'a product silent about a value stays, after full matches');
  assert.deepEqual(results[1].constraints?.filter(check => check.status === 'missing').map(check => check.key), ['poles', 'sensitivityMa']);
  assert.deepEqual(ids('36kA 250A MCCB', [row('a', 'Fict MCCB 250A 36kA'), row('b', 'Fict MCCB 250A 50kA'), row('c', 'Fict NSX250 MCCB 160A 36kA')]), ['a']);
  assert.deepEqual(ids('250A 3P electronic MCCB', [row('e', 'Fict MCCB 250A 3P Micrologic'), { ...row('t', 'Fict MCCB 250A 3P'), subcategory: 'Synthetic > TM' }]), ['e']);
  assert.deepEqual(ids('400A current transformer', [row('ct', 'Fict current transformer 400/5A')]), ['ct']);
});

test('exact part number lookup still returns a product that breaks a stated requirement, and says so', () => {
  const rows = [row('rccb', 'Fict RCCB 4P 63A 30mA'), row('two', 'Fict RCBO 2P 40A 30mA')];
  const results = rank(rows, parse('SYN-two 4P 63A RCD'));
  assert.equal(results[0].id, 'two');
  assert.deepEqual(results[0].constraints?.filter(check => check.status === 'conflicting').map(check => check.key), ['productType', 'currentRatingAmps', 'poles']);
});

test('missing, inferred, pending-review and contradictory specifications are told apart', () => {
  const evidence = (mapped: ProductEvidence['mapped'], approvedKeys?: ProductEvidence['approvedKeys']): ProductEvidence => ({ source: 'manufacturer-metadata', specs: [], mapped, ...(approvedKeys ? { approvedKeys } : {}) });
  const rows = [row('inf', 'Fict MCB 63A'), row('pend', 'Fict MCB'), row('appr', 'Fict MCB'), row('contra', 'Fict MCB 40A'), row('miss', 'Fict MCB C curve')];
  const results = rank(rows, parse('63A MCB'), { evidence: new Map([
    ['pend', evidence({ currentRatingAmps: [63] })], ['appr', evidence({ currentRatingAmps: [63] }, ['currentRatingAmps'])], ['contra', evidence({ currentRatingAmps: [63] })],
  ]) });
  const status = Object.fromEntries(results.map(item => [item.id, item.constraints?.find(check => check.key === 'currentRatingAmps')?.status]));
  assert.deepEqual(status, { inf: 'inferred', pend: 'pending-review', appr: 'verified', contra: 'contradictory', miss: 'missing' });
  assert.deepEqual(results.slice(-3).map(item => item.id).sort(), ['contra', 'miss', 'pend'], 'unsettled and unapproved products rank last');
});

test('hybrid search ranks full matches first and similarity cannot admit a different device or sensitivity', async () => {
  const semantic: SemanticSource<CatalogCandidateRecord> = { available: async () => true, nearest: async () => [
    row('rcbo', 'Fict RCBO 4P 63A 30mA'), row('wrongma', 'Fict RCCB 4P 63A 300mA'), row('good', 'Fict RCCB 4P 63A 30mA'),
  ] };
  const query = '63A 4P 30mA residual current device';
  const outcome = await hybridSearch({ query, intent: parse(query), lexical: [row('silent', 'Fict RCCB 63A')], limit: 5, semantic });
  assert.deepEqual(outcome.results.map(item => item.id), ['good', 'silent']);
});

test('a frame range covers every size it names, and neutral-pole wording counts both ways', () => {
  assert.deepEqual(ids('250A MCCB rotary handle', [row('range', 'Fict rotary handle for NSX100-250 MCCB'), row('small', 'Fict handle for NSX100/160 MCCB')]), ['range']);
  for (const poles of ['1P', '2P']) assert.deepEqual(ids(`${poles} 10A RCBO`, [row('pn', 'Fict RCBO 1PPNS 10A C 30mA')]), ['pn']);
});

test('accessories that only name an RCBO are not RCBOs, and can still be searched for', () => {
  const rows = [row('real', 'Fict RCBO 1PN 63A'), row('lock', 'Fict RCBO, Padlock device, 63A'), row('sensor', 'Fict PowerTag 63A 1PN RCBO')];
  assert.deepEqual(ids('63A RCBO', rows), ['real']);
  assert.equal(parse('RCBO padlock device').productType, null);
});

test('anything unsettled or different is said in the match reasons', () => {
  const [silent] = rank([row('s', 'Fict RCCB 63A')], parse('63A 4P RCD'));
  assert.ok(silent.matchReasons.includes('Not stated: poles'));
  const [other] = rank([row('oth', 'Fict RCCB 2P 63A')], parse('SYN-oth 4P RCD'));
  assert.ok(other.matchReasons.includes('Differs from request: poles'));
  const [contra] = rank([row('c', 'Fict MCB 40A')], parse('63A MCB'), { evidence: new Map([['c', { source: 'manufacturer-metadata' as const, specs: [], mapped: { currentRatingAmps: [63] } }]]) });
  assert.ok(contra.matchReasons.includes('Manufacturer and description disagree: current rating'));
});

test('the preselection pass never lets conflicting products crowd out ones that can still be answers', () => {
  const rows = [
    ...Array.from({ length: 5 }, (_, i) => row(`wrong${i}`, 'Fict MCCB 250A 3P 50kA')),
    row('silent', 'Fict MCCB 250A 3P'), row('full', 'Fict MCCB 250A 3P 36kA'),
  ];
  const slice = rank(rows, parse('250A 3P 36kA MCCB'), { enforce: false, limit: 3 }).map(item => item.id);
  assert.deepEqual(slice.slice(0, 2), ['full', 'silent']);
  assert.match(slice[2], /^wrong/, 'spare places still go to conflicting rows, which manufacturer data may overrule');
});

test('a maker or wording containing "electric" says nothing about the trip technology', () => {
  const rows = [row('tm', 'Fict Electric MCCB 250A 3P TM250D'), row('el', 'Fict electrical MCCB 250A 3P Micrologic')];
  assert.deepEqual(ids('250A 3P thermal magnetic MCCB', rows), ['tm']);
  assert.deepEqual(ids('250A 3P electronic MCCB', rows), ['el']);
});

// Each of these paraphrases a wording style that was wrongly removed from, or misread in, real catalogue results.
test('residual current in amps, curve-prefixed ratings and decimals are read correctly', () => {
  const rcbo = [row('a', 'Fict RCBO 2P 0.03A A C25A 220V')];
  assert.deepEqual(rank(rcbo, parse('25A 30mA RCBO'))[0]?.constraints?.map(check => check.status), ['inferred', 'inferred', 'inferred']);
  assert.deepEqual(ids('6A fuse', [row('f', 'Fict fuse 6.3 A')]), []);
});

test('a trip unit version such as ML2.0A is not a current rating', () => {
  const [result] = rank([row('t', 'Fict NS 630 MCCB Electronic ML2.0A')], parse('630A electronic MCCB'));
  assert.ok(result?.matchReasons.includes('Not stated: current rating'));
});

test('switch-disconnector wording counts as an isolator, and 3P3D states three poles', () => {
  assert.deepEqual(ids('100A 4P isolator', [row('na', 'Fict SWITCH NSXm100NA AC 4P 100A'), row('ins', 'Fict INS100 4P 100A'), row('cb', 'Fict BREAKER NSX100N 4P 100A')]), ['ins', 'na']);
  const [trip] = rank([row('p', 'Fict MCCB 250A 3P3D')], parse('250A 3P MCCB'));
  assert.equal(trip.constraints?.find(check => check.key === 'poles')?.status, 'inferred');
});

test('trip unit searches enforce the rating too', () => {
  const units = [row('yes', 'Fict TRIP UNIT NSX 250/250 electronic'), row('no', 'Fict TRIP UNIT NSX 100/100 electronic')];
  assert.deepEqual(ids('250A trip unit', units), ['yes']);
});

test('in trip unit wording "NSX rating/frame", only the first number is the rating', () => {
  const amps = (description: string, wanted: number) => checkConstraints({ description }, { productType: null, currentRatingAmps: wanted, poles: null, breakingCapacityKa: null })[0].status;
  assert.equal(amps('Fict NSX  63/100  TM', 63), 'inferred');
  assert.equal(amps('Fict NSX  63/100  TM', 100), 'conflicting');
  assert.equal(amps('Fict TRIP UNIT NSX 200/250 Electronic', 250), 'conflicting');
  assert.equal(amps('Fict handle for NSX100/250', 250), 'inferred', 'without trip wording it is still a frame range');
});
