import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import type { Board, Item } from '@/context/QuoteContext';
import { buildDimensionBasisLines, buildDrawingTitleBlockMeta, generateTechnicalDrawingPdfBytes, renderBoardDrawingSvgString } from '@/lib/drawing-export';
import { buildVisualBoardModel } from '@/lib/visual-board-model';

const item = (id: string, name: string, description: string): Item => ({
  id, boardId: 'b', category: 'Switchboard', subcategory: 'Circuit Breakers > MCCB', name, description, quantity: 1, unitPrice: 1, labourHours: 1, cost: 1, notes: null, partNumber: name,
});
const board = (items: Item[]): Board => ({
  id: 'b', quoteId: 'q', name: 'MSB-1', type: 'Main Switchboard', order: 0, description: null, internalNotes: null, useCustomDescription: false,
  hideAutoDescription: false, customDescription: null, config: JSON.stringify({ enclosureType: 'Custom', tierCount: 2, boardWidth: 1600 }), items,
});
const items = [item('a', 'VER1', 'Feeder verified'), item('b', 'TXT1', 'Feeder 105 x 161 mm'), item('c', 'NONE1', 'Feeder plain')];
const model = buildVisualBoardModel(board(items), undefined, undefined, { componentDimensionsByPartNumber: {
  VER1: { widthMm: 105, heightMm: 161, depthMm: 86, provenance: 'manufacturer-etim', reviewStatus: 'pending', manufacturer: 'Schneider Electric' },
} });
const meta = buildDrawingTitleBlockMeta({ quoteNumber: 'Q-1', revision: 1, projectRef: 'P', boardName: 'MSB-1', drawingType: 'elevation' });

test('basis lines state provenance per device and every unresolved constraint', () => {
  const lines = buildDimensionBasisLines(model);
  const text = lines.join('\n');
  assert.match(text, /VER1.*105 × 161 × 86 mm.*ETIM 9, mapping pending Chadwick review/);
  assert.match(text, /TXT1.*105 × 161 × – mm.*description, indicative/);
  assert.match(text, /NONE1.*dimensions not stated/);
  assert.match(text, /installation clearances/i);
  assert.match(text, /column width is not stated/i);
  assert.doesNotMatch(text, /https?:|compliant|compliance|fabrication ready/i);
});

test('SVG and PDF elevation exports carry the basis and constraints and keep the not-for-fabrication notice', () => {
  const svg = renderBoardDrawingSvgString({ board: board(items), model, drawingType: 'elevation', meta });
  assert.match(svg, /DIMENSION BASIS AND UNRESOLVED PLACEMENT CONSTRAINTS/);
  assert.match(svg, /mapping pending Chadwick review/);
  assert.match(svg, /Not for fabrication/);
  assert.doesNotMatch(svg, /se\.com|schneider-electric\.com|Verified Dimensions/);
  const pdf = Buffer.from(generateTechnicalDrawingPdfBytes({ board: board(items), model, drawingType: 'elevation', meta, paperSize: 'a4' })).toString('latin1');
  assert.match(pdf, /DIMENSION BASIS/);
  assert.match(pdf, /mapping pending Chadwick review/);
  assert.match(pdf, /Not for fabrication/);
  assert.match(pdf, /\/Count 2\b/, 'the basis is a second vector page, so it stays legible when the drawing is a raster');
});

test('the single-line diagram export is unchanged by dimension data', () => {
  const svg = renderBoardDrawingSvgString({ board: board(items), model, drawingType: 'sld', meta });
  assert.doesNotMatch(svg, /DIMENSION BASIS/);
});

test('a long basis list is split across pages instead of being cut off', () => {
  const many = Array.from({ length: 60 }, (_, index) => item('m' + index, 'M' + index, 'Feeder plain'));
  const big = buildVisualBoardModel(board(many));
  const pdf = Buffer.from(generateTechnicalDrawingPdfBytes({ board: board(many), model: big, drawingType: 'elevation', meta, paperSize: 'a4' })).toString('latin1');
  for (const reference of ['M0', 'M59']) assert.ok(pdf.includes(reference), reference);
  assert.match(pdf, /\/Count [3-9]\b/);
});

test('tier occupancy states how much is backed by stated heights, and the screen shows the same lines as the export', () => {
  assert.match(buildDimensionBasisLines(model).join('\n'), /Tier \d: \d+\/6 slots; heights stated by manufacturer or description total 322 mm \(minimum: some heights not stated\); usable tier height not stated/);
  const view = readFileSync(__dirname + '/../../components/QuoteBuilder/NewWorkspace/BoardDrawingsView.tsx', 'utf8');
  assert.match(view, /buildDimensionBasisLines\(model\)/);
  assert.doesNotMatch(view, /Verified Width/, 'the configured board width is not a verified dimension');
});

test('the raster drawing placed on PDF page one does not include the basis panel', () => {
  const height = (source: ReturnType<typeof buildVisualBoardModel>, includeBasis: boolean) =>
    Number(/height="(\d+)"/.exec(renderBoardDrawingSvgString({ board: board(items), model: source, drawingType: 'elevation', meta, includeBasis }))![1]);
  const plain = buildVisualBoardModel(board(items));
  assert.equal(height(model, false), height(plain, false), 'manufacturer data does not shrink the drawing');
  assert.ok(height(model, true) > height(model, false), 'the standalone SVG keeps the panel');
  assert.match(readFileSync(__dirname + '/../../components/QuoteBuilder/NewWorkspace/BoardDrawingsView.tsx', 'utf8'), /includeBasis: false/);
});
