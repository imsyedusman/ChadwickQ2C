import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { assertIsolatedEnvironment } from './helpers/in-memory-prisma';
import {
  parseCatalogQueryDeterministically,
  mergeCatalogSearchIntents,
  scoreAndRankCatalogCandidates,
  interpretCatalogSearchWithAi,
  isPureSkuQuery,
  type CatalogCandidateRecord,
} from '@/lib/catalog-retrieval';
import { DEFAULT_AI_CONFIG } from '@/lib/ai-settings-service';

const SAMPLE_CATALOG: CatalogCandidateRecord[] = [
  {
    id: 'cat-1',
    partNumber: 'LV429630',
    description: 'NSX100F 100A 3P 36kA TM-D MCCB',
    brand: 'Schneider Electric',
    category: 'Switchboard',
    subcategory: 'Circuit Breakers > MCCB > 36kA TM',
    unitPrice: 350,
    labourHours: 1,
    productFrame: 'NSX100-250',
    mccbRole: 'BREAKER',
    mccbVariant: 'F3',
  },
  {
    id: 'cat-2',
    partNumber: 'LV431630',
    description: 'NSX250F 250A 3P 36kA MicroLogic 2.2 Electronic MCCB',
    brand: 'Schneider Electric',
    category: 'Switchboard',
    subcategory: 'Circuit Breakers > MCCB > 36kA ELECT',
    unitPrice: 890,
    labourHours: 1.5,
    productFrame: 'NSX100-250',
    mccbRole: 'BREAKER',
    mccbVariant: 'F3',
  },
  {
    id: 'cat-3',
    partNumber: 'LV431830',
    description: 'NSX250N 250A 4P 50kA MicroLogic 2.2 Electronic MCCB',
    brand: 'Schneider Electric',
    category: 'Switchboard',
    subcategory: 'Circuit Breakers > MCCB > 50kA ELECT',
    unitPrice: 1120,
    labourHours: 1.5,
    productFrame: 'NSX100-250',
    mccbRole: 'BREAKER',
    mccbVariant: 'N3',
  },
  {
    id: 'cat-4',
    partNumber: 'TRIP-UNIT-250',
    description: 'MicroLogic 2.2 250A 3P Electronic Trip Unit',
    brand: 'Schneider Electric',
    category: 'Switchboard',
    subcategory: 'Circuit Breakers > MCCB > Trip Units',
    unitPrice: 410,
    labourHours: 0.5,
    productFrame: 'NSX100-250',
    mccbRole: 'TRIP_UNIT',
    mccbVariant: 'F3',
  },
  {
    id: 'cat-5',
    partNumber: 'EM27072DMV53X2SN',
    description: 'Dual Digital Power Meter + 2 sets CTs',
    brand: 'IPD',
    category: 'Switchboard',
    subcategory: 'Miscellaneous > Power Metering',
    unitPrice: 950,
    labourHours: 2,
    meterType: 'Digital',
    components: [{ partNumber: 'TCD3X630150CMX', quantity: 2 }],
  },
  {
    id: 'cat-6',
    partNumber: 'NHP-ISO-100-4P',
    description: 'NHP 100A 4P Main Isolator Switch',
    brand: 'NHP',
    category: 'Switchboard',
    subcategory: 'Switches > Isolator > 4P',
    unitPrice: 185,
    labourHours: 0.5,
  },
  {
    id: 'cat-7',
    partNumber: 'BBC-800A',
    description: '800A Cubic Main Copper Busbar',
    brand: 'Chadwick',
    category: 'Busbar',
    subcategory: 'Cubic Busbars',
    unitPrice: 0,
    labourHours: 2,
    isCopperPriced: true,
    totalCopperWeightKgPerMeter: 15,
  },
];

test('Phase 0 Isolation check (Intelligent Catalogue Retrieval)', () => {
  assertIsolatedEnvironment();
});

test('Deterministic parser extracts product type, brand, rating, poles, kA, trip unit and SKUs', () => {
  const mccbIntent = parseCatalogQueryDeterministically('250A 3P 36kA electronic MCCB');
  assert.equal(mccbIntent.productType, 'MCCB');
  assert.equal(mccbIntent.currentRatingAmps, 250);
  assert.equal(mccbIntent.poles, '3P');
  assert.equal(mccbIntent.breakingCapacityKa, 36);
  assert.equal(mccbIntent.tripUnitType, 'ELECT');

  const isoIntent = parseCatalogQueryDeterministically('NHP 100A 4 pole isolator');
  assert.equal(isoIntent.brand, 'NHP');
  assert.equal(isoIntent.productType, 'Isolator');
  assert.equal(isoIntent.currentRatingAmps, 100);
  assert.equal(isoIntent.poles, '4P');

  const meterIntent = parseCatalogQueryDeterministically('IPD digital power meter composite');
  assert.equal(meterIntent.brand, 'IPD');
  assert.equal(meterIntent.productType, 'Power Meter');
  assert.equal(meterIntent.meterType, 'Digital');
  assert.equal(meterIntent.compositeOnly, true);

  assert.equal(isPureSkuQuery('LV429630'), true);
  assert.equal(isPureSkuQuery('250A 3P 36kA MCCB'), false);
});

test('Ranking prioritises exact SKU match first and explains why each verified product matched', () => {
  const skuIntent = parseCatalogQueryDeterministically('LV429630');
  const skuResults = scoreAndRankCatalogCandidates(SAMPLE_CATALOG, skuIntent);
  assert.equal(skuResults.length >= 1, true);
  assert.equal(skuResults[0].partNumber, 'LV429630');
  assert.ok(skuResults[0].matchReasons.some((r) => /Exact SKU/i.test(r)));

  const mccbIntent = parseCatalogQueryDeterministically('250A 3P 36kA electronic MCCB');
  const mccbResults = scoreAndRankCatalogCandidates(SAMPLE_CATALOG, mccbIntent);
  assert.equal(mccbResults[0].partNumber, 'LV431630');
  assert.ok(mccbResults[0].matchReasons.some((r) => /250A/i.test(r)));
  assert.ok(mccbResults[0].matchReasons.some((r) => /36kA/i.test(r)));
  assert.ok(mccbResults[0].matchReasons.some((r) => /Electronic/i.test(r)));
});

test('Follow-up refinement merges new constraints onto previous search intent', () => {
  const initial = parseCatalogQueryDeterministically('250A 3P 36kA electronic MCCB');
  const refined = mergeCatalogSearchIntents(
    initial,
    parseCatalogQueryDeterministically('make it 50kA 4P instead'),
    'make it 50kA 4P instead'
  );

  assert.equal(refined.productType, 'MCCB');
  assert.equal(refined.currentRatingAmps, 250);
  assert.equal(refined.tripUnitType, 'ELECT');
  assert.equal(refined.breakingCapacityKa, 50);
  assert.equal(refined.poles, '4P');

  const results = scoreAndRankCatalogCandidates(SAMPLE_CATALOG, refined);
  assert.equal(results[0].partNumber, 'LV431830');
});

test('Composite assemblies and MCCB trip/base pairing metadata are surfaced on verified results', () => {
  const meterIntent = parseCatalogQueryDeterministically('digital power meter');
  const meterResults = scoreAndRankCatalogCandidates(SAMPLE_CATALOG, meterIntent);
  assert.equal(meterResults[0].partNumber, 'EM27072DMV53X2SN');
  assert.equal(meterResults[0].isComposite, true);
  assert.equal(meterResults[0].compositeComponents.length, 1);

  const tripIntent = parseCatalogQueryDeterministically('250A electronic trip unit');
  const tripResults = scoreAndRankCatalogCandidates(SAMPLE_CATALOG, tripIntent, {
    mccbPairingMap: { 'TRIP-UNIT-250': 'BASE-UNIT-250-F3' },
  });
  assert.equal(tripResults[0].partNumber, 'TRIP-UNIT-250');
  assert.equal(tripResults[0].pairedBasePartNumber, 'BASE-UNIT-250-F3');
  assert.ok(tripResults[0].dependencies.some((d) => d.includes('BASE-UNIT-250-F3')));
});

test('Ambiguous requests flag missing specs and nonexistent products return zero results (never invented)', () => {
  const ambiguous = parseCatalogQueryDeterministically('250A MCCB');
  assert.ok(ambiguous.missingOrAmbiguous.length > 0, 'Should note missing kA or pole count');

  const nonexistent = parseCatalogQueryDeterministically('99999A plasma hyperdrive switch');
  const results = scoreAndRankCatalogCandidates(SAMPLE_CATALOG, nonexistent);
  assert.equal(results.length, 0, 'Must never invent or return unrelated products for nonexistent queries');
});

test('AI intent interpreter uses Responses API routine model (gpt-6-luna) with store:false and falls back safely', async () => {
  let capturedBody: any = null;
  const mockFetch = async (_url: string | URL | Request, init?: RequestInit) => {
    capturedBody = JSON.parse(String(init?.body || '{}'));
    return new Response(
      JSON.stringify({
        id: 'resp_cat_1',
        status: 'completed',
        output_text: JSON.stringify({
          exactPartNumbers: [],
          productType: 'MCCB',
          brand: null,
          currentRatingAmps: 250,
          poles: '4P',
          breakingCapacityKa: 50,
          tripUnitType: 'ELECT',
          meterType: null,
          compositeOnly: false,
          keywords: ['NSX250'],
          missingOrAmbiguous: [],
        }),
        usage: { input_tokens: 140, output_tokens: 45, total_tokens: 185 },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };

  const aiResult = await interpretCatalogSearchWithAi({
    query: 'need a four pole 250 amp electronic breaker rated to 50ka',
    config: DEFAULT_AI_CONFIG,
    apiKey: 'test-key',
    fetchImpl: mockFetch as typeof fetch,
  });

  assert.equal(capturedBody.model, 'gpt-6-luna');
  assert.equal(capturedBody.store, false);
  assert.equal(capturedBody.text.format.type, 'json_schema');
  assert.equal(aiResult.mode, 'ai');
  assert.equal(aiResult.intent.productType, 'MCCB');
  assert.equal(aiResult.intent.currentRatingAmps, 250);
  assert.equal(aiResult.intent.poles, '4P');
  assert.equal(aiResult.intent.breakingCapacityKa, 50);
  assert.equal(aiResult.usage.totalTokens, 185);

  // Pure SKU skips AI completely (0 tokens consumed)
  const skuSkip = await interpretCatalogSearchWithAi({
    query: 'LV429630',
    config: DEFAULT_AI_CONFIG,
    apiKey: 'test-key',
    fetchImpl: (async () => {
      throw new Error('Should not call OpenAI for pure SKU lookup');
    }) as typeof fetch,
  });
  assert.equal(skuSkip.mode, 'deterministic');
  assert.equal(skuSkip.usage.totalTokens, 0);
});

test('Intelligent search API and UI contracts enforce auth, refinement, Inter-only styling, and client isolation', () => {
  const routeSrc = fs.readFileSync(
    path.join(process.cwd(), 'app', 'api', 'catalog', 'intelligent-search', 'route.ts'),
    'utf8'
  );
  assert.match(routeSrc, /getServerSession/);
  assert.match(routeSrc, /requireQuoteEditAccess/);
  assert.match(routeSrc, /runIntelligentCatalogSearch/);

  const drawerSrc = fs.readFileSync(
    path.join(process.cwd(), 'components', 'QuoteBuilder', 'NewWorkspace', 'SmartCatalogDrawer.tsx'),
    'utf8'
  );
  assert.match(drawerSrc, /\/api\/catalog\/intelligent-search/);
  assert.match(drawerSrc, /previousIntent/);
  assert.match(drawerSrc, /\/api\/catalog\?/); // deterministic search preserved
  assert.doesNotMatch(drawerSrc, /@\/lib\/catalog-retrieval/); // server-only module never imported in client bundle
  assert.doesNotMatch(drawerSrc, /font-mono/);
  assert.doesNotMatch(drawerSrc, /Schneider/);

  const assistantSrc = fs.readFileSync(
    path.join(process.cwd(), 'components', 'QuoteBuilder', 'NewWorkspace', 'AiAssistantDrawer.tsx'),
    'utf8'
  );
  assert.match(assistantSrc, /catItem\.reason/);
});
