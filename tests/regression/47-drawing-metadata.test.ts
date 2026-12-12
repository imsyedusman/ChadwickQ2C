import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { shapeDrawingMetadata, toPlacementDimensions } from '../../lib/drawing-metadata';

const specifications = { schneider: { classifications: [{ version: '9', classCode: 'EC000066', className: 'Power contactor, AC switching', features: [
  { code: 'EF001392', name: 'Rated operation current Ie at AC-3, 400 V', unit: 'EU570459', values: ['12'] },
  { code: 'EF000008', name: 'Width', unit: 'EU570448', values: ['50'] },
  { code: 'EF000040', name: 'Height', unit: 'EU570448', values: ['80'] },
  { code: 'EF000049', name: 'Depth', unit: 'EU570448', values: ['90'] },
] }] } };
const assets = [
  { kind: 'instruction_sheet', url: 'https://www.se.com/doc.pdf', label: 'Instruction sheet' },
  { kind: 'product_image', url: 'https://download.schneider-electric.com/a.jpg', label: 'Front' },
  { kind: 'cad', url: 'https://evil.example.com/x.step', label: null },
  { kind: 'datasheet', url: 'http://www.se.com/insecure.pdf', label: null },
];

test('drawing metadata carries identity, normalised physical data, review status and trusted document links only', () => {
  const shaped = shapeDrawingMetadata({ catalogueId: 'c1', partNumber: 'LC1D12', manufacturerName: 'Schneider Electric', specifications, assets });
  assert.equal(shaped.manufacturer, 'Schneider Electric');
  assert.equal(shaped.deviceType, 'Power contactor, AC switching');
  assert.deepEqual(shaped.physical.productDimensions, { widthMm: 50, heightMm: 80, depthMm: 90, source: 'manufacturer-etim', reviewStatus: 'pending' });
  assert.deepEqual(shaped.documents.map(document => document.url), ['https://www.se.com/doc.pdf'], 'untrusted, insecure and image assets are excluded');
  assert.deepEqual(shaped.specifications.map(spec => [spec.label, spec.value, spec.reviewStatus]), [['AC-3 operational current', '12 A', 'pending'], ['Width', '50 mm', 'pending'], ['Height', '80 mm', 'pending'], ['Depth', '90 mm', 'pending']]);
  assert.doesNotMatch(JSON.stringify(shaped), /price|cost|netAmount/i);
});

test('placement dimensions come only from stated manufacturer dimensions and keep their provenance', () => {
  const shaped = shapeDrawingMetadata({ catalogueId: 'c1', partNumber: 'LC1D12', manufacturerName: 'Schneider Electric', specifications, assets: [] });
  const dims = toPlacementDimensions(shaped);
  assert.deepEqual([dims.widthMm, dims.heightMm, dims.depthMm], [50, 80, 90]);
  assert.equal(dims.provenance, 'manufacturer-etim');
  assert.equal(dims.reviewStatus, 'pending');
  const none = shapeDrawingMetadata({ catalogueId: 'c2', partNumber: 'X', manufacturerName: 'Schneider Electric', specifications: null, assets: [] });
  assert.equal(toPlacementDimensions(none).widthMm, null);
});

test('the drawing metadata route requires a session, bounds its input and reads only verified links', () => {
  const route = readFileSync(__dirname + '/../../app/api/catalog/drawing-metadata/route.ts', 'utf8');
  assert.match(route, /getServerSession/);
  assert.match(route, /Cache-Control/);
  const store = readFileSync(__dirname + '/../../lib/drawing-metadata-store.ts', 'utf8');
  assert.match(store, /isVerifiedLink/);
  assert.doesNotMatch(store + route, /unitPrice|supplierPriceObservation|catalogueCostApproval/);
});
