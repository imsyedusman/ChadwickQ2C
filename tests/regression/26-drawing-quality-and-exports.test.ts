import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { buildVisualBoardModel } from '@/lib/visual-board-model';
import {
  getApprovedSldRequirements,
  withApprovedSldRequirements,
  withoutApprovedSldRequirements,
} from '@/lib/approved-sld-store';
import {
  buildDrawingTitleBlockMeta,
  generateTechnicalDrawingPdfBytes,
  renderBoardDrawingSvgString,
  selectRecommendedPaperSize,
} from '@/lib/drawing-export';
import type { Board, Item } from '@/context/QuoteContext';
import type { SldExtractedBoard } from '@/lib/sld-requirements-model';

function makeItem(overrides: Partial<Item> & { id: string; name: string }): Item {
  return {
    boardId: 'b-exp-1',
    category: 'Switchboard',
    subcategory: 'Circuit Breakers > MCCB',
    description: overrides.name,
    quantity: 1,
    unitPrice: 500,
    labourHours: 1,
    cost: 500,
    notes: null,
    partNumber: overrides.name,
    ...overrides,
  };
}

function makeBoard(overrides: Partial<Board> & { items: Item[] }): Board {
  return {
    id: 'b-exp-1',
    quoteId: 'q-exp-1',
    name: 'MSB-1',
    type: 'Main Switchboard',
    order: 0,
    description: null,
    internalNotes: null,
    useCustomDescription: false,
    hideAutoDescription: false,
    customDescription: null,
    descriptionOptions: {},
    config: JSON.stringify({
      location: 'Indoor',
      enclosureType: 'Custom',
      ipRating: 'IP42',
      form: '3b',
      faultRating: '36kA',
      currentRating: '800A',
      tierCount: 4,
      enclosureDepth: '600',
      boardWidth: 2800,
      ctMetering: 'Yes',
      spd: 'Yes',
    }),
    ...overrides,
  };
}

test('Phase 0 Isolation check (Drawing Quality & Exports)', () => {
  assert.ok(!process.env.DATABASE_URL?.includes('production'));
});

test('Consistent component references (Q0, BB1, Q1.., M1, SPD1) are shared across Elevation, SLD and BOM', () => {
  const board = makeBoard({
    items: [
      makeItem({ id: 'bus', category: 'Busbar', subcategory: 'Main Busbar', name: 'BB-800A', quantity: 4 }),
      makeItem({ id: 'inc', name: 'NS800N', description: 'Main Switch 800A Incomer', quantity: 1 }),
      makeItem({ id: 'f1', name: 'LV431630', description: '250A Feeder 1 MCCB', quantity: 1 }),
      makeItem({ id: 'f2', name: 'LV431631', description: '160A Feeder 2 MCCB', quantity: 2 }),
      makeItem({ id: 'm1', subcategory: 'Miscellaneous > Power Metering', name: 'PM5350', description: 'Digital Power Meter', quantity: 1 }),
      makeItem({ id: 'spd1', subcategory: 'Miscellaneous > Surge Protection', name: 'PRD40', description: 'Surge Protection SPD', quantity: 1 }),
    ],
  });

  const model = buildVisualBoardModel(board);
  assert.equal(model.refByItemId['inc'], 'Q0');
  assert.equal(model.refByItemId['bus'], 'BB1');
  assert.equal(model.refByItemId['f1'], 'Q1');
  assert.equal(model.refByItemId['f2'], 'Q2');
  assert.equal(model.refByItemId['m1'], 'M1');
  assert.equal(model.refByItemId['spd1'], 'SPD1');

  // Same references appear in both Elevation SVG and SLD SVG
  const meta = buildDrawingTitleBlockMeta({
    quoteNumber: 'Q-2026-100',
    revision: 2,
    projectRef: 'Sydney Hospital',
    boardName: board.name,
    boardType: board.type,
    drawingType: 'elevation',
  });
  const elevSvg = renderBoardDrawingSvgString({ board, model, drawingType: 'elevation', meta });
  const sldMeta = buildDrawingTitleBlockMeta({
    quoteNumber: 'Q-2026-100',
    revision: 2,
    projectRef: 'Sydney Hospital',
    boardName: board.name,
    boardType: board.type,
    drawingType: 'sld',
  });
  const sldSvg = renderBoardDrawingSvgString({ board, model, drawingType: 'sld', meta: sldMeta });

  for (const ref of ['Q0', 'Q1', 'Q2', 'M1', 'SPD1']) {
    assert.ok(elevSvg.includes(ref), `Elevation SVG missing consistent ref ${ref}`);
    assert.ok(sldSvg.includes(ref), `SLD SVG missing consistent ref ${ref}`);
  }
  assert.ok(elevSvg.includes('Rev 2'));
  assert.ok(elevSvg.includes('Sheet 1 of 2'));
  assert.ok(sldSvg.includes('Sheet 2 of 2'));
  assert.ok(elevSvg.includes('Estimate drawing. Not for fabrication.'));
  assert.ok(sldSvg.includes('Estimate drawing. Not for fabrication.'));
});

test('Approved SLD requirements persist in Board.descriptionOptions and automatically confirm topology on buildVisualBoardModel', () => {
  const board = makeBoard({
    descriptionOptions: {
      estimatingReviewStates: { basics: { status: 'reviewed', fingerprint: 'abc' } },
    },
    items: [
      makeItem({ id: 'bus', category: 'Busbar', subcategory: 'Main Busbar', name: 'BB-800A', quantity: 4 }),
      makeItem({ id: 'inc', name: 'NS800N', description: 'Main Switch 800A MCCB', quantity: 1 }),
      makeItem({ id: 'f1', name: 'LV431630', description: '250A MCCB Feeder', quantity: 1 }),
    ],
  });

  // Unreviewed board has no approved SLD -> topology is indicative, never confirmed
  assert.equal(getApprovedSldRequirements(board), null);
  const unapprovedModel = buildVisualBoardModel(board);
  assert.equal(unapprovedModel.topology.confidence, 'indicative');

  const sldBoard: SldExtractedBoard = {
    boardKey: 'MSB-1',
    boardName: 'MSB-1',
    boardType: 'Main Switchboard',
    sourcePages: [1],
    requirements: {
      location: { value: 'Indoor', status: 'explicit', sourcePage: 1, evidence: 'INDOOR' },
      enclosureType: { value: 'Custom', status: 'explicit', sourcePage: 1, evidence: 'CUSTOM' },
      ipRating: { value: 'IP42', status: 'explicit', sourcePage: 1, evidence: 'IP42' },
      form: { value: '3b', status: 'explicit', sourcePage: 1, evidence: 'FORM 3B' },
      faultRating: { value: '36kA', status: 'explicit', sourcePage: 1, evidence: '36kA' },
      currentRating: { value: '800A', status: 'explicit', sourcePage: 1, evidence: '800A' },
      ctMetering: { value: 'Yes', status: 'explicit', sourcePage: 1, evidence: 'CT' },
      spd: { value: 'Yes', status: 'explicit', sourcePage: 1, evidence: 'SPD' },
    },
    devices: [
      {
        id: 'd-inc',
        role: 'incomer',
        label: 'Main Incomer',
        deviceType: 'MCCB',
        ratingAmps: 800,
        poles: '3P',
        breakingCapacityKa: 36,
        tripUnit: 'ELECT',
        quantity: 1,
        quantityStatus: 'explicit',
        brand: null,
        specifiedPartNumber: 'NS800N',
        status: 'explicit',
        sourcePage: 1,
        evidence: '800A INCOMER',
        searchQuery: '800A MCCB',
        matchedCatalogProducts: [],
      },
      {
        id: 'd-f1',
        role: 'outgoing_feeder',
        label: 'Chiller 1',
        deviceType: 'MCCB',
        ratingAmps: 250,
        poles: '3P',
        breakingCapacityKa: 36,
        tripUnit: 'TM',
        quantity: 1,
        quantityStatus: 'explicit',
        brand: null,
        specifiedPartNumber: 'LV431630',
        status: 'explicit',
        sourcePage: 1,
        evidence: '250A FEEDER',
        searchQuery: '250A MCCB',
        matchedCatalogProducts: [],
      },
    ],
    conflicts: [],
    missingSpecifications: [],
    notes: [],
  };

  const updatedOpts = withApprovedSldRequirements(board, sldBoard, 'tender-sld.pdf');
  assert.ok((updatedOpts as any).estimatingReviewStates?.basics, 'Must preserve existing descriptionOptions');

  const approvedBoard: Board = { ...board, descriptionOptions: updatedOpts };
  const approvedRecord = getApprovedSldRequirements(approvedBoard);
  assert.equal(approvedRecord?.sourceFilename, 'tender-sld.pdf');

  const confirmedModel = buildVisualBoardModel(approvedBoard);
  assert.equal(confirmedModel.topology.confidence, 'confirmed');
  assert.ok(confirmedModel.topology.connections.some((c) => c.status === 'confirmed' && c.toItemId === 'f1'));

  const clearedOpts = withoutApprovedSldRequirements(approvedBoard);
  assert.equal(getApprovedSldRequirements({ descriptionOptions: clearedOpts }), null);
});

test('SVG and PDF exports verify single-tier overflow, large multi-tier A3 layout, incomplete and historical boards', () => {
  // 1. Single-tier board with unallocated overflow -> A4, includes UNALLOCATED COMPONENTS in SVG and PDF
  const singleTierBoard = makeBoard({
    name: 'DB-1',
    config: JSON.stringify({
      location: 'Indoor',
      enclosureType: 'Custom',
      tierCount: 1,
    }),
    items: [
      makeItem({ id: 'inc', name: 'NSX250F', description: 'Main Switch 250A', quantity: 1 }),
      makeItem({ id: 'overflow', name: 'LV429630', description: '100A Outgoing MCCB', quantity: 18 }),
    ],
  });
  const singleModel = buildVisualBoardModel(singleTierBoard);
  assert.equal(selectRecommendedPaperSize(singleModel, 'elevation'), 'a4');
  const singleMeta = buildDrawingTitleBlockMeta({
    quoteNumber: 'Q-2026-101',
    revision: 0,
    projectRef: 'Small Tenancy',
    boardName: singleTierBoard.name,
    boardType: singleTierBoard.type,
    drawingType: 'elevation',
  });
  const singleSvg = renderBoardDrawingSvgString({
    board: singleTierBoard,
    model: singleModel,
    drawingType: 'elevation',
    meta: singleMeta,
  });
  assert.ok(singleSvg.includes('UNALLOCATED COMPONENTS'));
  assert.ok(singleSvg.includes('Overall Width: Unknown'));
  assert.ok(singleSvg.includes('Depth: Unknown'));

  const singlePdfBytes = generateTechnicalDrawingPdfBytes({
    board: singleTierBoard,
    model: singleModel,
    drawingType: 'elevation',
    meta: singleMeta,
    paperSize: 'a4',
  });
  const singlePdfStr = Buffer.from(singlePdfBytes).toString('latin1');
  assert.ok(singlePdfStr.startsWith('%PDF-1.'), 'Must generate valid PDF header');
  assert.ok(singlePdfStr.includes('Q-2026-101'));
  assert.ok(singlePdfStr.includes('Estimate drawing. Not for fabrication.'));

  // 2. Large 6-tier board -> recommends A3 paper size and generates valid A3 PDF
  const largeBoard = makeBoard({
    name: 'MSB-MAIN',
    config: JSON.stringify({
      location: 'Indoor',
      enclosureType: 'Cubic',
      tierCount: 6,
      boardWidth: 4800,
      enclosureDepth: '800',
      currentRating: '2500A',
      faultRating: '50kA',
      form: '3b',
      ipRating: 'IP42',
    }),
    items: [
      makeItem({ id: 'bus', category: 'Busbar', subcategory: 'Cubic Busbars', name: 'BBC-2500A', quantity: 6 }),
      makeItem({ id: 'inc', name: 'MTZ2-25', description: 'Main Incomer 2500A ACB', subcategory: 'Circuit Breakers > ACB', quantity: 1 }),
    ],
  });
  const largeModel = buildVisualBoardModel(largeBoard);
  assert.equal(selectRecommendedPaperSize(largeModel, 'elevation'), 'a3');
  const largeMeta = buildDrawingTitleBlockMeta({
    quoteNumber: 'Q-2026-102',
    revision: 3,
    projectRef: 'Data Centre',
    boardName: largeBoard.name,
    boardType: largeBoard.type,
    drawingType: 'elevation',
  });
  const largePdfBytes = generateTechnicalDrawingPdfBytes({
    board: largeBoard,
    model: largeModel,
    drawingType: 'elevation',
    meta: largeMeta,
    paperSize: 'a3',
  });
  assert.ok(Buffer.from(largePdfBytes).toString('latin1').startsWith('%PDF-1.'));

  // 3. Historical board (config=null) -> unresolved topology in SLD export, unknown dimensions, zero invented data
  const historicalBoard = makeBoard({
    name: 'LEGACY-DB',
    config: null,
    items: [
      makeItem({ id: 'h1', name: 'REL-1', description: 'Control Relay', subcategory: 'Miscellaneous > Contactor', quantity: 2 }),
    ],
  });
  const histModel = buildVisualBoardModel(historicalBoard);
  const histMeta = buildDrawingTitleBlockMeta({
    quoteNumber: 'Q-2025-001',
    revision: 1,
    projectRef: 'Legacy Site',
    boardName: historicalBoard.name,
    boardType: historicalBoard.type,
    drawingType: 'sld',
  });
  const histSldSvg = renderBoardDrawingSvgString({
    board: historicalBoard,
    model: histModel,
    drawingType: 'sld',
    meta: histMeta,
  });
  assert.ok(histSldSvg.includes('UNCONFIRMED ELECTRICAL TOPOLOGY'));
  assert.ok(histSldSvg.includes('REL-1'));
});

test('UI contracts wire consistent BOM refs, A4/A3 export selector and persisted SLD approval', () => {
  const shellSrc = fs.readFileSync(
    path.join(process.cwd(), 'components', 'QuoteBuilder', 'NewWorkspace', 'NewWorkspaceShell.tsx'),
    'utf8'
  );
  assert.match(shellSrc, /refByItemId/);
  assert.match(shellSrc, /withApprovedSldRequirements/);

  const drawingsSrc = fs.readFileSync(
    path.join(process.cwd(), 'components', 'QuoteBuilder', 'NewWorkspace', 'BoardDrawingsView.tsx'),
    'utf8'
  );
  assert.match(drawingsSrc, /paperSize/);
  assert.match(drawingsSrc, /A4|A3/);
  assert.match(drawingsSrc, /buildDrawingTitleBlockMeta/);
  assert.doesNotMatch(drawingsSrc, /font-mono/);
});
