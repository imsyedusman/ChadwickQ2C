import test from 'node:test';
import assert from 'node:assert/strict';

// Safety guard: MUST run only against an explicit disposable test database
const testDbUrl = process.env.TEST_DATABASE_URL || '';
if (!testDbUrl || !testDbUrl.includes('q2c_test')) {
  throw new Error(
    `Refusing to run DB integration tests without disposable TEST_DATABASE_URL containing "q2c_test". Got: "${testDbUrl}"`
  );
}
process.env.DATABASE_URL = testDbUrl;

import prisma from '@/lib/prisma';
import { createBoard } from '@/lib/board-service';
import { AutomationService } from '@/lib/automation';
import { generateNextQuoteNumber, generateRevisionNumber } from '@/lib/quote-numbering';
import { calculateQuoteTotalsServerSide } from '@/lib/pricing-service';

test('DB Integration: Setup seed data in disposable PostgreSQL', async () => {
  await prisma.settings.upsert({
    where: { id: 'global' },
    update: {},
    create: { id: 'global', copperPricePerKg: 15.0 },
  });

  const catalogSeed = [
    { partNumber: '1B-TIERS-400', brand: 'Chadwick', category: 'Basics', subcategory: 'Custom Enclosure', description: 'Custom Tier 400mm', unitPrice: 1200, labourHours: 4, isSheetmetal: true },
    { partNumber: '1B-COMPARTMENTS', brand: 'Chadwick', category: 'Basics', subcategory: 'Custom Enclosure', description: 'Compartment', unitPrice: 150, labourHours: 0.5, isSheetmetal: true },
    { partNumber: '1B-BASE', brand: 'Chadwick', category: 'Basics', subcategory: 'Custom Enclosure', description: 'Plinth Base', unitPrice: 0, labourHours: 1, isSheetmetal: true },
    { partNumber: '1B-600MM', brand: 'Chadwick', category: 'Basics', subcategory: 'Custom Enclosure', description: '600mm Depth', unitPrice: 0, labourHours: 0.5, isSheetmetal: true },
    { partNumber: 'BB-800A', brand: 'Chadwick', category: 'Busbar', subcategory: 'Main Busbar', description: '800A Copper Bar', unitPrice: 0, labourHours: 2, isCopperPriced: true, totalCopperWeightKgPerMeter: 15 },
    { partNumber: 'CT-COMPARTMENTS', brand: 'Chadwick', category: 'Switchboard', subcategory: 'CT Metering', description: 'CT Compartment', unitPrice: 500, labourHours: 2 },
    { partNumber: 'CT-PANEL', brand: 'Chadwick', category: 'Switchboard', subcategory: 'CT Metering', description: 'CT Panel', unitPrice: 250, labourHours: 1 },
    { partNumber: 'CT-TEST-BLOCK', brand: 'Chadwick', category: 'Switchboard', subcategory: 'CT Metering', description: 'CT Test Block', unitPrice: 180, labourHours: 1 },
    { partNumber: 'CT-WIRING', brand: 'Chadwick', category: 'Switchboard', subcategory: 'CT Metering', description: 'CT Wiring', unitPrice: 120, labourHours: 1.5 },
    { partNumber: 'CT-T-TYPE', brand: 'Chadwick', category: 'Switchboard', subcategory: 'CT Metering', description: 'Type T CTs', unitPrice: 420, labourHours: 1.5 },
    { partNumber: 'CT-800A', brand: 'Chadwick', category: 'Switchboard', subcategory: 'CT Metering', description: 'CT 800A Labour', unitPrice: 0, labourHours: 3 },
    { partNumber: 'MISC-LABELS', brand: 'Chadwick', category: 'Basics', subcategory: 'Misc', description: 'Labels', unitPrice: 50, labourHours: 0.5 },
    { partNumber: 'MISC-HARDWARE', brand: 'Chadwick', category: 'Basics', subcategory: 'Misc', description: 'Hardware', unitPrice: 80, labourHours: 0.5 },
    { partNumber: 'MISC-TEST-TIERS', brand: 'Chadwick', category: 'Basics', subcategory: 'Misc', description: 'Testing', unitPrice: 100, labourHours: 1 },
    { partNumber: 'MISC-DELIVERY-UTE', brand: 'Chadwick', category: 'Basics', subcategory: 'Misc', description: 'Ute Delivery', unitPrice: 250, labourHours: 0 },
    { partNumber: 'LV429630', brand: 'Schneider Electric', category: 'Switchboard', subcategory: 'Circuit Breakers', description: 'NSX100F 100A', unitPrice: 350, labourHours: 1, productFrame: 'NSX100-250' },
    { partNumber: 'LV429517', brand: 'Schneider Electric', category: 'Switchboard', subcategory: 'MCCB Accessories', description: 'Terminal Shield', unitPrice: 45, labourHours: 0.25 },
    { partNumber: 'LV429338T', brand: 'Schneider Electric', category: 'Switchboard', subcategory: 'MCCB Accessories', description: 'Rotary Handle', unitPrice: 120, labourHours: 0.5 },
    { partNumber: 'TRIP-UNIT-100', brand: 'Schneider Electric', category: 'Switchboard', subcategory: 'Trip Units', description: 'MicroLogic 2.2', unitPrice: 200, labourHours: 0.5, mccbRole: 'TRIP_UNIT', mccbVariant: 'B3' },
    { partNumber: 'BASE-UNIT-100', brand: 'Schneider Electric', category: 'Switchboard', subcategory: 'Circuit Breakers', description: 'NSX100 Base', unitPrice: 400, labourHours: 1, mccbRole: 'BASE' },
    { partNumber: 'TRV00121', brand: 'Schneider Electric', category: 'Switchboard', subcategory: 'Power Meters', description: 'Power Meter', unitPrice: 600, labourHours: 1 },
    { partNumber: 'LV434201', brand: 'Schneider Electric', category: 'Switchboard', subcategory: 'Meter Accessories', description: 'Comms Module', unitPrice: 150, labourHours: 0.5 },
    { partNumber: '1B1-CLEAT-SMALL-1', brand: 'Chadwick', category: 'Busbar', subcategory: 'Busbar Supports', description: 'Small Cleat', unitPrice: 25, labourHours: 0.2 },
  ];

  for (const item of catalogSeed) {
    await prisma.catalogItem.upsert({
      where: { partNumber_brand: { partNumber: item.partNumber, brand: item.brand } },
      update: item,
      create: item,
    });
  }

  await prisma.mccbTripBaseRule.upsert({
    where: { tripPartNumber_variant: { tripPartNumber: 'TRIP-UNIT-100', variant: 'B3' } },
    update: { basePartNumber: 'BASE-UNIT-100' },
    create: { tripPartNumber: 'TRIP-UNIT-100', variant: 'B3', basePartNumber: 'BASE-UNIT-100' },
  });

  const count = await prisma.catalogItem.count();
  assert.ok(count >= catalogSeed.length);
});

test('DB Integration: Quote numbering, board creation, automation reconciliation & server pricing', async () => {
  const quoteNumber = await generateNextQuoteNumber();
  assert.match(quoteNumber, /^Q\d{2}-\d{4}$/);

  const quote = await prisma.quote.create({
    data: {
      quoteNumber,
      clientName: 'Test Client',
      projectRef: 'Disposable DB Test',
      status: 'DRAFT',
    },
  });

  // Create Custom MSB board via createBoard (exercises normalization + syncBoardItems)
  const board = await createBoard({
    quoteId: quote.id,
    name: 'MSB-01',
    type: 'MSB',
    config: {
      location: 'Indoor',
      ipRating: 'IP42',
      form: 'Form 3b',
      faultRating: '25kA',
      currentRating: '800A',
      enclosureType: 'Custom',
      enclosureDepth: '600',
      tierCount: 2,
      ctMetering: 'Yes',
      meterPanel: 'Yes',
      ctAssemblies: [{ rating: '800A', quantity: 1 }],
    },
  });

  // Add MCCB, Trip Unit, Power Meter, and Cleat (testing Prisma $extends cleat guard)
  await prisma.item.create({
    data: {
      boardId: board.id,
      category: 'Switchboard',
      subcategory: 'Circuit Breakers',
      name: 'LV429630',
      partNumber: 'LV429630',
      quantity: 2,
      unitPrice: 350,
      labourHours: 1,
      cost: 700,
      productFrame: 'NSX100-250',
    },
  });

  await prisma.item.create({
    data: {
      boardId: board.id,
      category: 'Switchboard',
      subcategory: 'Trip Units',
      name: 'TRIP-UNIT-100',
      partNumber: 'TRIP-UNIT-100',
      quantity: 1,
      unitPrice: 200,
      labourHours: 0.5,
      cost: 200,
      mccbVariant: 'B3',
    },
  });

  await prisma.item.create({
    data: {
      boardId: board.id,
      category: 'Switchboard',
      subcategory: 'Power Meters',
      name: 'TRV00121',
      partNumber: 'TRV00121',
      quantity: 1,
      unitPrice: 600,
      labourHours: 1,
      cost: 600,
    },
  });

  const cleat = await prisma.item.create({
    data: {
      boardId: board.id,
      category: 'Busbar',
      subcategory: 'Busbar Supports',
      name: '1B1-CLEAT-SMALL-1',
      partNumber: '1B1-CLEAT-SMALL-1',
      quantity: 4,
      unitPrice: 25,
      labourHours: 0.2,
      cost: 100,
      isSystemManaged: true, // Should be intercepted to false by lib/prisma.ts middleware
      isDefault: true,
    },
  });
  assert.equal(cleat.isSystemManaged, false, 'Prisma $extends must force cleats to manual');
  assert.equal(cleat.isDefault, false);

  // Run full 7-step AutomationService reconciliation
  await AutomationService.runBoardAutomationReconciliation(board.id);

  const itemsAfter = await prisma.item.findMany({ where: { boardId: board.id } });
  const findItem = (pn: string) => itemsAfter.find((i) => i.partNumber === pn || i.name === pn);

  // Verify MCCB accessories (2 shields per breaker = 4, 1 handle per breaker = 2)
  assert.equal(Number(findItem('LV429517')?.quantity), 4, '2 shields per NSX100-250');
  assert.equal(Number(findItem('LV429338T')?.quantity), 2, '1 handle per NSX100-250');
  // Verify Trip/Base pairing
  assert.equal(Number(findItem('BASE-UNIT-100')?.quantity), 1, '1 base per TRIP-UNIT-100');
  // Verify Power Meter dependency
  assert.equal(Number(findItem('LV434201')?.quantity), 1, '1 comms module per TRV00121');

  // Verify server-side pricing
  const fullQuote = await prisma.quote.findUnique({
    where: { id: quote.id },
    include: { boards: { include: { items: true } } },
  });
  const pricing = await calculateQuoteTotalsServerSide(fullQuote);
  assert.ok(pricing.grandTotals.sellPriceRounded > 0);
  assert.ok(pricing.grandTotals.sheetmetalUplift > 0, 'Custom board must apply 4.5% sheetmetal uplift');

  // Verify revision numbering against real DB
  const revA = await generateRevisionNumber(quote.quoteNumber, quote.id);
  assert.equal(revA, `${quote.quoteNumber}-A`);
});

test('DB Integration: applyAtsRules cleans up orphaned ATS accessories when ATS breaker is removed', async () => {
  await prisma.catalogItem.upsert({
    where: { partNumber_brand: { partNumber: '29472', brand: 'Schneider Electric' } },
    update: { unitPrice: 300, labourHours: 1 },
    create: { partNumber: '29472', brand: 'Schneider Electric', category: 'Switchboard', subcategory: 'ATS Accessories', description: 'ATS Logic Panel', unitPrice: 300, labourHours: 1 },
  });
  await prisma.catalogItem.upsert({
    where: { partNumber_brand: { partNumber: 'RM17TG00', brand: 'Schneider Electric' } },
    update: { unitPrice: 120, labourHours: 0.5 },
    create: { partNumber: 'RM17TG00', brand: 'Schneider Electric', category: 'Switchboard', subcategory: 'ATS Accessories', description: 'Phase Failure Relay', unitPrice: 120, labourHours: 0.5 },
  });
  await prisma.catalogItem.upsert({
    where: { partNumber_brand: { partNumber: 'LV429358', brand: 'Schneider Electric' } },
    update: { unitPrice: 90, labourHours: 0.5 },
    create: { partNumber: 'LV429358', brand: 'Schneider Electric', category: 'Switchboard', subcategory: 'ATS Accessories', description: 'Bridging Bars 250A', unitPrice: 90, labourHours: 0.5 },
  });

  const qNum = await generateNextQuoteNumber();
  const quote = await prisma.quote.create({
    data: { quoteNumber: qNum, clientName: 'ATS Test', status: 'DRAFT' },
  });
  const board = await prisma.board.create({
    data: { quoteId: quote.id, name: 'ATS-BOARD', type: 'Main Switchboard (MSB)' },
  });

  const atsBreaker = await prisma.item.create({
    data: {
      boardId: board.id,
      category: 'Switchboard',
      subcategory: 'Circuit Breakers',
      name: 'BLV429632/29642',
      partNumber: 'BLV429632/29642',
      quantity: 1,
      unitPrice: 1500,
      labourHours: 2,
      cost: 1500,
    },
  });

  await AutomationService.applyAtsRules(board.id);
  let items = await prisma.item.findMany({ where: { boardId: board.id } });
  assert.ok(items.some((i) => i.partNumber === '29472'), 'ATS Logic Panel must be added');
  assert.ok(items.some((i) => i.partNumber === 'RM17TG00'), 'ATS PFR must be added');

  // Remove ATS breaker and re-run applyAtsRules -> orphans must be cleaned up
  await prisma.item.delete({ where: { id: atsBreaker.id } });
  await AutomationService.applyAtsRules(board.id);
  items = await prisma.item.findMany({ where: { boardId: board.id } });
  assert.equal(items.some((i) => i.partNumber === '29472'), false, 'Orphaned ATS Logic Panel must be removed');
  assert.equal(items.some((i) => i.partNumber === 'RM17TG00'), false, 'Orphaned ATS PFR must be removed');
});

test('DB Integration: Preselection auto-creates CT busbar AND Busbar Insulation on initial sync (Custom & Cubic)', async () => {
  const { syncBoardItems } = await import('@/lib/board-item-service');

  // Seed additional catalog items for Custom/Cubic preselection + busbars + WC metering
  const extraCatalog = [
    { partNumber: '1A-TIERS', brand: 'Chadwick', category: 'Basics', subcategory: 'Cubic Switchboard Enclosures (includes busbar supports)', description: 'Cubic Tiers', unitPrice: 1500, labourHours: 6 },
    { partNumber: '1A-COMPARTMENTS', brand: 'Chadwick', category: 'Basics', subcategory: 'Cubic Switchboard Enclosures (includes busbar supports)', description: 'Cubic Compartments', unitPrice: 300, labourHours: 1.2 },
    { partNumber: '1A-50KA', brand: 'Chadwick', category: 'Basics', subcategory: 'Cubic Switchboard Enclosures (includes busbar supports)', description: 'Over 50kA Upgrade', unitPrice: 0, labourHours: 0 },
    { partNumber: '1A-COLOUR', brand: 'Chadwick', category: 'Basics', subcategory: 'Cubic Switchboard Enclosures (includes busbar supports)', description: 'Non Standard Colour', unitPrice: 80, labourHours: 0.1 },
    { partNumber: '1B-800MM', brand: 'Chadwick', category: 'Basics', subcategory: 'Custom Enclosure', description: '800mm Depth', unitPrice: 1000, labourHours: 0.5, isSheetmetal: true },
    { partNumber: '1B-DOORS', brand: 'Chadwick', category: 'Basics', subcategory: 'Custom Enclosure', description: 'Extra Doors Over', unitPrice: 400, labourHours: 1, isSheetmetal: true },
    { partNumber: 'MISC-DELIVERY-HIAB', brand: 'Chadwick', category: 'Basics', subcategory: 'Misc', description: 'HIAB Delivery', unitPrice: 650, labourHours: 0 },
    { partNumber: 'MISC-CABLE-TRAY', brand: 'Chadwick', category: 'Basics', subcategory: 'Misc', description: 'Cable Tray', unitPrice: 120, labourHours: 0.5 },
    { partNumber: 'MISC-SITE-RECONNECTION', brand: 'Chadwick', category: 'Basics', subcategory: 'Misc', description: 'Site Reconnection', unitPrice: 800, labourHours: 4 },
    { partNumber: 'BB-800A-2', brand: 'Chadwick', category: 'Busbar', subcategory: 'Main Busbar', description: '800A Custom Busbar', unitPrice: 0, labourHours: 2, isCopperPriced: true, totalCopperWeightKgPerMeter: 15 },
    { partNumber: 'BBC-1800A', brand: 'Chadwick', category: 'Basics', subcategory: 'Cubic Busbars', description: '1800A Cubic Busbar', unitPrice: 0, labourHours: 4, isCopperPriced: true, totalCopperWeightKgPerMeter: 40 },
    { partNumber: 'CT-2000A', brand: 'Chadwick', category: 'Switchboard', subcategory: 'CT Metering', description: 'CT 2000A Labour', unitPrice: 0, labourHours: 5 },
    { partNumber: 'CT-U-TYPE', brand: 'Chadwick', category: 'Switchboard', subcategory: 'CT Metering', description: 'Type U CTs', unitPrice: 600, labourHours: 2 },
    { partNumber: '100A-PANEL', brand: 'Chadwick', category: 'Switchboard', subcategory: 'Whole Current', description: '100A Meter Panel', unitPrice: 180, labourHours: 1 },
    { partNumber: '100A-NEUTRAL-LINK', brand: 'Chadwick', category: 'Switchboard', subcategory: 'Whole Current', description: '100A Neutral Link', unitPrice: 35, labourHours: 0.2 },
    { partNumber: '100A-FUSE', brand: 'Chadwick', category: 'Switchboard', subcategory: 'Whole Current', description: '100A Fuse', unitPrice: 45, labourHours: 0.25 },
    { partNumber: '100A-MCB-3PH', brand: 'Chadwick', category: 'Switchboard', subcategory: 'Whole Current', description: '100A 3Ph MCB', unitPrice: 120, labourHours: 0.5 },
    { partNumber: '100A-WIRING-3PH', brand: 'Chadwick', category: 'Switchboard', subcategory: 'Whole Current', description: '100A 3Ph Wiring', unitPrice: 90, labourHours: 1 },
    { partNumber: '100A-CHASSIS-18', brand: 'Chadwick', category: 'Switchboard', subcategory: 'Whole Current', description: '18-Way Fuse Chassis', unitPrice: 260, labourHours: 1 },
  ];

  for (const item of extraCatalog) {
    await prisma.catalogItem.upsert({
      where: { partNumber_brand: { partNumber: item.partNumber, brand: item.brand } },
      update: item,
      create: item,
    });
  }

  const qNum = await generateNextQuoteNumber();
  const quote = await prisma.quote.create({
    data: { quoteNumber: qNum, clientName: 'Preselection Parity Test', status: 'DRAFT' },
  });

  // 1. Cubic board with CT Metering = Yes, >50kA, Non-Standard Colour, Air Insulation (default)
  const cubicBoard = await createBoard({
    quoteId: quote.id,
    name: '5MSB1-CUBIC',
    type: 'Main Switchboard (MSB)',
    config: {
      location: 'Indoor',
      ipRating: 'IP42',
      form: 'Form 3b',
      faultRating: '50kA',
      currentRating: '2000A',
      enclosureType: 'Cubic',
      tierCount: 4,
      totalCompartments: 16,
      isOver50kA: 'Yes',
      isNonStandardColour: 'Yes',
      ctMetering: 'Yes',
      meterPanel: 'Yes',
      ctAssemblies: [{ rating: '2000A', quantity: 1 }],
      insulationLevel: 'air',
      boardWidth: 4800,
      shippingSections: 2,
    },
  });

  const cubicItems = await prisma.item.findMany({ where: { boardId: cubicBoard.id } });
  const getCubic = (name: string) => cubicItems.find((i) => i.name === name || i.partNumber === name);

  assert.equal(Number(getCubic('1A-TIERS')?.quantity), 4, 'Cubic tiers = 4');
  assert.equal(Number(getCubic('1A-COMPARTMENTS')?.quantity), 16, 'Cubic compartments = 16');
  // 1A-50KA: (16 * 300) / 4 = 1200, labour = 1200 / 250 = 4.8
  assert.equal(Number(getCubic('1A-50KA')?.unitPrice), 1200, '1A-50KA formula price');
  assert.equal(Number(getCubic('1A-50KA')?.labourHours), 4.8, '1A-50KA formula labour');
  assert.equal(Number(getCubic('1A-COLOUR')?.quantity), 16, '1A-COLOUR qty = compartments');
  assert.equal(Number(getCubic('MISC-DELIVERY-HIAB')?.quantity), 1, 'Multi-tier uses HIAB delivery');
  assert.equal(Number(getCubic('MISC-SITE-RECONNECTION')?.quantity), 1, 'Width > 4000mm triggers site reconnection');
  assert.equal(Number(getCubic('BBC-1800A')?.quantity), 1, 'Cubic 2000A CT metering adds BBC-1800A');

  // CRITICAL: Busbar Insulation MUST be created on initial preselection when CT busbar is added!
  const cubicIns = getCubic('Busbar Insulation');
  assert.ok(cubicIns, 'Busbar Insulation must exist on initial preselection when CT busbar is auto-added');
  assert.ok(Number(cubicIns.unitPrice) > 0, 'Busbar Insulation must have positive copper-derived material cost');
  assert.ok(Number(cubicIns.labourHours) > 0, 'Busbar Insulation must have positive labour hours');

  // Switching insulationLevel to 'none' must remove Busbar Insulation
  const cubicCfg = JSON.parse(cubicBoard.config || '{}');
  await syncBoardItems(cubicBoard.id, { ...cubicCfg, insulationLevel: 'none' }, { forceTiers: false });
  const afterNone = await prisma.item.findMany({ where: { boardId: cubicBoard.id } });
  assert.equal(afterNone.some((i) => i.name === 'Busbar Insulation'), false, 'insulationLevel=none removes Busbar Insulation');

  // 2. Custom board with Base, 800mm depth, Doors Over, Cable Zones, Whole Current 3ph x 3 (9 fuses -> 18-way chassis), NO CT
  const customBoard = await createBoard({
    quoteId: quote.id,
    name: 'DB-CUSTOM-WC',
    type: 'Distribution Board (DB)',
    config: {
      location: 'Outdoor',
      ipRating: 'IP56',
      form: 'Form 2',
      faultRating: '25kA',
      currentRating: '2000A',
      includesAcbs: 'Yes',
      enclosureType: 'Custom',
      enclosureDepth: '800',
      tierCount: 2,
      totalCompartments: 6,
      baseRequired: 'Yes',
      extraForDoorsOver: true,
      cableZones: 'Yes',
      cableZoneCount: 2,
      ctMetering: 'No',
      meterPanel: 'No',
      wholeCurrentMetering: 'Yes',
      wholeCurrentMeters: [{ type: '100A wiring 3-phase', quantity: 3 }],
    },
  });

  const customItems = await prisma.item.findMany({ where: { boardId: customBoard.id } });
  const getCustom = (name: string) => customItems.find((i) => i.name === name || i.partNumber === name);

  assert.equal(Number(getCustom('1B-TIERS-400')?.quantity), 2);
  assert.equal(Number(getCustom('1B-TIERS-400')?.unitPrice), 1400, '>1 tier = $1400/tier');
  assert.equal(Number(getCustom('1B-COMPARTMENTS')?.quantity), 6);
  // Base formula: (200 + 2*200) / 2 = 300 per tier
  assert.equal(Number(getCustom('1B-BASE')?.unitPrice), 300, '1B-BASE formula unit price');
  assert.equal(Number(getCustom('1B-800MM')?.unitPrice), 1000, '800mm depth = $1000/tier');
  assert.equal(Number(getCustom('1B-DOORS')?.quantity), 2, 'Extra doors over = tier count');
  assert.equal(Number(getCustom('MISC-CABLE-TRAY')?.quantity), 2, 'Cable zones = 2');
  // Whole current: 3 x 3ph => 9 fuses (>6 -> 1x 100A-CHASSIS-18)
  assert.equal(Number(getCustom('100A-FUSE')?.quantity), 9, '3x 3-phase WC meters = 9 fuses');
  assert.equal(Number(getCustom('100A-CHASSIS-18')?.quantity), 1, '9 fuses adds 1x 18-way fuse chassis');
  assert.equal(Number(getCustom('100A-PANEL')?.quantity), 3, '3 WC meters = 3 panels');
  // Preserve 2026-06-10 rule: without CT metering, no main board busbar auto-added
  assert.equal(customItems.some((i) => i.name.startsWith('BB-')), false, 'No auto main busbar when CT metering is No');
});

test('DB Integration: Composite items add, edit qty, duplicate board, revise quote, and remove parent cleanly', async () => {
  const { syncBoardItems } = await import('@/lib/board-item-service');
  const { prepareBoardCloneData } = await import('@/lib/board-service');

  // Seed composite parent + 2 children
  await prisma.catalogItem.upsert({
    where: { partNumber_brand: { partNumber: 'COMP-CHILD-A', brand: 'Chadwick' } },
    update: { unitPrice: 50, labourHours: 0.25 },
    create: { partNumber: 'COMP-CHILD-A', brand: 'Chadwick', category: 'Switchboard', subcategory: 'Composite Parts', description: 'Composite Child A', unitPrice: 50, labourHours: 0.25 },
  });
  await prisma.catalogItem.upsert({
    where: { partNumber_brand: { partNumber: 'COMP-CHILD-B', brand: 'Chadwick' } },
    update: { unitPrice: 120, labourHours: 0.5 },
    create: { partNumber: 'COMP-CHILD-B', brand: 'Chadwick', category: 'Switchboard', subcategory: 'Composite Parts', description: 'Composite Child B', unitPrice: 120, labourHours: 0.5 },
  });
  await prisma.catalogItem.upsert({
    where: { partNumber_brand: { partNumber: 'COMP-PARENT-1', brand: 'Chadwick' } },
    update: {
      components: [
        { partNumber: 'COMP-CHILD-A', quantity: 2 },
        { partNumber: 'COMP-CHILD-B', quantity: 1 },
      ],
    },
    create: {
      partNumber: 'COMP-PARENT-1',
      brand: 'Chadwick',
      category: 'Switchboard',
      subcategory: 'Assemblies',
      description: 'Composite Assembly Parent',
      unitPrice: 400,
      labourHours: 1,
      components: [
        { partNumber: 'COMP-CHILD-A', quantity: 2 },
        { partNumber: 'COMP-CHILD-B', quantity: 1 },
      ],
    },
  });

  const qNum = await generateNextQuoteNumber();
  const quote = await prisma.quote.create({
    data: { quoteNumber: qNum, clientName: 'Composite Lifecycle Test', status: 'DRAFT' },
  });

  const board = await createBoard({
    quoteId: quote.id,
    name: 'COMP-BOARD',
    type: 'Main Switchboard (MSB)',
    config: { enclosureType: 'Custom', tierCount: 1, currentRating: '400A', faultRating: '25kA', ctMetering: 'No', meterPanel: 'No' },
  });
  const cfg = JSON.parse(board.config || '{}');

  // 1. Add composite parent (qty 1) -> sync creates children (A=2, B=1)
  const parent = await prisma.item.create({
    data: {
      boardId: board.id,
      category: 'Switchboard',
      subcategory: 'Assemblies',
      name: 'COMP-PARENT-1',
      partNumber: 'COMP-PARENT-1',
      description: 'Composite Assembly Parent',
      quantity: 1,
      unitPrice: 400,
      labourHours: 1,
      cost: 400,
    },
  });

  await syncBoardItems(board.id, cfg, { forceTiers: false });
  let items = await prisma.item.findMany({ where: { boardId: board.id } });
  const childA1 = items.find((i) => i.partNumber === 'COMP-CHILD-A');
  const childB1 = items.find((i) => i.partNumber === 'COMP-CHILD-B');
  assert.equal(Number(childA1?.quantity), 2, 'Composite child A qty = 1 * 2');
  assert.equal(Number(childB1?.quantity), 1, 'Composite child B qty = 1 * 1');
  assert.equal(childA1?.systemTag, 'COMPOSITE');
  assert.equal(childA1?.isSystemManaged, true);

  // 2. Edit parent qty (1 -> 3) -> sync scales children (A=6, B=3)
  await prisma.item.update({
    where: { id: parent.id },
    data: { quantity: 3, cost: 1200 },
  });
  await syncBoardItems(board.id, cfg, { forceTiers: false });
  items = await prisma.item.findMany({ where: { boardId: board.id } });
  assert.equal(Number(items.find((i) => i.partNumber === 'COMP-CHILD-A')?.quantity), 6, 'Child A scaled to 6');
  assert.equal(Number(items.find((i) => i.partNumber === 'COMP-CHILD-B')?.quantity), 3, 'Child B scaled to 3');

  // 3. Duplicate board (exact clone) -> subsequent sync must NOT duplicate composite children
  const sourceBoard = await prisma.board.findUnique({ where: { id: board.id }, include: { items: true } });
  const clonedBoard = await prisma.board.create({
    data: {
      ...prepareBoardCloneData(sourceBoard!, { name: 'COMP-BOARD (Rev A)', order: 1, quoteId: quote.id }),
      items: {
        create: sourceBoard!.items.map((item) => ({
          category: item.category,
          subcategory: item.subcategory,
          name: item.name,
          description: item.description,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          labourHours: item.labourHours,
          cost: item.cost,
          notes: item.notes,
          isDefault: item.isDefault,
          isSheetmetal: item.isSheetmetal,
          isSystemManaged: item.isSystemManaged,
          systemTag: item.systemTag,
          partNumber: item.partNumber,
          productFrame: item.productFrame,
          mccbVariant: item.mccbVariant,
          systemRuleType: item.systemRuleType,
          manualQuantity: item.manualQuantity,
          requiredQty: item.requiredQty,
          autoAdded: item.autoAdded,
          isIncluded: item.isIncluded,
          mergeable: item.mergeable,
          order: item.order,
        })),
      },
    },
  });
  await syncBoardItems(clonedBoard.id, cfg, { forceTiers: false });
  const clonedItems = await prisma.item.findMany({ where: { boardId: clonedBoard.id } });
  assert.equal(clonedItems.filter((i) => i.partNumber === 'COMP-CHILD-A').length, 1, 'No duplicate Child A after board duplication + sync');
  assert.equal(Number(clonedItems.find((i) => i.partNumber === 'COMP-CHILD-A')?.quantity), 6);

  // 4. Revise quote (exact clone) -> subsequent sync must NOT duplicate composite children
  const revNumber = await generateRevisionNumber(quote.quoteNumber, quote.id);
  const revisedQuote = await prisma.quote.create({
    data: {
      quoteNumber: revNumber,
      revisionGroupId: quote.id,
      clientName: quote.clientName,
      status: 'DRAFT',
      boards: {
        create: [
          {
            ...prepareBoardCloneData(sourceBoard!),
            items: {
              create: sourceBoard!.items.map((item) => ({
                category: item.category,
                subcategory: item.subcategory,
                name: item.name,
                description: item.description,
                quantity: item.quantity,
                unitPrice: item.unitPrice,
                labourHours: item.labourHours,
                cost: item.cost,
                isDefault: item.isDefault,
                isSystemManaged: item.isSystemManaged,
                systemTag: item.systemTag,
                partNumber: item.partNumber,
                systemRuleType: item.systemRuleType,
              })),
            },
          },
        ],
      },
    },
    include: { boards: true },
  });
  const revisedBoardId = revisedQuote.boards[0].id;
  await syncBoardItems(revisedBoardId, cfg, { forceTiers: false });
  const revisedItems = await prisma.item.findMany({ where: { boardId: revisedBoardId } });
  assert.equal(revisedItems.filter((i) => i.partNumber === 'COMP-CHILD-A').length, 1, 'No duplicate Child A after quote revision + sync');
  assert.equal(Number(revisedItems.find((i) => i.partNumber === 'COMP-CHILD-A')?.quantity), 6);

  // 5. Remove composite parent -> sync cleans up orphaned composite children
  await prisma.item.delete({ where: { id: parent.id } });
  await syncBoardItems(board.id, cfg, { forceTiers: false });
  items = await prisma.item.findMany({ where: { boardId: board.id } });
  assert.equal(items.some((i) => i.partNumber === 'COMP-CHILD-A'), false, 'Orphaned Child A removed when parent deleted');
  assert.equal(items.some((i) => i.partNumber === 'COMP-CHILD-B'), false, 'Orphaned Child B removed when parent deleted');
});

test('DB Integration: Multi-product catalogue additions trigger dependencies, composite expansion, copper pricing and totals', async () => {
  const { syncBoardItems } = await import('@/lib/board-item-service');

  const qNum = await generateNextQuoteNumber();
  const quote = await prisma.quote.create({
    data: { quoteNumber: qNum, clientName: 'Catalogue Multi-Select Test', status: 'DRAFT' },
  });

  const board = await createBoard({
    quoteId: quote.id,
    name: 'MSB-CAT-SELECT',
    type: 'Main Switchboard (MSB)',
    config: {
      enclosureType: 'Custom',
      tierCount: 2,
      currentRating: '800A',
      faultRating: '36kA',
      ctMetering: 'No',
      meterPanel: 'No',
      insulationLevel: 'air',
    },
  });
  const cfg = JSON.parse(board.config || '{}');

  // Simulate multi-select catalogue add: 2x MCCB breaker, 2x composite assembly, 3m copper busbar
  await prisma.item.createMany({
    data: [
      {
        boardId: board.id,
        category: 'Switchboard',
        subcategory: 'Circuit Breakers',
        name: 'LV429630',
        partNumber: 'LV429630',
        description: 'NSX100F 100A',
        quantity: 2,
        unitPrice: 350,
        labourHours: 1,
        cost: 700,
        productFrame: 'NSX100-250',
      },
      {
        boardId: board.id,
        category: 'Switchboard',
        subcategory: 'Assemblies',
        name: 'COMP-PARENT-1',
        partNumber: 'COMP-PARENT-1',
        description: 'Composite Assembly Parent',
        quantity: 2,
        unitPrice: 400,
        labourHours: 1,
        cost: 800,
      },
      {
        boardId: board.id,
        category: 'Busbar',
        subcategory: 'Main Busbar',
        name: 'BB-800A',
        partNumber: 'BB-800A',
        description: '800A Copper Bar',
        quantity: 3,
        unitPrice: 225, // 15 kg/m * $15/kg
        labourHours: 2,
        cost: 675,
      },
    ],
  });

  await syncBoardItems(board.id, cfg, { forceTiers: false });
  await AutomationService.runBoardAutomationReconciliation(board.id);

  const items = await prisma.item.findMany({ where: { boardId: board.id } });
  const byKey = (k: string) => items.find((i) => i.partNumber === k || i.name === k);

  // Verify MCCB dependencies
  assert.equal(Number(byKey('LV429517')?.quantity), 4, '2x NSX100-250 adds 4 terminal shields');
  assert.equal(Number(byKey('LV429338T')?.quantity), 2, '2x NSX100-250 adds 2 rotary handles');
  // Verify composite children
  assert.equal(Number(byKey('COMP-CHILD-A')?.quantity), 4, '2x COMP-PARENT-1 expands 4x COMP-CHILD-A');
  assert.equal(Number(byKey('COMP-CHILD-B')?.quantity), 2, '2x COMP-PARENT-1 expands 2x COMP-CHILD-B');
  // Verify Busbar Insulation created from added 3m copper busbar
  const ins = byKey('Busbar Insulation');
  assert.ok(ins, 'Busbar Insulation must be generated after adding copper busbar');
  assert.ok(Number(ins.unitPrice) > 0, 'Busbar Insulation material cost must be positive');

  // Verify server-side pricing
  const fullQuote = await prisma.quote.findUnique({
    where: { id: quote.id },
    include: { boards: { include: { items: true } } },
  });
  const totals = await calculateQuoteTotalsServerSide(fullQuote);
  assert.ok(totals.grandTotals.sellPriceRounded > 0, 'Quote sell price must be positive');
  assert.ok(totals.grandTotals.labourHours > 0, 'Quote labour hours must be positive');
});

test('DB Integration: Workspace preference persists per user account via controlled migration and isolates accounts', async () => {
  const {
    getUserWorkspacePreference,
    setUserWorkspacePreference,
  } = await import('@/lib/user-preferences-service');

  const role = await prisma.role.upsert({
    where: { name: 'ESTIMATOR_TEST_ROLE' },
    update: {},
    create: { name: 'ESTIMATOR_TEST_ROLE', description: 'Disposable test role' },
  });

  const userA = await prisma.user.create({
    data: {
      email: 'estimator-a@example.test',
      name: 'Estimator A',
      password: 'hashed-test-password',
      roleId: role.id,
    },
  });
  const userB = await prisma.user.create({
    data: {
      email: 'estimator-b@example.test',
      name: 'Estimator B',
      password: 'hashed-test-password',
      roleId: role.id,
    },
  });

  // 1. Initial default is always classic for both accounts
  assert.equal(await getUserWorkspacePreference(userA.id), 'classic');
  assert.equal(await getUserWorkspacePreference(userB.id), 'classic');

  // 2. User A switches to 'new' -> persists in DB; User B remains 'classic' (strict isolation)
  assert.equal(await setUserWorkspacePreference(userA.id, 'new'), 'new');
  assert.equal(await getUserWorkspacePreference(userA.id), 'new');
  assert.equal(await getUserWorkspacePreference(userB.id), 'classic', 'Account B must remain isolated from Account A');

  // 3. Re-reading via raw Prisma confirms column is persisted via migration (no runtime DDL)
  const freshA = await prisma.user.findUnique({ where: { id: userA.id } });
  const freshB = await prisma.user.findUnique({ where: { id: userB.id } });
  assert.equal(freshA?.workspacePreference, 'new');
  assert.equal(freshB?.workspacePreference, 'classic');
});

test('DB Integration: Revision creation clones boards with null Json columns and DOCX export renders valid document', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const PizZip = (await import('pizzip')).default;
  const Docxtemplater = (await import('docxtemplater')).default;
  const { prepareBoardCloneData } = await import('@/lib/board-service');
  const { generateRevisionNumber } = await import('@/lib/quote-numbering');
  const { DocxGenerator } = await import('@/lib/docx-generator');
  const { getGlobalSettings } = await import('@/lib/settings-service');

  const client = await prisma.client.create({
    data: { name: 'Acme Test Client Pty Ltd' },
  });
  const contact = await prisma.contact.create({
    data: { name: 'Alex Estimator', email: 'alex@acme.test', clientId: client.id },
  });

  const baseQuote = await prisma.quote.create({
    data: {
      quoteNumber: 'Q26-9901',
      revision: 0,
      revisionGroupId: 'rev-group-9901',
      clientName: 'Alex Estimator',
      clientCompany: 'Acme Test Client Pty Ltd',
      clientId: client.id,
      contactId: contact.id,
      projectRef: 'Disposable Revision & Export Test',
      status: 'DRAFT',
      boards: {
        create: [
          {
            name: 'MSB-REV-1',
            type: 'Main Switchboard (MSB)',
            config: JSON.stringify({
              enclosureType: 'Custom',
              currentRating: '800A',
              ipRating: 'IP42',
              faultRating: '36kA',
              form: 'Form 3b',
            }),
            useCustomDescription: true,
            customDescription: 'Verified Custom Bullet Alpha\nVerified Custom Bullet Beta',
            items: {
              create: [
                {
                  category: 'Basics',
                  subcategory: 'Outdoor & Custom Switchboard Enclosures',
                  name: '1B-TIERS-400',
                  description: 'Custom 400mm Tier',
                  quantity: 2,
                  unitPrice: 1400,
                  labourHours: 1,
                  cost: 2800,
                  isSheetmetal: true,
                },
              ],
            },
          },
        ],
      },
    },
    include: {
      boards: { include: { items: true } },
    },
  });

  const newQuoteNumber = await generateRevisionNumber(baseQuote.quoteNumber);
  const revisionNumber = (baseQuote.revision || 0) + 1;
  assert.equal(revisionNumber, 1);
  assert.ok(newQuoteNumber.startsWith('Q26-9901'));

  const revisedQuote = await prisma.quote.create({
    data: {
      quoteNumber: newQuoteNumber,
      revision: revisionNumber,
      revisionGroupId: baseQuote.revisionGroupId,
      clientName: baseQuote.clientName,
      clientCompany: baseQuote.clientCompany,
      clientId: baseQuote.clientId,
      contactId: baseQuote.contactId,
      projectRef: baseQuote.projectRef,
      status: 'DRAFT',
      boards: {
        create: baseQuote.boards.map((board: any) =>
          prepareBoardCloneData(
            {
              ...board,
              // Explicitly simulate legacy null Json values that previously triggered PrismaClientValidationError
              descriptionOptions: null,
              reviewedCategories: null,
            },
            {
              items: {
                create: board.items.map(
                  ({ id: _id, boardId: _bid, createdAt: _c, updatedAt: _u, ...itemRest }: any) =>
                    itemRest
                ),
              },
            }
          )
        ),
      },
    },
    include: {
      boards: { include: { items: true } },
    },
  });

  assert.equal(revisedQuote.revision, 1);
  assert.equal(revisedQuote.clientId, client.id);
  assert.equal(revisedQuote.contactId, contact.id);
  assert.equal(revisedQuote.boards.length, 1);
  assert.equal(revisedQuote.boards[0].items.length, 1);
  assert.equal(revisedQuote.boards[0].useCustomDescription, true);

  // Verify DOCX export renders a valid OpenXML ZIP archive containing the revised quote number and custom bullets
  const settings = await getGlobalSettings();
  const calculated = await calculateQuoteTotalsServerSide(revisedQuote);
  const enrichedQuote = {
    ...revisedQuote,
    totals: { sellPrice: calculated.grandTotals.sellPriceRounded },
    boards: revisedQuote.boards.map((b: any) => ({
      ...b,
      totalSellPrice: calculated.boardTotals[b.id]?.sellPriceRounded || 0,
    })),
  };
  const docxData = DocxGenerator.prepareData(enrichedQuote as any, settings as any);
  const templatePath = path.join(
    process.cwd(),
    'public',
    'templates',
    'Estimating Standard Tender Template (2026).docx'
  );
  const templateBuf = fs.readFileSync(templatePath);
  const zip = new PizZip(templateBuf);
  const doc = new Docxtemplater(zip, { paragraphLoop: true, linebreaks: true });
  doc.render(docxData);
  const outBuf = doc.getZip().generate({ type: 'nodebuffer', compression: 'DEFLATE' });

  // Validate ZIP magic bytes PK\x03\x04
  assert.equal(outBuf[0], 0x50);
  assert.equal(outBuf[1], 0x4b);
  assert.equal(outBuf[2], 0x03);
  assert.equal(outBuf[3], 0x04);

  const renderedZip = new PizZip(outBuf);
  const docXml = renderedZip.file('word/document.xml')?.asText() || '';
  assert.ok(docXml.includes('Disposable Revision &amp; Export Test'), 'Rendered DOCX must include projectName');
  assert.ok(docXml.includes('Alex Estimator'), 'Rendered DOCX must include clientName');
  assert.ok(docXml.includes('MSB-REV-1'), 'Rendered DOCX must include boardTitle');
  assert.ok(docXml.includes('Verified Custom Bullet Alpha'), 'Rendered DOCX must include custom edited bullets');
});
