import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { toAuditView } from '../../lib/audit-view';
import { permissionCategories } from '../../lib/permission-matrix';

const timestamp = new Date('2026-12-11T00:00:00Z');
const row = { id: 'a1', userId: 'u1', action: 'CREATE_QUOTE', entity: 'QUOTE', entityId: 'q1', details: '{"number":"Q1"}', timestamp };

test('audit rows are shaped as the audit page reads them', () => {
  const users = [{ id: 'u1', name: 'Sam', email: 'sam@example.test', role: { name: 'ADMIN' } }];
  assert.deepEqual(toAuditView(row, users), {
    id: 'a1', action: 'CREATE_QUOTE', entityType: 'QUOTE', entityId: 'q1', metadata: { number: 'Q1' }, createdAt: timestamp,
    user: { name: 'Sam', email: 'sam@example.test', role: { name: 'ADMIN' } },
  });
});

test('audit rows without a user, entity or parseable details stay readable', () => {
  const view = toAuditView({ ...row, userId: null, entity: null, entityId: null, details: 'plain text' }, []);
  assert.deepEqual(view.user, { name: 'System', email: '', role: { name: 'SYSTEM' } });
  assert.equal(view.entityType, 'SYSTEM');
  assert.equal(view.entityId, '');
  assert.equal(view.metadata, 'plain text');
});

test('every permission shown in the matrix is one the seed script creates', () => {
  const seed = readFileSync(join(process.cwd(), 'scripts', 'seed-auth.ts'), 'utf8');
  for (const action of Object.values(permissionCategories).flat()) {
    assert.ok(seed.includes(`name: '${action}'`), action + ' is not seeded');
  }
});
