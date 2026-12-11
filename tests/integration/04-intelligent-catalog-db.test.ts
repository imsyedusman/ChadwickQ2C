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
import {
  mergeCatalogSearchIntents,
  parseCatalogQueryDeterministically,
  retrieveCatalogProductsFromDb,
  runIntelligentCatalogSearch,
} from '@/lib/catalog-retrieval';

async function seedIntelligentCatalogFixtures() {
  const items = [
    {
      partNumber: 'ICR-LV431630',
      brand: 'Schneider Electric',
      category: 'Switchboard',
      subcategory: 'Circuit Breakers > MCCB > 36kA TM',
      description: 'NSX250F 250A 3P 36kA Thermal Magnetic MCCB',
      unitPrice: 680,
      labourHours: 1.5,
      mccbRole: 'BREAKER',
      productFrame: 'NSX100-250',
    },
    {
      partNumber: 'ICR-LV431830',
      brand: 'Schneider Electric',
      category: 'Switchboard',
      subcategory: 'Circuit Breakers > MCCB > 50kA ELECT',
      description: 'NSX250N 250A 4P 50kA Electronic MicroLogic MCCB',
      unitPrice: 940,
      labourHours: 1.75,
      mccbRole: 'BREAKER',
      productFrame: 'NSX100-250',
    },
    {
      partNumber: 'ICR-TRIP-250E',
      brand: 'Schneider Electric',
      category: 'Switchboard',
      subcategory: 'Circuit Breakers > MCCB > Trip Units',
      description: 'MicroLogic 2.2 250A 3P Electronic Trip Unit',
      unitPrice: 310,
      labourHours: 0.5,
      mccbRole: 'TRIP_UNIT',
      productFrame: 'NSX100-250',
    },
    {
      partNumber: 'ICR-BASE-250F3',
      brand: 'Schneider Electric',
      category: 'Switchboard',
      subcategory: 'Circuit Breakers > MCCB > Bases',
      description: 'NSX250F 250A 3P 36kA Basic Frame',
      unitPrice: 420,
      labourHours: 1.0,
      mccbRole: 'BASE',
      mccbVariant: 'F3',
      productFrame: 'NSX100-250',
    },
    {
      partNumber: 'ICR-PM5350-COMP',
      brand: 'NHP',
      category: 'Switchboard',
      subcategory: 'Miscellaneous > Power Metering',
      description: 'Digital Multifunction Power Meter Assembly with CTs',
      unitPrice: 790,
      labourHours: 1.25,
      meterType: 'Digital',
      components: [
        { partNumber: 'ICR-CT-250', quantity: 3, description: '250/5A Current Transformer' },
        { partNumber: 'ICR-FUSE-2A', quantity: 3, description: '2A Metering Fuse' },
      ],
    },
  ];

  for (const item of items) {
    await prisma.catalogItem.upsert({
      where: {
        partNumber_brand: {
          partNumber: item.partNumber,
          brand: item.brand,
        },
      },
      update: {
        category: item.category,
        subcategory: item.subcategory,
        description: item.description,
        unitPrice: item.unitPrice,
        labourHours: item.labourHours,
        mccbRole: item.mccbRole ?? null,
        mccbVariant: item.mccbVariant ?? null,
        productFrame: item.productFrame ?? null,
        meterType: item.meterType ?? null,
        components: item.components ?? undefined,
      },
      create: {
        partNumber: item.partNumber,
        brand: item.brand,
        category: item.category,
        subcategory: item.subcategory,
        description: item.description,
        unitPrice: item.unitPrice,
        labourHours: item.labourHours,
        mccbRole: item.mccbRole ?? null,
        mccbVariant: item.mccbVariant ?? null,
        productFrame: item.productFrame ?? null,
        meterType: item.meterType ?? null,
        components: item.components ?? undefined,
      },
    });
  }

  await prisma.mccbTripBaseRule.upsert({
    where: {
      tripPartNumber_variant: {
        tripPartNumber: 'ICR-TRIP-250E',
        variant: 'F3',
      },
    },
    update: { basePartNumber: 'ICR-BASE-250F3' },
    create: {
      tripPartNumber: 'ICR-TRIP-250E',
      variant: 'F3',
      basePartNumber: 'ICR-BASE-250F3',
    },
  });
}

test('DB Integration (Intelligent Catalogue): exact SKU, natural language, follow-up refinement, composites, MCCB pairing and nonexistent guard', async () => {
  await seedIntelligentCatalogFixtures();

  // 1. Exact SKU match prioritised at #1 with zero AI call
  const exactRes = await runIntelligentCatalogSearch({
    query: 'ICR-LV431630',
    useAi: false,
    limit: 10,
  });
  assert.equal(exactRes.mode, 'deterministic');
  assert.ok(exactRes.results.length >= 1);
  assert.equal(exactRes.results[0].partNumber, 'ICR-LV431630');
  assert.ok(exactRes.results[0].matchReasons.some((r) => /exact sku/i.test(r)));

  // 2. Natural language multi-attribute retrieval
  const nlRes = await runIntelligentCatalogSearch({
    query: '250A 3P 36kA thermal magnetic MCCB',
    useAi: false,
    limit: 10,
  });
  assert.ok(nlRes.results.length >= 1);
  assert.equal(nlRes.results[0].partNumber, 'ICR-LV431630');
  assert.equal(nlRes.results[0].unitPrice, 680);

  // 3. Follow-up refinement merges previousIntent and switches top match to 50kA 4P electronic
  const refinedIntent = mergeCatalogSearchIntents(
    nlRes.interpretedIntent,
    parseCatalogQueryDeterministically('make it 50kA 4P electronic'),
    'make it 50kA 4P electronic'
  );
  const refinedResults = await retrieveCatalogProductsFromDb({ intent: refinedIntent, limit: 10 });
  assert.ok(refinedResults.length >= 1);
  assert.equal(refinedResults[0].partNumber, 'ICR-LV431830');
  assert.equal(refinedResults[0].unitPrice, 940);

  // 4. Composite assembly retrieval includes component breakdown & dependency hint
  const compRes = await runIntelligentCatalogSearch({
    query: 'NHP digital power meter composite assembly',
    useAi: false,
    limit: 10,
  });
  assert.ok(compRes.results.length >= 1);
  assert.equal(compRes.results[0].partNumber, 'ICR-PM5350-COMP');
  assert.equal(compRes.results[0].isComposite, true);
  assert.equal(compRes.results[0].compositeComponents.length, 2);

  // 5. MCCB trip/base pairing rule surfaced from PostgreSQL
  const tripRes = await retrieveCatalogProductsFromDb({
    intent: parseCatalogQueryDeterministically('ICR-TRIP-250E'),
    boardMccbVariant: 'F3',
    limit: 5,
  });
  assert.equal(tripRes.length, 1);
  assert.equal(tripRes[0].pairedBasePartNumber, 'ICR-BASE-250F3');
  assert.ok(tripRes[0].dependencies.some((d) => d.includes('ICR-BASE-250F3')));

  // 6. Ambiguous query surfaces missing specification clarifications
  const ambiguousRes = await runIntelligentCatalogSearch({
    query: '250A MCCB',
    useAi: false,
    limit: 10,
  });
  assert.ok(ambiguousRes.clarifications.length > 0, 'Should request missing kA or poles clarification');

  // 7. Nonexistent product returns 0 results (never invented)
  const nonexistentRes = await runIntelligentCatalogSearch({
    query: '99999A quantum flux capacitor breaker',
    useAi: false,
    limit: 10,
  });
  assert.equal(nonexistentRes.results.length, 0, 'Must return zero rows for nonexistent products');
});
