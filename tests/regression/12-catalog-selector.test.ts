import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  CATALOG_CATEGORIES,
  CatalogProduct,
  buildCategoryTree,
  filterAndSortMccbProducts,
  filterPowerMeterProducts,
  getAvailableBrands,
  getDependencyHint,
  groupSearchResults,
  isMccbContext,
  isPowerMeterContext,
  parseCompositeComponents,
} from '@/lib/catalog-selector-utils';

test('Catalogue Selector: enforces exact category order Basics, Switchgear, Busbar', () => {
  assert.deepEqual(
    CATALOG_CATEGORIES.map((c) => c.label),
    ['Basics', 'Switchgear', 'Busbar']
  );
  assert.deepEqual(
    CATALOG_CATEGORIES.map((c) => c.id),
    ['Basics', 'Switchboard', 'Busbar']
  );
});

test('Catalogue Selector: builds clean hierarchical category tree preserving Switchgear ordering', () => {
  const tree = buildCategoryTree(
    [
      'Miscellaneous > Fuses',
      'Miscellaneous > Power Metering',
      'Miscellaneous > Contactor',
      'Switches > Isolators',
      'Circuit Breakers > MCCB > 50kA ELECT',
      'Circuit Breakers > ACB',
    ],
    'Switchboard'
  );

  assert.deepEqual(tree.l1Options, ['Circuit Breakers', 'Switches', 'Miscellaneous']);
  assert.deepEqual(tree.l2ByL1['Miscellaneous'], ['Contactor', 'Power Metering', 'Fuses']);
  assert.equal(isMccbContext('Switchboard', 'Circuit Breakers', 'MCCB'), true);
  assert.equal(isMccbContext('Basics', 'Circuit Breakers', 'MCCB'), false);
  assert.equal(isPowerMeterContext('Miscellaneous', 'Power Metering', null), true);
  assert.equal(isPowerMeterContext('Circuit Breakers', 'MCCB', null), false);
});

test('Catalogue Selector: preserves all MCCB specialised filters (Item Type, Breaking Capacity, Configuration) and sorting', () => {
  const mccbProducts: CatalogProduct[] = [
    {
      id: 'm1',
      partNumber: 'LV431630',
      description: 'NSX250N 250A 50kA Electronic Breaker',
      brand: 'Schneider Electric',
      category: 'Switchboard',
      subcategory: 'Circuit Breakers > MCCB > 50kA ELECT',
      unitPrice: 890,
      labourHours: 1.5,
      productFrame: 'NSX100-250',
    },
    {
      id: 'm2',
      partNumber: 'LV429630',
      description: 'NSX100F 100A 36kA TM Breaker',
      brand: 'Schneider Electric',
      category: 'Switchboard',
      subcategory: 'Circuit Breakers > MCCB > 36kA TM',
      unitPrice: 350,
      labourHours: 1,
      productFrame: 'NSX100-250',
    },
    {
      id: 'm3',
      partNumber: 'LV429004',
      description: 'MicroLogic 2.2 Electronic Trip Unit 100A',
      brand: 'Schneider Electric',
      category: 'Switchboard',
      subcategory: 'Circuit Breakers > MCCB > Trip Units',
      unitPrice: 240,
      labourHours: 0.5,
      mccbRole: 'TRIP_UNIT',
    },
  ];

  // Default: sorted by kA ascending (Trip unit kA=0 first, then 36kA, then 50kA)
  const all = filterAndSortMccbProducts(mccbProducts, {
    itemType: 'All',
    capacity: 'All',
    configType: 'All',
  });
  assert.deepEqual(all.map((i) => i.id), ['m3', 'm2', 'm1']);

  // Breakers only + 50kA
  const fiftyKaBreakers = filterAndSortMccbProducts(mccbProducts, {
    itemType: 'Breakers',
    capacity: '50KA',
    configType: 'All',
  });
  assert.deepEqual(fiftyKaBreakers.map((i) => i.id), ['m1']);

  // Trip Units only (capacity filter is bypassed for Trip Units, matching Classic)
  const tripUnits = filterAndSortMccbProducts(mccbProducts, {
    itemType: 'Trip Units',
    capacity: '50KA',
    configType: 'ELECT',
  });
  assert.deepEqual(tripUnits.map((i) => i.id), ['m3']);

  // Thermal Magnetic only
  const tmOnly = filterAndSortMccbProducts(mccbProducts, {
    itemType: 'Breakers',
    capacity: 'All',
    configType: 'TM',
  });
  assert.deepEqual(tmOnly.map((i) => i.id), ['m2']);
});

test('Catalogue Selector: preserves Power Metering Brand & Meter Type filters (supplier-agnostic)', () => {
  const meters: CatalogProduct[] = [
    {
      id: 'p1',
      partNumber: 'METSEPM5350',
      description: 'PM5350 Digital Power Meter',
      brand: 'Schneider Electric',
      category: 'Switchboard',
      subcategory: 'Miscellaneous > Power Metering',
      unitPrice: 650,
      labourHours: 1,
      meterType: 'Digital',
    },
    {
      id: 'p2',
      partNumber: 'NHP-ANA-1',
      description: 'Analogue Ammeter 96x96',
      brand: 'nhp',
      category: 'Switchboard',
      subcategory: 'Miscellaneous > Power Metering',
      unitPrice: 95,
      labourHours: 0.5,
      meterType: 'Analogue',
    },
    {
      id: 'p3',
      partNumber: 'IPD-SPEC-1',
      description: 'Legacy Special Meter',
      brand: 'IPD',
      category: 'Switchboard',
      subcategory: 'Miscellaneous > Power Metering',
      unitPrice: 210,
      labourHours: 0.5,
      meterType: null, // Legacy null maps to Special
    },
  ];

  const brands = getAvailableBrands(meters);
  assert.equal(brands.length, 3);
  assert.ok(brands.includes('NHP'));
  assert.ok(brands.includes('IPD'));
  assert.ok(brands.includes('Schneider Electric'));

  assert.deepEqual(
    filterPowerMeterProducts(meters, { brand: 'All', meterType: 'Digital' }).map((m) => m.id),
    ['p1']
  );
  assert.deepEqual(
    filterPowerMeterProducts(meters, { brand: 'NHP', meterType: 'Analogue' }).map((m) => m.id),
    ['p2']
  );
  assert.deepEqual(
    filterPowerMeterProducts(meters, { brand: 'All', meterType: 'Special' }).map((m) => m.id),
    ['p3']
  );
});

test('Catalogue Selector: parses composite assemblies and surfaces dependency hints + search groups', () => {
  const compositeItem: CatalogProduct = {
    id: 'c1',
    partNumber: 'COMP-PARENT-1',
    description: 'Prewired Control Assembly',
    brand: 'Chadwick',
    category: 'Switchboard',
    subcategory: 'Assemblies',
    unitPrice: 400,
    labourHours: 1,
    components: JSON.stringify([
      { partNumber: 'COMP-CHILD-A', quantity: 2 },
      { partNumber: 'COMP-CHILD-B', quantity: 1 },
    ]),
    supplierMeta: {
      provider: 'external-api',
      stockStatus: 'In stock',
      leadTimeDays: 2,
    },
  };

  const comps = parseCompositeComponents(compositeItem.components);
  assert.equal(comps.length, 2);
  assert.deepEqual(comps[0], { partNumber: 'COMP-CHILD-A', quantity: 2, description: undefined });
  assert.match(getDependencyHint(compositeItem) || '', /2 linked components/);

  const grouped = groupSearchResults(
    [
      compositeItem,
      {
        id: 'b1',
        partNumber: 'BB-800A',
        description: '800A Copper Busbar COMP',
        category: 'Busbar',
        subcategory: 'Main Busbar',
        unitPrice: 0,
        labourHours: 2,
      },
    ],
    'COMP'
  );
  assert.equal(grouped.topHits.length, 1);
  assert.equal(grouped.topHits[0].partNumber, 'COMP-PARENT-1');
  assert.equal(grouped.busbar.length, 1);
});

test('Catalogue Selector UI: viewport-bounded dimensions, Inter exclusively, progressive filters, supplier-agnostic', () => {
  const drawerSrc = fs.readFileSync(
    path.join(process.cwd(), 'components', 'QuoteBuilder', 'NewWorkspace', 'SmartCatalogDrawer.tsx'),
    'utf8'
  );

  // Consistent width and a height bounded by the available viewport
  assert.match(drawerSrc, /w-\[1040px\]/);
  assert.match(drawerSrc, /max-h-\[calc\(100dvh-2rem\)\]/);
  // Inter exclusively (zero font-mono)
  assert.doesNotMatch(drawerSrc, /font-mono/);
  // No hardcoded supplier coupling in UI component
  assert.doesNotMatch(drawerSrc, /Schneider/);
  // Required capabilities present
  assert.match(drawerSrc, /Recently used/);
  assert.match(drawerSrc, /Assembly components/);
  assert.match(drawerSrc, /Busbar insulation/);
  assert.match(drawerSrc, /Breaking capacity/);
  assert.match(drawerSrc, /Meter type/);
  assert.match(drawerSrc, /Add \$\{selectedEntries\.length\}/);
});
