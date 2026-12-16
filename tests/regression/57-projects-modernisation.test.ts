import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
    getProjectStatusDisplay,
    getDealStatusDisplay,
    getQuoteStatusDisplay,
    getGroupRollupPipedriveDealStatus,
    getGroupDealStatusCounts,
} from '@/lib/project-utils';

const root = process.cwd();
const readSrc = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

test('Project, deal and quote status helpers provide dark-mode semantic tokens without purple', () => {
    for (const status of ['Budget', 'Tender', 'Live']) {
        const display = getProjectStatusDisplay(status);
        assert.ok(display.label);
        assert.match(display.className, /dark:/, `${status} must include dark-mode semantic classes`);
        assert.doesNotMatch(display.className, /purple|violet/i, `${status} must not use purple/violet`);
        assert.ok(display.dotClassName);
    }

    for (const status of ['open', 'won', 'lost']) {
        const display = getDealStatusDisplay(status);
        assert.ok(display);
        assert.match(display!.className, /dark:/, `Deal ${status} must include dark-mode semantic classes`);
    }
    assert.equal(getDealStatusDisplay(null), null);

    for (const status of ['DRAFT', 'SENT', 'WON', 'LOST']) {
        const display = getQuoteStatusDisplay(status);
        assert.ok(display.label);
        assert.match(display.className, /dark:/, `Quote ${status} must include dark-mode semantic classes`);
    }
});

test('Group deal status rollup and counts preserve Won > Open > Lost priority', () => {
    const sample = [
        { pipedriveDealStatus: 'lost' },
        { pipedriveDealStatus: 'open' },
        { pipedriveDealStatus: 'won' },
        { pipedriveDealStatus: 'deleted' },
        { pipedriveDealStatus: null },
    ];
    assert.equal(getGroupRollupPipedriveDealStatus(sample), 'won');
    const counts = getGroupDealStatusCounts(sample);
    assert.deepEqual(counts, { open: 1, won: 1, lost: 1, distinctCount: 3 });
});

test('Projects pages use shadcn confirmation dialogs instead of native alert/confirm', () => {
    for (const rel of [
        'app/projects/page.tsx',
        'app/projects/[id]/page.tsx',
        'app/projects/group/[name]/page.tsx',
    ]) {
        const src = readSrc(rel);
        assert.doesNotMatch(src, /\bconfirm\s*\(/, `${rel} must not use native confirm()`);
        assert.doesNotMatch(src, /\balert\s*\(/, `${rel} must not use native alert()`);
        assert.match(src, /ConfirmActionDialog/, `${rel} must use ConfirmActionDialog`);
    }
});

test('Projects API preserves permission checks and supports status filter and customer edits', () => {
    const listRoute = readSrc('app/api/projects/route.ts');
    assert.match(listRoute, /hasPermission\(['"]quotes:delete['"]\)/);
    assert.match(listRoute, /searchParams\.get\(['"]status['"]\)/);
    assert.match(listRoute, /ALLOWED_SORT_FIELDS/);

    const detailRoute = readSrc('app/api/projects/[id]/route.ts');
    assert.match(detailRoute, /'clientName'/);
    assert.match(detailRoute, /'companyName'/);
});
