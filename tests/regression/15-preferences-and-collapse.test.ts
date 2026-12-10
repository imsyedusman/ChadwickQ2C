import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  isEstimatingGroupExpanded,
  setAllGroupsExpanded,
  toggleEstimatingGroupExpanded,
} from '@/lib/estimating-sheet-model';

test('Estimating Groups: collapsed by default, manual expand retained, search auto-expands and restores prior state on clear', () => {
  const keys = ['circuit_breakers:MCCB — 25kA', 'circuit_breakers:MCCB — 50kA'];

  // 1. Default state: ALL groups collapsed
  let expanded: Record<string, boolean> = {};
  assert.equal(isEstimatingGroupExpanded(keys[0], expanded, false), false);
  assert.equal(isEstimatingGroupExpanded(keys[1], expanded, false), false);

  // 2. Manually expand first group only
  expanded = toggleEstimatingGroupExpanded(expanded, keys[0]);
  assert.equal(isEstimatingGroupExpanded(keys[0], expanded, false), true);
  assert.equal(isEstimatingGroupExpanded(keys[1], expanded, false), false);

  // 3. During search: both matching groups expand WITHOUT mutating manual state
  assert.equal(isEstimatingGroupExpanded(keys[0], expanded, true), true);
  assert.equal(isEstimatingGroupExpanded(keys[1], expanded, true), true);

  // 4. After clearing search: prior manual state is restored exactly
  assert.equal(isEstimatingGroupExpanded(keys[0], expanded, false), true);
  assert.equal(isEstimatingGroupExpanded(keys[1], expanded, false), false);

  // 5. Expand all / Collapse all
  expanded = setAllGroupsExpanded(expanded, keys, true);
  assert.equal(isEstimatingGroupExpanded(keys[0], expanded, false), true);
  assert.equal(isEstimatingGroupExpanded(keys[1], expanded, false), true);

  expanded = setAllGroupsExpanded(expanded, keys, false);
  assert.equal(isEstimatingGroupExpanded(keys[0], expanded, false), false);
  assert.equal(isEstimatingGroupExpanded(keys[1], expanded, false), false);
});

test('Workspace Preference API & Hydration: no-store caching, real error status, and no cross-account localStorage leak', () => {
  const apiSrc = fs.readFileSync(
    path.join(process.cwd(), 'app', 'api', 'user', 'preferences', 'route.ts'),
    'utf8'
  );
  const quotePageSrc = fs.readFileSync(
    path.join(process.cwd(), 'app', 'quote', '[id]', 'page.tsx'),
    'utf8'
  );

  // API must use no-store headers and delegate to user-preferences-service (single DB source of truth)
  assert.match(apiSrc, /no-store/);
  assert.match(apiSrc, /user-preferences-service/);
  assert.doesNotMatch(apiSrc, /persisted:\s*false/);

  // Quote page must fetch with cache: 'no-store' and must NOT read/write un-scoped global localStorage workspacePreference
  assert.match(quotePageSrc, /cache:\s*'no-store'/);
  assert.doesNotMatch(quotePageSrc, /localStorage\.getItem\(WORKSPACE_PREF_STORAGE_KEY\)/);
  assert.doesNotMatch(quotePageSrc, /localStorage\.setItem\(WORKSPACE_PREF_STORAGE_KEY/);
});
