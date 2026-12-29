import {createDatabase, databaseUrlForEnvironment} from '../src/db/client.ts';
import {isDeepStrictEqual} from 'node:util';
import {createHash} from 'node:crypto';

const queries = {
  ledger: 'select version from public.schema_migrations order by version',
  roles: `select rolname,rolsuper,rolbypassrls,rolcanlogin,rolinherit,rolcreaterole,rolcreatedb,rolreplication,
    pg_has_role(oid,'MEMBER') as member,has_schema_privilege(oid,'public','CREATE') as ddl,
    has_database_privilege(oid,current_database(),'CONNECT') as connect
    from pg_roles where rolname like 'riboyo%' or pg_has_role(oid,'MEMBER') order by 1`,
  relations: `select relname,relkind,pg_get_userbyid(c.relowner) as owner,relrowsecurity,relforcerowsecurity,
    array(select p from unnest(array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) p
    where has_table_privilege(c.oid,p)) as privileges,
    array(select attname from pg_attribute a where a.attrelid=c.oid and a.attnum>0 and not attisdropped
      and has_column_privilege(c.oid,a.attnum,'UPDATE') order by a.attnum) as updatable
    from pg_class c where relnamespace='public'::regnamespace and relkind in ('r','p','v','m') order by 1`,
  columns: `select table_name,column_name,data_type,is_nullable from information_schema.columns
    where table_schema='public' order by table_name,ordinal_position`,
  policies: `select tablename,policyname,permissive,roles,cmd,qual,with_check from pg_policies where schemaname='public' order by 1,2`,
  functions: `select p.oid::regprocedure::text as name,pg_get_userbyid(proowner) as owner,prosecdef,proconfig,
    has_function_privilege(p.oid,'EXECUTE') as executable,
    exists(select 1 from aclexplode(coalesce(proacl,acldefault('f',proowner))) where grantee=0 and privilege_type='EXECUTE') as public_execute,
    md5(pg_get_functiondef(p.oid)) as definition_digest
    from pg_proc p where pronamespace='public'::regnamespace and prokind in ('f','p')
    and not exists(select 1 from pg_depend d where d.classid='pg_proc'::regclass and d.objid=p.oid and d.deptype='e') order by 1`,
  views: `select viewname,definition from pg_views where schemaname='public' order by 1`,
  triggers: `select tgrelid::regclass::text as relation,tgname,tgenabled,pg_get_triggerdef(oid) as definition
    from pg_trigger where not tgisinternal and tgrelid in (select oid from pg_class where relnamespace='public'::regnamespace) order by 1,2`,
  indexes: `select tablename,indexname,indexdef from pg_indexes where schemaname='public' order by 1,2`,
  constraints: `select conrelid::regclass::text as relation,conname,contype,convalidated,pg_get_constraintdef(oid) as definition
    from pg_constraint where connamespace='public'::regnamespace order by 1,2`,
  extensions: 'select extname,extversion from pg_extension order by 1',
};
async function capture(mode) {
  process.env.NODE_ENV = mode;
  const url = databaseUrlForEnvironment();
  const {pool}=createDatabase(url);
  try {
    const c=await pool.connect();
    try {
      await c.query('begin isolation level repeatable read read only');
      const {rows:[who]}=await c.query('select current_database() as db,current_user as login,rolsuper or rolbypassrls as privileged from pg_roles where rolname=current_user');
      if (who.privileged || '/'+who.db!==new URL(url).pathname || who.login!==new URL(url).username) throw Error('Unexpected principal');
      const data={};
      for(const [name,sql] of Object.entries(queries)) data[name]=(await c.query(sql)).rows;
      return data;
    } finally { await c.query('rollback'); c.release(); }
  } finally {await pool.end();}
}

try {
  const test=await capture('test');
  if (process.argv.includes('--test-only')) {
    console.log(JSON.stringify(test,null,2));
  } else {
  const dev=await capture('development');
  const comparison=Object.keys(queries).map(key=>({key,test:test[key].length,dev:dev[key].length,
    equal:isDeepStrictEqual(test[key],dev[key])}));
  const digest=data=>createHash('sha256').update(JSON.stringify({...data,roles:undefined})).digest('hex');
  console.log(JSON.stringify({comparison,digests:[digest(test),digest(dev)],test,devRoles:dev.roles,
    differences:Object.fromEntries(comparison.filter(c=>!c.equal&&c.key!=='roles').map(c=>[c.key,dev[c.key]]))},null,2));
  }
} catch(e) { console.error('Inventory failed',e.code ?? e.name);process.exitCode=1; }
