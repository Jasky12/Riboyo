import test from 'node:test';
import assert from 'node:assert/strict';
import { PostgresIdentity } from '../src/repositories/postgres-identity.ts';
import { AppError } from '../src/domain/errors.ts';
import { randomUUID } from 'node:crypto';

import { issuerForEnvironment } from '../src/db/issuer.ts';

process.env.NODE_ENV = 'test';
process.env.RIBOYO_TEST_ADMIN_ISSUER = randomUUID();

test('issuer selection never falls back across environments', () => {
  const keys = { RIBOYO_TEST_ADMIN_ISSUER: 'test', RIBOYO_DEV_ADMIN_ISSUER: 'dev', RIBOYO_ADMIN_ISSUER: 'prod' };
  assert.equal(issuerForEnvironment(keys), 'dev');
  for (const [mode, expected] of [['development','dev'],['test','test'],['production','prod'],['other',undefined]]) {
    assert.equal(issuerForEnvironment({ ...keys, NODE_ENV: mode }), expected);
  }
  assert.equal(issuerForEnvironment({ NODE_ENV: 'test', RIBOYO_ADMIN_ISSUER: 'prod' }), undefined);
  assert.equal(issuerForEnvironment({ NODE_ENV: 'development', RIBOYO_TEST_ADMIN_ISSUER: 'test' }), undefined);
});

for (const failure of ['none', 'ROLLBACK', 'DISCARD ALL']) {
  test('sector conflict releases the client once, cleanup failure: ' + failure, async () => {
    const statements = [];
    const releases = [];
    const client = {
      async query(sql) {
        statements.push(sql);
        if (sql.includes('txid_current()')) return {rows:[{ db:'riboyo_test', pid:1, xid:'1' }]};
        if (sql === failure) throw new Error('simulated database failure');
        if (sql.includes('from pg_roles')) return { rows: [{ invalid: false }] };
        if (sql.includes('from riboyo_identity')) return { rows: [
          { uid: 'owner', cid: 'company', bid: 'branch', roles: ['owner'] },
        ] };
        if (sql.includes('from branches')) return { rows: [{ id: 'branch', company_id: 'company', status: 'active' }] };
        if (sql.includes('from role_assignments')) return { rows: [{ user_id: 'owner', company_id: 'company', role: 'owner' }] };
        return { rows: [] };
      },
      release(discard = false) { releases.push(discard); },
    };
    const identity = new PostgresIdentity({ connect: async () => client });
    identity.operational = { run: async (c, work) => {
      assert.equal(c, client);
      return work();
    } };
    await assert.rejects(identity.run({ operation: 'createSector', operational: true, ip: 'local' },
      () => { throw new AppError('CONFLICT', 409, 'Conflict'); }),
      { status: failure === 'ROLLBACK' ? 503 : 409 });
    if (failure === 'ROLLBACK') assert.ok(!statements.includes('DISCARD ALL'));
    assert.ok(statements.some((sql) => sql.includes('pg_advisory_xact_lock')));
    assert.ok(statements.includes('ROLLBACK'));
    assert.ok(!statements.includes('COMMIT'));
    assert.deepEqual(releases, [failure !== 'none']);
  });
}
