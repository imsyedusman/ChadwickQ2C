import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { buildVisualBoardModel } from '@/lib/visual-board-model';
import type { Board, Item } from '@/context/QuoteContext';
import type { SldExtractedBoard } from '@/lib/sld-requirements-model';

function makeItem(overrides: Partial<Item> & { id: string; name: string }): Item {
  return {
    boardId: 'b-place-1',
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
    id: 'b-place-1',
    quoteId: 'q-place-1',
    name: 'MSB-1',
    type: 'Main Switchboard',
    order: 0,
    description: null,
    internalNotes: null,
    useCustomDescription: false,
    hideAutoDescription: false,
    customDescription: null,
    config: JSON.stringify({
      location: 'Indoor',
      enclosureType: 'Custom',
      ipRating: 'IP42',
      form: '3b',
      faultRating: '36kA',
      currentRating: '800A',
      tierCount: 4,
      boardWidth: 2800,
      ctMetering: 'Yes',
      spd: 'Yes',
    }),
    ...overrides,
  };
}

test('Phase 0 Isolation check (Drawing Placement Engine)', () => {
  assert.ok(!process.env.DATABASE_URL?.includes('production'));
});

test('Multi-tier Custom board distributes metering, SPD, ATS and feeders across Tiers 2-4 without Tier-2 pileup or visual overlap', () => {
  const items: Item[] = [
    makeItem({ id: 'bus', category: 'Busbar', subcategory: 'Main Busbar', name: 'BB-800A', description: '800A Copper Busbar', quantity: 4 }),
    makeItem({ id: 'inc', name: 'NS800N', description: 'Main Switch 800A Incomer MCCB', quantity: 1 }),
    makeItem({ id: 'mtr', subcategory: 'Miscellaneous > Power Metering', name: 'PM5350', description: 'Digital Power Meter', quantity: 1 }),
    makeItem({ id: 'spd', subcategory: 'Miscellaneous > Surge Protection', name: 'PRD40', description: 'Surge Protection SPD', quantity: 1 }),
    makeItem({ id: 'ats', subcategory: 'Circuit Breakers > ATS', name: 'ATS-400', description: '400A Automatic Transfer Switch', quantity: 1 }),
    ...Array.from({ length: 8 }).map((_, i) =>
      makeItem({
        id: `f-${i + 1}`,
        name: `LV43163${i}`,
        description: `Outgoing Feeder ${i + 1} 250A MCCB`,
        quantity: 1,
      })
    ),
  ];

  const model = buildVisualBoardModel(makeBoard({ items }));
  assert.equal(model.placement.arrangementStyle, 'custom_fabricated');
  assert.equal(model.elevationTiers.length, 4);

  // Feeders/devices must be spread across tiers 2, 3 and 4 (not piled into Tier 2)
  const tier2Count = model.elevationTiers[1].devices.length;
  const tier3Count = model.elevationTiers[2].devices.length;
  const tier4Count = model.elevationTiers[3].devices.length;
  assert.ok(tier3Count > 0, `Expected Tier 3 to receive devices, got ${tier3Count}`);
  assert.ok(tier4Count > 0, `Expected Tier 4 to receive devices, got ${tier4Count}`);
  assert.ok(tier2Count <= 6, `Tier 2 should not exceed capacity, got ${tier2Count}`);
  assert.equal(model.placement.unallocatedDevices.length, 0);

  // Verify zero vertical coordinate overlap within every tier
  for (const tier of model.placement.tiers) {
    for (let i = 1; i < tier.slots.length; i++) {
      const prev = tier.slots[i - 1];
      const curr = tier.slots[i];
      assert.ok(
        curr.yOffsetPx >= prev.yOffsetPx + prev.heightPx,
        `Visual overlap detected in tier ${tier.tierNumber}`
      );
    }
  }
});

test('Cubic board uses distinct cubic_modular arrangement and preserves composite/accessory grouping without duplication', () => {
  const items: Item[] = [
    makeItem({ id: 'c-tier', category: 'Basics', subcategory: 'Cubic Switchboard Enclosures (includes busbar supports)', name: '1A-TIERS', isSheetmetal: true, quantity: 3 }),
    makeItem({ id: 'c-bus', category: 'Busbar', subcategory: 'Cubic Busbars', name: 'BBC-1600A', quantity: 3 }),
    makeItem({ id: 'c-inc', name: 'MTZ1-16H1', description: 'Main Incomer 1600A ACB', subcategory: 'Circuit Breakers > ACB', quantity: 1 }),
    makeItem({ id: 'c-f1', name: 'LV431630', description: '250A MCCB Feeder 1', quantity: 1 }),
    makeItem({
      id: 'c-acc',
      name: 'LV432593',
      description: 'NSX Terminal Shields',
      subcategory: 'MCCB Accessories',
      isSystemManaged: true,
      systemRuleType: 'MCCB_ACCESSORIES',
      quantity: 2,
      ...({ parentItemId: 'c-f1' } as Partial<Item>),
    }),
    makeItem({
      id: 'c-comp-child',
      name: 'COMP-CT-CHILD',
      description: 'Composite CT Child',
      isSystemManaged: true,
      systemTag: 'COMPOSITE',
      quantity: 3,
      ...({ parentItemId: 'c-f1' } as Partial<Item>),
    }),
  ];

  const board = makeBoard({
    config: JSON.stringify({
      location: 'Indoor',
      enclosureType: 'Cubic',
      ipRating: 'IP42',
      form: '3b',
      faultRating: '50kA',
      currentRating: '1600A',
      tierCount: 3,
    }),
    items,
  });

  const model = buildVisualBoardModel(board);
  assert.equal(model.placement.arrangementStyle, 'cubic_modular');
  assert.equal(model.elevationTiers.length, 3);

  const placedIds = model.elevationTiers.flatMap((t) => t.devices.map((d) => d.item.id));
  assert.ok(placedIds.includes('c-f1'));
  assert.ok(!placedIds.includes('c-acc'), 'Accessories must not duplicate into standalone tier slots');
  assert.ok(!placedIds.includes('c-comp-child'), 'Composite children must not duplicate into standalone tier slots');

  const feederSlot = model.placement.tiers
    .flatMap((t) => t.slots)
    .find((s) => s.device.item.id === 'c-f1');
  assert.ok(feederSlot && feederSlot.associatedCount >= 2, 'Parent device should track associated accessories/composite children');
});

test('Single-tier board respects tierCount=1 and flags large-quantity overflow as unallocated', () => {
  const items: Item[] = [
    makeItem({ id: 'inc1', name: 'NSX250F', description: 'Main Switch 250A Incomer', quantity: 1 }),
    makeItem({ id: 'big-feeders', name: 'LV429630', description: '100A Outgoing MCCB', quantity: 18 }),
  ];

  const board = makeBoard({
    config: JSON.stringify({
      location: 'Indoor',
      enclosureType: 'Custom',
      ipRating: 'IP42',
      form: '2b',
      faultRating: '25kA',
      currentRating: '250A',
      tierCount: 1,
    }),
    items,
  });

  const model = buildVisualBoardModel(board);
  assert.equal(model.elevationTiers.length, 1, 'Single-tier board must render 1 tier, not forced to 2');
  assert.ok(
    model.placement.unallocatedDevices.length > 0,
    'Large quantity exceeding single-tier capacity must be explicitly flagged as unallocated'
  );
  assert.equal(model.placement.unallocatedDevices[0].status, 'unallocated');
});

test('Actual dimensions are used when provided and missing dimensions remain indicative without inventing mm clearances', () => {
  const items: Item[] = [
    makeItem({ id: 'd1', name: 'LV431630', description: '250A MCCB Feeder', quantity: 1 }),
    makeItem({ id: 'd2', name: 'LV429630', description: '100A MCCB Feeder', quantity: 1 }),
  ];

  const model = buildVisualBoardModel(makeBoard({ items }), undefined, undefined, {
    componentDimensionsByPartNumber: {
      LV431630: { widthMm: 105, heightMm: 161, depthMm: 86 },
    },
  });

  const allSlots = model.placement.tiers.flatMap((t) => t.slots);
  const s1 = allSlots.find((s) => s.device.item.id === 'd1');
  const s2 = allSlots.find((s) => s.device.item.id === 'd2');

  assert.equal(s1?.dimensions.source, 'metadata');
  assert.equal(s1?.dimensions.heightMm, 161);
  assert.equal(s2?.dimensions.source, 'none');
  assert.equal(s2?.dimensions.heightMm, null, 'Must never invent manufacturer dimensions when unavailable');
  assert.equal(s2?.status, 'indicative');
});

test('Incomplete electrical topology does not fabricate busbar connections, while confirmed SLD elevates topology to confirmed', () => {
  // Incomplete topology: generic switchboard items with no incomer, no busbar, no SLD
  const bareBoard = makeBoard({
    items: [
      makeItem({ id: 'u1', name: 'GEN-DEV-1', description: 'Contactor Relay Module', subcategory: 'Miscellaneous > Contactor', quantity: 1 }),
      makeItem({ id: 'u2', name: 'GEN-DEV-2', description: '250A Circuit Breaker', subcategory: 'Circuit Breakers > MCCB', quantity: 1 }),
    ],
  });
  const bareModel = buildVisualBoardModel(bareBoard);
  assert.equal(bareModel.topology.confidence, 'incomplete');
  assert.ok(
    bareModel.topology.unconnectedDevices.length >= 1,
    'Devices without confirmed SLD or busbar/incomer topology must not have fabricated electrical connections'
  );

  // Confirmed SLD requirements elevate matched devices to confirmed topology
  const confirmedSld: SldExtractedBoard = {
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
      spd: { value: 'No', status: 'explicit', sourcePage: 1, evidence: 'NO SPD' },
    },
    devices: [
      {
        id: 'sld-inc',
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
        id: 'sld-f1',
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
        evidence: '250A CHILLER',
        searchQuery: '250A MCCB',
        matchedCatalogProducts: [],
      },
    ],
    conflicts: [],
    missingSpecifications: [],
    notes: [],
  };

  const sldBoard = makeBoard({
    items: [
      makeItem({ id: 'b-bus', category: 'Busbar', subcategory: 'Main Busbar', name: 'BB-800A', quantity: 4 }),
      makeItem({ id: 'b-inc', name: 'NS800N', description: 'Main Switch 800A MCCB', quantity: 1 }),
      makeItem({ id: 'b-f1', name: 'LV431630', description: '250A MCCB Feeder', quantity: 1 }),
    ],
  });
  const sldModel = buildVisualBoardModel(sldBoard, undefined, undefined, { confirmedSld });
  assert.equal(sldModel.topology.confidence, 'confirmed');
  assert.ok(sldModel.topology.connections.some((c) => c.status === 'confirmed' && c.toItemId === 'b-f1'));
});

test('BoardDrawingsView retains Estimate drawing notice and renders unallocated and unconfirmed topology states', () => {
  const src = fs.readFileSync(
    path.join(process.cwd(), 'components', 'QuoteBuilder', 'NewWorkspace', 'BoardDrawingsView.tsx'),
    'utf8'
  );
  assert.match(src, /Estimate drawing\. Not for fabrication\./);
  assert.match(src, /unallocatedDevices/);
  assert.match(src, /unconnectedDevices/);
  assert.doesNotMatch(src, /font-mono/);
});
