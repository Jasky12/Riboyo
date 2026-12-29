import assert from 'node:assert/strict';
import { randomUUID as id } from 'node:crypto';
import test from 'node:test';
import pg from 'pg';
import { setTenantContext } from '../src/db/tenant-context.ts';
import { databaseUrlForEnvironment } from '../src/db/client.ts';

test('tenant context is transaction-local across two single-connection pools', async () => {
  process.env.NODE_ENV = 'test';
  const connectionString = databaseUrlForEnvironment();
  const pools = [0,1].map(()=>new pg.Pool({connectionString,max:1,connectionTimeoutMillis:5000}));
  const scopes=[{cid:id(),bid:id()},{cid:id(),bid:id()}];
  const pids = new Set();
  const run = async (pool,scope,mode) => {
    const client=await pool.connect();
    try {
      const {rows:[base]}=await client.query(`select pg_backend_pid() as pid, current_database() as db,
        current_user as login, rolsuper or rolbypassrls as unsafe, riboyo_company_context() as company,
        riboyo_branch_context() as branch, nullif(current_setting('app.scope_mac',true),'') is null as clean
        from pg_roles where rolname=current_user`);
      pids.add(base.pid);
      assert.deepEqual({...base,pid:0},{pid:0,db:'riboyo_test',login:'riboyo_test_login',unsafe:false,company:null,branch:null,clean:true});
      await client.query('begin');
      await setTenantContext(client,scope);
      const read=async()=> (await client.query('select riboyo_company_context() as cid,riboyo_branch_context() as bid')).rows[0];
      assert.deepEqual(await read(),scope);
      await new Promise(resolve=>setImmediate(resolve));
      assert.deepEqual(await read(),scope);
      if(mode===2) await assert.rejects(client.query('select 1/0'),{code:'22012'});
      await client.query(mode===0?'commit':'rollback');
      assert.deepEqual(await read(),{cid:null,bid:null});
    } finally {
      if (client.getTransactionStatus?.() === 'E' || client.getTransactionStatus?.() === 'T') await client.query('rollback');
      client.release();
    }
  };
  try {
    for(let round=0;round<6;round++)
      await Promise.all(pools.map((p,i)=>run(p,scopes[(i+round)%2],round%3)));
    assert.equal(pids.size,2);
    for(const p of pools) assert.equal(p.idleCount,1);
  } finally { await Promise.all(pools.map(p=>p.end())); }
});

test('Riboyo RLS isolates catalog, tables, sectors, diners and sessions by company and branch', async () => {
  process.env.NODE_ENV = 'test';
  const connectionString = databaseUrlForEnvironment();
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
      const ctx = (cid = '', bid = '') => setTenantContext(client,{cid,bid});
      const migrated = (await q("select 1 from schema_migrations where version='0008_tenant_integrity'")).rowCount === 1;
      const bound = (await q("select 1 from schema_migrations where version='0009_scope_consistency'")).rowCount === 1;
      if (process.env.RIBOYO_TEST_ISOLATED === '1') assert.ok(migrated && bound);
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
        await ctx(c);
        if (r !== b) await q("insert into companies(id,name,slug) values($1,'RLS',$2)", [c, c]);
        await q("insert into branches(id,company_id,name,slug) values($1,$2,'RLS',$3)", [h, c, h]);
        await ctx(c, h);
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
          const want = !h && (catalog.includes(t) || (migrated && t !== 'auth_sessions')) ? [] : expected.map((r) => r[t]);
          if (t === 'auth_sessions' && c === a.companies && !h) want.push(companySession);
          assert.deepEqual(found.sort(), want.sort());
        }
      }

      await ctx(a.companies, a.branches);

      const deny = async (sql, p, code='42501') => {
        await q('savepoint probe');
        try {
          await assert.rejects(q(sql, p), { code });
        } finally {
          await q('rollback to probe');
        }
      };
      for (const t of targets) {
        const field = {auth_sessions:'last_seen_at',diners:'nickname',dining_tables:'capacity'}[t] ?? 'name';
        const patch = field+'='+field;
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
      if (bound) {
        await q("insert into role_assignments(user_id,company_id,branch_id,role) values($1,$2,$3,'waiter')",[a.users,A,a.branches]);
        for (const [uid,cid,bid,visible] of [[a.users,A,a.branches,1],[a.users,A,b.branches,0],
            [x.users,A,a.branches,0],[a.users,B,x.branches,0],[null,A,x.branches,0]]) {
          await setTenantContext(client,{uid,cid,bid});
          assert.equal((await q('select id from menus')).rowCount,visible);
          assert.equal((await q('select id from companies')).rowCount,visible);
        }
        await ctx(A,a.branches);
        await deny('update menus set company_id=company_id where id=$1',[a.menus]);
      }
      if (migrated) {
        const bill = id();
        await q("insert into bills(id,visit_id,currency_code) values($1,$2,'CLP')",[bill,a.dining_visits]);
        const payment = "insert into payments(bill_id,diner_id,amount_minor,method,idempotency_key) values($1,$2,1,'cash',$3)";
        const order = "insert into orders(company_id,branch_id,visit_id,diner_id,currency_code,total_minor,idempotency_key) values($1,$2,$3,$4,'CLP',1,$5)";
        await q(payment,[bill,a.diners,id()]);
        await q(order,[A,a.branches,a.dining_visits,a.diners,id()]);
        for (const r of [b,x]) {
          await deny(payment,[bill,r.diners,id()]);
          await deny(order,[A,a.branches,r.dining_visits,r.diners,id()],'23503');
          await deny(order,[A,a.branches,a.dining_visits,r.diners,id()],'23503');
          await deny("insert into service_calls(company_id,branch_id,table_id,visit_id,kind) values($1,$2,$3,$4,'waiter')",
            [A,a.branches,a.dining_tables,r.dining_visits],'23503');
          assert.equal((await q('delete from menus where id=$1',[r.menus])).rowCount,0);
          assert.equal((await q('update menus set name=$1 where id=$2',['Denied',r.menus])).rowCount,0);
          await ctx(r.companies,r.branches);
          assert.deepEqual((await q('select name from menus where id=$1',[r.menus])).rows,[{name:'M'}]);
          assert.equal((await q('select id from bills where id=$1',[bill])).rowCount,0);
          assert.equal((await q('select id from payments where bill_id=$1',[bill])).rowCount,0);
          await ctx(A,a.branches);
        }
        await deny('update payments set amount_minor=2 where bill_id=$1',[bill]);
        await deny('delete from operational_audit where visit_id=$1',[a.dining_visits]);
        await deny('delete from orders where visit_id=$1',[a.dining_visits]);
        assert.deepEqual((await q('select amount_minor::int as amount from payments where bill_id=$1',[bill])).rows,[{amount:1}]);
        assert.equal((await q('select id from orders where visit_id=$1',[a.dining_visits])).rowCount,1);
        for (const [key,value] of [['company_id',B],['branch_id',b.branches],['branch_id','invalid'],
          ['user_id',x.users],['role_codes','["owner"]'],['guest_hash',id()],['session_hash',id()]]) {
          await q("select set_config($1,$2,true)",['app.'+key,value]);
          assert.equal((await q('select riboyo_valid_scope() as valid')).rows[0].valid,false);
          assert.equal((await q('select id from menus')).rowCount,0);
          await deny("insert into menus(company_id,branch_id,name) values($1,$2,'invalid')",[A,a.branches]);
          await ctx(A,a.branches);
        }
      }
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
