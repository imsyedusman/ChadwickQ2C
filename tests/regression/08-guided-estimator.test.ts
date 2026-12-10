import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { assertIsolatedEnvironment } from './helpers/in-memory-prisma';
import {
  resolveInitialPresentationMode,
  evaluateGuidedBoardState,
  getGuidedItemExplanation,
  GUIDED_CATEGORIES,
} from '@/lib/guided-estimator';

const repoRoot = path.resolve(__dirname, '..', '..');
const readSrc = (rel: string) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

test('Phase 0 Isolation check', () => {
  assertIsolatedEnvironment();
});

test('View Mode Persistence: defaults to standard, restores estimator, and safely normalizes legacy guided preferences', () => {
  assert.equal(resolveInitialPresentationMode(undefined, undefined), 'standard');
  assert.equal(resolveInitialPresentationMode('invalid', undefined), 'standard');
  assert.equal(resolveInitialPresentationMode('guided', undefined), 'standard');
  assert.equal(resolveInitialPresentationMode(undefined, 'guided'), 'standard');
  assert.equal(resolveInitialPresentationMode('guided', 'estimator'), 'estimator');
  assert.equal(resolveInitialPresentationMode(undefined, 'estimator'), 'estimator');
  assert.equal(resolveInitialPresentationMode('estimator', 'standard'), 'estimator');
});

test('Guided Estimator: categorizes board items, tracks Reviewed and explicit N/A with reason', () => {
  const board = {
    id: 'b1',
    name: 'MSB-01',
    type: 'Main Switchboard (MSB)',
    config: {
      location: 'Indoor',
      ipRating: 'IP42',
      form: 'Form 3b',
      currentRating: '800A',
      faultRating: '36kA',
      enclosureType: 'Custom',
    },
    reviewedCategories: ['basics'],
    descriptionOptions: {
      guidedNaCategories: {
        other: { reason: 'No commercial adjustments required' },
      },
    },
    items: [
      {
        id: 'i1',
        boardId: 'b1',
        category: 'Basics',
        subcategory: 'Custom Enclosure',
        name: '1B-TIERS-400',
        partNumber: '1B-TIERS-400',
        description: 'Tier 400mm',
        quantity: 2,
        unitPrice: 1200,
        labourHours: 4,
        cost: 2400,
        notes: null,
        isSystemManaged: true,
      },
      {
        id: 'i2',
        boardId: 'b1',
        category: 'Switchboard',
        subcategory: 'Circuit Breakers',
        name: 'LV432876',
        partNumber: 'LV432876',
        description: 'NSX630F',
        quantity: 1,
        unitPrice: 2140,
        labourHours: 2.5,
        cost: 2140,
        notes: null,
      },
    ],
  };

  const state = evaluateGuidedBoardState(
    board as any,
    { copperPricePerKg: 15, minMarginAlertPct: 0.05 },
    { sellPriceRounded: 10000, profit: 1800, totalCost: 8200 }
  );

  assert.equal(state.categories.length, GUIDED_CATEGORIES.length);
  const basics = state.categories.find((c) => c.id === 'basics');
  const switchgear = state.categories.find((c) => c.id === 'switchgear');
  const busbars = state.categories.find((c) => c.id === 'busbars');
  const other = state.categories.find((c) => c.id === 'other');

  assert.equal(basics?.status, 'reviewed');
  assert.equal(switchgear?.status, 'needs_review');
  assert.equal(busbars?.status, 'empty');
  assert.equal(other?.status, 'not_applicable');
  assert.equal(other?.naReason, 'No commercial adjustments required');

  // 2 of 5 categories addressed (basics reviewed + other N/A)
  assert.equal(state.completeness.addressedCount, 2);
  assert.equal(state.completeness.totalCount, 5);
  assert.equal(state.completeness.percent, 40);
});

test('Guided Estimator: surfaces only grounded Q2C engineering review flags', () => {
  const board = {
    id: 'b2',
    name: 'MSB-LEGACY',
    type: 'Main Switchboard (MSB)',
    config: {
      currentRating: '4000A',
      faultRating: '63kA',
      boardWidth: 4800,
      shippingSections: 1,
    },
    reviewedCategories: [],
    descriptionOptions: {},
    items: [
      {
        id: 'm1',
        boardId: 'b2',
        category: 'Other',
        subcategory: 'Custom',
        name: 'SPECIAL-ITEM',
        partNumber: 'SPECIAL-ITEM',
        description: 'Unpriced manual item',
        quantity: 1,
        unitPrice: 0,
        labourHours: 1,
        cost: 0,
        notes: null,
        isSystemManaged: false,
      },
    ],
  };

  const state = evaluateGuidedBoardState(
    board as any,
    { copperPricePerKg: 15, minMarginAlertPct: 0.1 },
    { sellPriceRounded: 10000, profit: 400, totalCost: 9600 }
  );

  const codes = state.reviewFlags.map((f) => f.code);
  assert.ok(codes.includes('LEGACY_AUTOMATION_SKIPPED'));
  assert.ok(codes.includes('SHIPPING_SPLIT_WIDTH'));
  assert.ok(codes.includes('ZERO_PRICE_MANUAL_ITEMS'));
  assert.ok(codes.includes('LOW_MARGIN_ALERT'));
});

test('Guided Estimator: explains auto-selected items using existing system-explanations', () => {
  const autoItem: any = {
    id: 'a1',
    boardId: 'b1',
    category: 'Switchboard',
    subcategory: 'MCCB Accessories',
    name: 'LV429517',
    partNumber: 'LV429517',
    description: 'Terminal Shield',
    quantity: 2,
    unitPrice: 45,
    labourHours: 0.25,
    cost: 90,
    notes: null,
    isSystemManaged: true,
    systemRuleType: 'MCCB_ACCESSORY_SHIELD',
  };

  const exp = getGuidedItemExplanation(autoItem, [autoItem]);
  assert.equal(exp.isAuto, true);
  assert.match(exp.reason, /Terminal Shield/i);
  assert.match(exp.calculation, /2 Shields/i);
});

test('View Switching Wiring: Classic retains Standard and Estimator only (Guided removed)', () => {
  const ctxSrc = readSrc('context/QuoteContext.tsx');
  assert.match(ctxSrc, /useState<PresentationMode>\('standard'\)/);

  const toggleSrc = readSrc('components/QuoteBuilder/ViewModeToggle.tsx');
  assert.match(toggleSrc, /Standard/);
  assert.match(toggleSrc, /Estimator/);
  assert.doesNotMatch(toggleSrc, /\bGuided\b/);

  const boardContentSrc = readSrc('components/QuoteBuilder/BoardContent.tsx');
  assert.match(boardContentSrc, /EstimatorBoardContent/);
  assert.doesNotMatch(boardContentSrc, /GuidedBoardContent/);
});
