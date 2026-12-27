import assert from 'node:assert/strict';
import { randomUUID as id } from 'node:crypto';
import test from 'node:test';
import pg from 'pg';

test('Riboyo RLS isolates catalog, tables, sectors, diners and sessions by company and branch', async () => {
  const connectionString = process.env.RIBOYO_TEST_DATABASE_URL;
  assert.ok(connectionString, 'Set RIBOYO_TEST_DATABASE_URL for the local integration test');
  const client = new pg.Client({
    connectionString,
    connectionTimeoutMillis: 5000,
  });
  const q = (sql, params) => client.query(sql, params);
  await client.connect();
  try {
    const {
      rows: [identity],
    } = await q(`SELECT current_database() AS db, current_user AS login,
 has_table_privilege('schema_migrations','INSERT,UPDATE,DELETE,TRUNCATE') AS writable,
 rolsuper OR rolbypassrls AS privileged FROM pg_roles WHERE rolname=current_user`);
    assert.deepEqual(identity, {
      db: 'riboyo_test',
      login: 'riboyo_test_login',
      writable: false,
      privileged: false,
    });
    const ledger = await q(
      "SELECT version FROM schema_migrations WHERE version IN ('0000_initial','0001_tenant_rls')",
    );
    assert.equal(ledger.rowCount, 2);
    await q('begin');
    try {
      const tables = [
        'branches',
        'users',
        'menus',
        'menu_categories',
        'menu_products',
        'sectors',
        'dining_tables',
        'dining_visits',
        'diners',
        'auth_sessions',
      ];
      const A = id(),
        B = id();
      const rows = [A, A, B].map((company) => ({
        ...Object.fromEntries(tables.map((t) => [t, id()])),
        companies: company,
      }));
      const companySession = id();
      const [a, b, x] = rows;
      const ctx = (company = '', branch = '') =>
        q("select set_config('app.company_id',$1,true),set_config('app.branch_id',$2,true)", [
          company,
          branch,
        ]);
      const ids = (t) => [
        ...new Set(rows.map((r) => r[t]).concat(t === 'auth_sessions' ? [companySession] : [])),
      ];

      for (const r of rows) {
        const {
          companies: c,
          branches: h,
          users: u,
          sectors: s,
          dining_tables: t,
          dining_visits: v,
          diners: d,
          auth_sessions: k,
        } = r;
        await ctx(c, h);
        if (r !== b) await q("insert into companies(id,name,slug) values($1,'RLS',$2)", [c, c]);
        await q("insert into branches(id,company_id,name,slug) values($1,$2,'RLS',$3)", [h, c, h]);
        await q(
          "insert into users(id,company_id,email,display_name,password_hash) values($1,$2,$3,'RLS','disabled')",
          [u, c, u + '@example.invalid'],
        );
        await q(
          "insert into sectors(id,company_id,branch_id,name,normalized_name) values($1,$2,$3,'RLS','rls')",
          [s, c, h],
        );
        await q(
          "insert into dining_tables(id,company_id,branch_id,sector_id,table_code,capacity,qr_token_hash) values($1,$2,$3,$4,'RLS',2,$5)",
          [t, c, h, s, id()],
        );
        await q('insert into dining_visits(id,company_id,branch_id,table_id) values($1,$2,$3,$4)', [
          v,
          c,
          h,
          t,
        ]);
        await q("insert into menus(id,company_id,branch_id,name) values($1,$2,$3,'M')", [r.menus, c, h]);
        await q(
          "insert into menu_categories(id,company_id,branch_id,name,slug,sort_order,visible) values($1,$2,$3,'C','c',1,true)",
          [r.menu_categories, c, h],
        );
        await q(
          `insert into menu_products(id,company_id,branch_id,category_id,name,description,price,currency,translations,allergens,available,available_days,station,modifiers,published)
          values($1,$2,$3,$4,'P','D',1,'CLP','{}','{}',true,'{1}','bar','[]',true)`,
          [r.menu_products, c, h, r.menu_categories],
        );
        await q("insert into diners(id,visit_id,nickname,token_hash) values($1,$2,'RLS',$3)", [d, v, id()]);
        await q(
          'insert into auth_sessions(id,user_id,branch_id,token_hash,expires_at) values($1,$2,$3,$4,now())',
          [k, u, h, id()],
        );
      }
      await ctx(a.companies);
      await q('insert into auth_sessions(id,user_id,token_hash,expires_at) values($1,$2,$3,now())', [
        companySession,
        a.users,
        id(),
      ]);
      const catalog = ['menus', 'menu_categories', 'menu_products'];
      const targets = [...catalog, 'dining_tables', 'sectors', 'diners', 'auth_sessions'];
      for (const [c, h, expected] of [
        ['', '', []],
        ['', a.branches, []],
        [a.companies, x.branches, []],
        [a.companies, '', [a, b]],
        ...rows.map((r) => [r.companies, r.branches, [r]]),
      ]) {
        await ctx(c, h);
        for (const t of targets) {
          const found = (await q('select id from ' + t + ' where id=any($1::uuid[])', [ids(t)])).rows.map(
            (r) => r.id,
          );
          const want = !h && catalog.includes(t) ? [] : expected.map((r) => r[t]);
          if (t === 'auth_sessions' && c === a.companies && !h) want.push(companySession);
          assert.deepEqual(found.sort(), want.sort());
        }
      }

      await ctx(a.companies, a.branches);

      const deny = async (sql, p) => {
        await q('savepoint probe');
        try {
          await assert.rejects(q(sql, p), { code: '42501' });
        } finally {
          await q('rollback to probe');
        }
      };
      for (const t of targets) {
        const patch = t === 'auth_sessions' ? 'last_seen_at=now()' : 'id=id';
        assert.equal(
          (await q('update ' + t + ' set ' + patch + ' where id=any($1::uuid[])', [ids(t)])).rowCount,
          1,
        );
      }
      await deny('update auth_sessions set id=id where id=$1', [a.auth_sessions]);
      await deny("insert into role_assignments(user_id,company_id,role) values($1,$2,'super_admin')", [
        a.users,
        a.companies,
      ]);
      for (const r of [b, x]) {
        for (const t of catalog)
          await deny('update ' + t + ' set branch_id=$1 where id=$2', [r.branches, a[t]]);
        await deny("insert into menus(company_id,branch_id,name) values($1,$2,'invalid')", [
          r.companies,
          r.branches,
        ]);
        await deny(
          "insert into sectors(company_id,branch_id,name,normalized_name) values($1,$2,'bad','bad')",
          [r.companies, r.branches],
        );
        await deny("insert into diners(visit_id,nickname,token_hash) values($1,'bad',$2)", [
          r.dining_visits,
          id(),
        ]);
        await deny(
          'insert into auth_sessions(user_id,branch_id,token_hash,expires_at) values($1,$2,$3,now())',
          [a.users, r.branches, id()],
        );
        await deny('update sectors set branch_id=$1 where id=$2', [r.branches, a.sectors]);
        await deny('update diners set visit_id=$1 where id=$2', [r.dining_visits, a.diners]);
        await deny('update auth_sessions set branch_id=$1 where id=$2', [r.branches, a.auth_sessions]);
      }
      await deny('update auth_sessions set user_id=$1 where id=$2', [x.users, a.auth_sessions]);
      await deny('update auth_sessions set branch_id=null where id=$1', [a.auth_sessions]);
      await ctx(a.companies);
      await deny('update auth_sessions set branch_id=$1 where id=$2', [x.branches, a.auth_sessions]);
    } finally {
      await q('rollback');
    }
    const cleared = await q(
      'SELECT riboyo_company_context() IS NULL AND riboyo_branch_context() IS NULL AS clean',
    );
    assert.equal(cleared.rows[0].clean, true);
  } finally {
    await client.end();
  }
});
