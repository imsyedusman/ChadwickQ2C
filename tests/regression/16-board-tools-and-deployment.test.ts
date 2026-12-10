import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { assertIsolatedEnvironment } from './helpers/in-memory-prisma';
import {
  getAvailableBoardTools,
  aggregateWorkshopActivities,
} from '@/lib/board-tools';
import { prepareBoardCloneData } from '@/lib/board-service';
import { DocxGenerator } from '@/lib/docx-generator';

const repoRoot = path.resolve(__dirname, '..', '..');
const readSrc = (rel: string) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

test('Phase 0 Isolation check (Board Tools & Deployment)', () => {
  assertIsolatedEnvironment();
});

test('Board Tools visibility: Sheetmetal only for Custom, Cubic only for Cubic, Workshop for boards with items', () => {
  const customWithItems = getAvailableBoardTools('Custom', 5).map((t) => t.id);
  assert.deepEqual(customWithItems, ['sheetmetal', 'workshop']);

  const cubicWithItems = getAvailableBoardTools('Cubic', 5).map((t) => t.id);
  assert.deepEqual(cubicWithItems, ['cubic', 'workshop']);

  const customEmpty = getAvailableBoardTools('Custom', 0).map((t) => t.id);
  assert.deepEqual(customEmpty, ['sheetmetal']);

  const cubicEmpty = getAvailableBoardTools('Cubic', 0).map((t) => t.id);
  assert.deepEqual(cubicEmpty, ['cubic']);

  const unknownWithItems = getAvailableBoardTools(undefined, 3).map((t) => t.id);
  assert.deepEqual(unknownWithItems, ['workshop']);
});

test('Workshop Activities aggregation reuses workshop categorization and live copper pricing', () => {
  const items: any[] = [
    {
      id: 'i1',
      boardId: 'b1',
      category: 'Basics',
      subcategory: 'Outdoor & Custom Switchboard Enclosures',
      name: '1B-TIERS-400',
      description: 'Custom 400mm Tier',
      quantity: 2,
      unitPrice: 1400,
      labourHours: 1,
      cost: 2800,
    },
    {
      id: 'i2',
      boardId: 'b1',
      category: 'Busbar',
      subcategory: 'Main Bars',
      name: 'BBC-800A',
      description: '800A Copper Busbar',
      quantity: 2,
      unitPrice: 100,
      labourHours: 1.5,
      cost: 200,
      isCopperPriced: true,
      totalCopperWeightKgPerMeter: 10,
    },
  ];

  const groups = aggregateWorkshopActivities(items, 20);
  const frame = groups.find((g) => g.label === 'Frame Assembling');
  const busbar = groups.find((g) => g.label === 'Busbar Assembling');

  assert.ok(frame, 'Frame Assembling bucket must be populated');
  assert.equal(frame.labourHours, 2);
  assert.equal(frame.materialCost, 2800);

  assert.ok(busbar, 'Busbar Assembling bucket must be populated');
  assert.equal(busbar.labourHours, 3);
  assert.equal(busbar.materialCost, 400); // 2m * 10kg/m * $20/kg
});

test('Revision/clone helper omits null nullable-Json columns to avoid Prisma validation errors', () => {
  const cloned = prepareBoardCloneData({
    name: 'MSB-1',
    type: 'Main Switchboard (MSB)',
    order: 0,
    config: '{}',
    internalNotes: null,
    isOptional: false,
    useCustomDescription: false,
    customDescription: null,
    hideAutoDescription: false,
    customDescriptionBullets: [],
    descriptionOptions: null,
    reviewedCategories: null,
    mccbVariant: 'B2',
    items: [],
  });

  assert.equal('descriptionOptions' in cloned, false, 'null descriptionOptions must be omitted');
  assert.equal('reviewedCategories' in cloned, false, 'null reviewedCategories must be omitted');

  const clonedWithValues = prepareBoardCloneData({
    name: 'MSB-2',
    descriptionOptions: { showPrice: true },
    reviewedCategories: ['basics'],
    items: [],
  });
  assert.deepEqual(clonedWithValues.descriptionOptions, { showPrice: true });
  assert.deepEqual(clonedWithValues.reviewedCategories, ['basics']);
});

test('DOCX generator respects custom edited descriptions and handles null board.type safely', () => {
  const quote: any = {
    id: 'q1',
    quoteNumber: 'Q26-0999',
    revision: 1,
    clientName: 'Jane Doe',
    clientCompany: 'Acme Electrical',
    projectRef: 'Test Hospital MSB',
    createdAt: new Date('2026-06-01T00:00:00Z'),
    totals: { sellPrice: 4800 },
    boards: [
      {
        id: 'b1',
        name: 'MSB-1',
        type: null,
        config: JSON.stringify({ currentRating: '800A', ipRating: 'IP42' }),
        useCustomDescription: true,
        customDescription: 'Custom Bullet Line 1\nCustom Bullet Line 2',
        items: [
          {
            id: 'i1',
            name: '1B-TIERS-400',
            description: 'Custom Tier',
            category: 'Basics',
            quantity: 2,
            unitPrice: 1400,
            labourHours: 1,
            isSheetmetal: true,
          },
        ],
      },
    ],
  };

  const settings: any = {
    labourRate: 100,
    consumablesPct: 0.03,
    overheadPct: 0.2,
    engineeringPct: 0.2,
    targetMarginPct: 0.18,
    gstPct: 0.1,
    roundingIncrement: 100,
    copperPricePerKg: 15,
  };

  const prepared = DocxGenerator.prepareData(quote, settings);
  assert.equal(prepared.boards.length, 1);
  assert.deepEqual(
    prepared.boards[0].bullets.map((b: { text: string }) => b.text),
    ['Custom Bullet Line 1', 'Custom Bullet Line 2']
  );
});

test('Deployment hygiene: no runtime ALTER TABLE DDL and tracked deployment migrations/templates exist', () => {
  const prefSvc = readSrc('lib/user-preferences-service.ts');
  assert.doesNotMatch(
    prefSvc,
    /ALTER\s+TABLE/i,
    'Runtime ALTER TABLE DDL must not exist; schema changes belong in prisma/migrations'
  );

  const migrationPath = path.join(
    repoRoot,
    'prisma',
    'migrations',
    '20261210_add_user_workspace_preference',
    'migration.sql'
  );
  assert.ok(fs.existsSync(migrationPath), 'Controlled workspacePreference migration must exist');
  const migrationSql = fs.readFileSync(migrationPath, 'utf8');
  assert.match(migrationSql, /workspacePreference/);

  const deployScript = readSrc('scripts/deploy.ts');
  assert.match(deployScript, /prisma migrate deploy/);

  const defaultPublicTemplate = path.join(
    repoRoot,
    'public',
    'templates',
    'Estimating Standard Tender Template (2026).docx'
  );
  const fallbackTemplate = path.join(repoRoot, 'templates', 'tender-default.docx');
  assert.ok(fs.existsSync(defaultPublicTemplate), 'Default public DOCX template must exist');
  assert.ok(fs.existsSync(fallbackTemplate), 'Fallback DOCX template must exist');

  const dockerignore = readSrc('.dockerignore');
  assert.doesNotMatch(dockerignore, /^public\/templates/m);
  assert.doesNotMatch(dockerignore, /^templates/m);
});
