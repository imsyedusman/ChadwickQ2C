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
