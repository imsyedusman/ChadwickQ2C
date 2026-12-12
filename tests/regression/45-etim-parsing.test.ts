import assert from 'node:assert/strict';
import test from 'node:test';
import { parseCatalogue } from '../../lib/suppliers/schneider-response';

const product = (overrides: Record<string, unknown> = {}) => ({
  identifiers: { manufacturerPID: 'REF1' }, manufacturer: { name: 'Schneider Electric' }, descriptions: [],
  etim: [{
    version: '9', class: 'EC000042', className: [{ lang: 'fra', value: 'Disjoncteur' }, { lang: 'eng', value: 'Miniature circuit breaker (MCB)' }],
    features: [
      { id: 'EF000227', unit: 'EU570459', value: ['63'], names: [{ lang: 'fra', name: 'Courant', unitName: 'Ampere FR' }, { lang: 'eng', name: 'Rated current', unitName: 'Ampere' }] },
      { id: 'EF000187', value: ['EV000460'], names: [{ lang: 'eng', name: 'Voltage type', valueName: 'AC' }] },
    ],
  }],
  ...overrides,
});

test('a relationship without a type is dropped instead of rejecting the product or inventing a kind', () => {
  const [parsed] = parseCatalogue({ products: [product({ references: [
    { qty: 1, productReference: 'NOTYPE', description: [] },
    { type: 'accessories', qty: 2, productReference: 'ACC1', description: [] },
  ] })] }, ['REF1']);
  assert.deepEqual(parsed.relationships.map(entry => [entry.kind, entry.targetReference]), [['accessories', 'ACC1']]);
});

test('English feature, unit and value names and the class name are retained', () => {
  const [parsed] = parseCatalogue({ products: [product()] }, ['REF1']);
  const [classification] = parsed.etim;
  assert.equal(classification.className, 'Miniature circuit breaker (MCB)');
  assert.deepEqual(classification.features[0], { code: 'EF000227', name: 'Rated current', unit: 'EU570459', unitName: 'Ampere', valueNames: [], values: ['63'] });
  assert.deepEqual(classification.features[1].valueNames, ['AC']);
});
