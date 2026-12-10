import test from 'node:test';
import assert from 'node:assert/strict';
import golden from './fixtures/golden-quotations.json';
import { assertIsolatedEnvironment, createInMemoryQuoteClient } from './helpers/in-memory-prisma';
import { generateDescriptionBullets, syncDescriptionWithDraft } from '@/lib/description-logic';
import { generateRevisionNumber } from '@/lib/quote-numbering';
import { formatQuoteNumber, formatCurrency, formatQuantity } from '@/lib/utils';
import { normalizeProjectName } from '@/lib/project-utils';

test('Phase 0 Isolation check', () => {
  assertIsolatedEnvironment();
});

test('Board Descriptions: MSB generates AS61439 spec and material bullets without duplicate kA/A suffixes', () => {
  const scenario = golden.scenarios.custom_msb_800a_ct_copper;
  const bullets = generateDescriptionBullets({
    name: scenario.board.name,
    type: scenario.board.type,
    config: scenario.board.config,
    items: scenario.board.items.map((i) => ({
      name: i.name,
      category: i.category,
      subcategory: i.subcategory,
      quantity: i.quantity,
    })),
  });

  const specBullet = bullets.find((b) => b.id === 'msb-specs');
  const matBullet = bullets.find((b) => b.id === 'msb-material');
  assert.ok(specBullet);
  assert.equal(specBullet.text, 'Indoor, IP42, Form 3b, 36kA, AS61439');
  assert.ok(matBullet);
  assert.equal(matBullet.text, 'Powder Coated Mild Steel Switchboard Enclosure');
});

test('Board Descriptions: Historical legacy quote supports legacy formRating, IP56 Outdoor, Stainless & 63kA', () => {
  const legacy = golden.scenarios.historical_legacy_4000a_63ka;
  const bullets = generateDescriptionBullets({
    name: legacy.board.name,
    type: legacy.board.type,
    config: legacy.board.config,
    items: legacy.board.items.map((i) => ({
      name: i.name,
      category: i.category,
      subcategory: i.subcategory,
      quantity: i.quantity,
    })),
  });

  const specBullet = bullets.find((b) => b.id === 'msb-specs');
  const matBullet = bullets.find((b) => b.id === 'msb-material');
  assert.ok(specBullet);
  assert.equal(specBullet.text, 'Outdoor, IP56, Form 3b, 63kA, AS61439');
  assert.ok(matBullet);
  assert.equal(matBullet.text, '316 Stainless Steel Switchboard Enclosure');
});

test('Board Descriptions: syncDescriptionWithDraft preserves manual & edited bullets while appending new system bullets', () => {
  const latestSystem = [
    { id: 'msb-specs', text: 'Indoor, IP42, Form 4b, 50kA, AS61439' },
    { id: 'msb-material', text: 'Powder Coated Mild Steel Switchboard Enclosure' },
    { id: 'auto-spd', text: 'Surge Protection Device Included' },
  ];

  const currentDraft = [
    { id: 'msb-specs', text: 'Custom Estimator Spec Line' },
    { id: 'msb-material', text: 'Old Material Text' },
    { text: 'Manual Client Exclusion Note', isManual: true },
  ];

  const synced = syncDescriptionWithDraft(latestSystem, currentDraft, new Set(['msb-specs']));
  assert.equal(synced.length, 4);
  assert.equal(synced[0].text, 'Custom Estimator Spec Line', 'Edited bullet must be preserved');
  assert.equal(synced[1].text, 'Powder Coated Mild Steel Switchboard Enclosure', 'Unedited bullet must update');
  assert.equal(synced[2].text, 'Manual Client Exclusion Note', 'Manual bullet must be preserved');
  assert.equal(synced[3].text, 'Surge Protection Device Included', 'New system bullet must be appended');
});

test('Quote Revisions: generateRevisionNumber progresses -A -> -B -> -Z -> -AA in isolation', async () => {
  const clientEmpty = createInMemoryQuoteClient([{ quoteNumber: 'Q26-0243' }]);
  assert.equal(await generateRevisionNumber('Q26-0243', 'grp-1', clientEmpty), 'Q26-0243-A');

  const clientWithA = createInMemoryQuoteClient([
    { quoteNumber: 'Q26-0243' },
    { quoteNumber: 'Q26-0243-A' },
  ]);
  assert.equal(await generateRevisionNumber('Q26-0243-A', 'grp-1', clientWithA), 'Q26-0243-B');

  const clientWithZ = createInMemoryQuoteClient([
    { quoteNumber: 'Q26-0243' },
    { quoteNumber: 'Q26-0243-Z' },
  ]);
  assert.equal(await generateRevisionNumber('Q26-0243-Z', 'grp-1', clientWithZ), 'Q26-0243-AA');
});

test('Quote Formatting & Project Normalization: independent duplicates suppress suffix; decimals format cleanly', () => {
  // Independent duplicate (revisionGroupId === id) must NOT show -A even if revision=2
  assert.equal(formatQuoteNumber('Q26-0240', 2, 'q-123', 'q-123'), 'Q26-0240');
  // Member of another revision group gets alphabetical suffix
  assert.equal(formatQuoteNumber('Q26-0240', 1, 'q-456', 'q-123'), 'Q26-0240-A');
  // Pre-suffixed quoteNumber preserved verbatim
  assert.equal(formatQuoteNumber('Q26-0240-B', 0, 'q-789', 'q-123'), 'Q26-0240-B');

  assert.equal(formatCurrency(14200), '$14,200.00');
  assert.equal(formatQuantity(2.5), '2.5');
  assert.equal(formatQuantity(5.0), '5');
  assert.equal(
    normalizeProjectName('  Metro   Health — Main Building  '),
    normalizeProjectName('metro health — main building')
  );
});
