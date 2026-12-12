import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ManufacturerDataPanel } from '@/components/QuoteBuilder/NewWorkspace/ManufacturerDataPanel';
import { shapeDrawingMetadata } from '@/lib/drawing-metadata';
import { resolveComponentDimensions } from '@/lib/drawing-placement';
import type { Item } from '@/context/QuoteContext';

const data = shapeDrawingMetadata({
  catalogueId: 'c1', partNumber: 'SYN1', manufacturerName: 'Schneider Electric',
  specifications: { schneider: { dimensions: { netWidth: '45 mm' }, classifications: [{ version: '9', classCode: 'EC000066', features: [
    { code: 'EF000008', name: 'Width', unit: 'EU570448', values: ['50'] }, { code: 'EF001392', name: 'Ie AC-3', unit: 'EU570459', values: ['12'] },
  ] }] } },
  assets: [{ kind: 'instruction_sheet', url: 'https://www.se.com/doc.pdf', label: 'Instruction sheet' }],
});
const dimensions = resolveComponentDimensions({ partNumber: 'SYN1' } as Item, { SYN1: { widthMm: 50, provenance: 'manufacturer-etim', reviewStatus: 'pending' } });
const render = (props: Parameters<typeof ManufacturerDataPanel>[0]) => renderToStaticMarkup(React.createElement(ManufacturerDataPanel, props));

test('the panel says when there is no verified manufacturer data', () => {
  assert.match(render({ data: null, dimensions: null, constraints: [] }), /No verified manufacturer data for this part number/);
});

test('the panel shows review status, unstated clearances, safe document links and no price', () => {
  const html = render({ data, dimensions, constraints: [] });
  assert.match(html, /mapping pending Chadwick review/);
  assert.match(html, /Not stated by manufacturer/);
  assert.match(html, /AC-3 operational current/);
  assert.match(html, /rel="noopener noreferrer"/);
  assert.match(html, /Net size per order unit/);
  assert.doesNotMatch(html, /Packed size|price|cost|\$\d/i);
  assert.doesNotMatch(html, /<img/, 'no image is requested until asked for');
});

test('the data hook requests the bounded metadata route and never writes to the board', () => {
  const source = readFileSync(__dirname + '/../../components/QuoteBuilder/NewWorkspace/useDrawingMetadata.ts', 'utf8');
  assert.match(source, /\/api\/catalog\/drawing-metadata/);
  assert.match(source, /batchSize = 60/);
  assert.match(source, /controller\.abort\(\)/);
  assert.doesNotMatch(source, /updateItem|setBoards|saveQuote/);
});
