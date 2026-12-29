-- The migration runner verifies the configured issuer before this migration.
-- Reject unsigned or replayed settings even when a login can SET custom GUCs.
CREATE FUNCTION public.riboyo_valid_scope() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
  WITH scope AS (
    SELECT ARRAY(
      SELECT coalesce(current_setting('app.'||s,true),'')
      FROM unnest(ARRAY['user_id','company_id','branch_id','role_codes','session_hash','guest_hash','rate_key'])
        WITH ORDINALITY f(s,n) ORDER BY n
    ) AS fields
  )
  SELECT EXISTS (
    SELECT 1 FROM public.identity_bootstrap b CROSS JOIN scope
    WHERE NOT EXISTS (SELECT FROM unnest(fields) v WHERE strpos(v,'|')>0)
      AND current_setting('app.scope_mac',true)=encode(public.hmac(
        convert_to(concat_ws('|','riboyo-v1',current_database(),pg_backend_pid(),txid_current(),
          array_to_string(fields,'|')), 'UTF8'), b.issuer_digest,'sha256'),'hex')
  )
$$;
REVOKE ALL ON FUNCTION public.riboyo_valid_scope() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.riboyo_valid_scope() TO riboyo_app;

-- Never interpret an invalid branch as a company-wide grant.
CREATE OR REPLACE FUNCTION public.riboyo_company_context() RETURNS uuid
LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
 SELECT CASE WHEN public.riboyo_valid_scope() THEN nullif(current_setting('app.company_id',true),'')::uuid END
$$;
CREATE OR REPLACE FUNCTION public.riboyo_branch_context() RETURNS uuid
LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
 SELECT CASE WHEN public.riboyo_valid_scope() THEN nullif(current_setting('app.branch_id',true),'')::uuid END
$$;
CREATE OR REPLACE FUNCTION public.riboyo_actor() RETURNS uuid
LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
 SELECT CASE WHEN public.riboyo_valid_scope() THEN nullif(current_setting('app.user_id',true),'')::uuid END
$$;
REVOKE EXECUTE ON FUNCTION riboyo_company_context(),riboyo_branch_context(),riboyo_actor(),riboyo_role_scope() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION riboyo_company_context(),riboyo_branch_context(),riboyo_actor() TO riboyo_app;

DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['companies','branches','users','role_assignments','auth_sessions',
   'invitations','audit_events','recovery_challenges','rate_limit_buckets',
   'menus','menu_categories','menu_products','dining_tables','sectors','dining_visits','diners',
   'orders','bills','payments','bill_requests','service_calls','operational_audit',
   'operational_notifications','cart_drafts'] LOOP
   EXECUTE format('CREATE POLICY authenticated_scope ON public.%I AS RESTRICTIVE TO riboyo_app
     USING ((SELECT public.riboyo_valid_scope())) WITH CHECK ((SELECT public.riboyo_valid_scope()))',t);
 END LOOP;
 FOREACH t IN ARRAY ARRAY['dining_tables','sectors','dining_visits','diners','orders','bills',
   'payments','bill_requests','service_calls','operational_audit','operational_notifications'] LOOP
   EXECUTE format('CREATE POLICY explicit_branch ON public.%I AS RESTRICTIVE TO riboyo_app
     USING ((SELECT public.riboyo_branch_context()) IS NOT NULL)',t);
 END LOOP;
END $$;

-- Narrow the public entry points. Internal resolvers remain owner-only.
ALTER FUNCTION public.riboyo_identity(text,text) RENAME TO riboyo_identity_internal;
ALTER FUNCTION public.riboyo_qr_scope(text) RENAME TO riboyo_qr_scope_internal;
ALTER FUNCTION public.riboyo_first_owner(uuid) RENAME TO riboyo_first_owner_internal;
REVOKE ALL ON FUNCTION public.riboyo_identity_internal(text,text),public.riboyo_qr_scope_internal(text),
 public.riboyo_first_owner_internal(uuid) FROM PUBLIC,riboyo_app;
CREATE FUNCTION public.riboyo_identity(kind text,proof text)
RETURNS TABLE(uid uuid,cid uuid,bid uuid,roles jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT p.* FROM public.riboyo_identity_internal(kind,proof) p
 WHERE public.riboyo_valid_scope() AND (kind <> 'session' OR EXISTS (
   SELECT FROM public.auth_sessions s WHERE s.user_id=p.uid AND s.token_hash=proof
   AND s.last_seen_at>statement_timestamp()-interval '4 hours'))
$$;
CREATE FUNCTION public.riboyo_qr_scope(q text)
RETURNS TABLE("companyId" uuid,"branchId" uuid,"assignedUserId" uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT * FROM public.riboyo_qr_scope_internal(q) WHERE public.riboyo_valid_scope()
$$;
CREATE FUNCTION public.riboyo_first_owner(cid uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT cid=public.riboyo_company_context() AND public.riboyo_first_owner_internal(cid)
$$;
REVOKE ALL ON FUNCTION riboyo_identity(text,text),riboyo_qr_scope(text),riboyo_first_owner(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION riboyo_identity(text,text),riboyo_qr_scope(text),riboyo_first_owner(uuid) TO riboyo_app;
ALTER POLICY owner_guard ON public.role_assignments WITH CHECK
 (role<>'super_admin' AND (role<>'owner' OR riboyo_admin() OR riboyo_first_owner(company_id)));
ALTER FUNCTION riboyo_identity_internal(text,text) SET search_path=pg_catalog,public,pg_temp;
ALTER FUNCTION riboyo_admin() SET search_path=pg_catalog,public,pg_temp;
ALTER FUNCTION riboyo_first_owner_internal(uuid) SET search_path=pg_catalog,public,pg_temp;
ALTER FUNCTION riboyo_revoke() SET search_path=pg_catalog,public,pg_temp;
ALTER FUNCTION riboyo_prune_limits() SET search_path=pg_catalog,public,pg_temp;
ALTER FUNCTION riboyo_role_scope() SET search_path=pg_catalog,public,pg_temp;
REVOKE CREATE ON SCHEMA public FROM PUBLIC,riboyo_app;

-- Reuse the existing cart scope keys. Existing data must validate, never silently repair it.
ALTER TABLE orders
 ADD CONSTRAINT orders_visit_scope FOREIGN KEY(visit_id,branch_id,company_id) REFERENCES dining_visits(id,branch_id,company_id),
 ADD CONSTRAINT orders_diner_scope FOREIGN KEY(diner_id,visit_id) REFERENCES diners(id,visit_id),
 ADD CONSTRAINT orders_waiter_scope FOREIGN KEY(waiter_id,company_id) REFERENCES users(id,company_id);
ALTER TABLE bill_requests ADD CONSTRAINT request_diner_scope FOREIGN KEY(diner_id,visit_id) REFERENCES diners(id,visit_id);
CREATE UNIQUE INDEX visit_table_scope ON dining_visits(id,table_id,branch_id,company_id);
ALTER TABLE service_calls ADD CONSTRAINT calls_visit_scope FOREIGN KEY(visit_id,table_id,branch_id,company_id)
 REFERENCES dining_visits(id,table_id,branch_id,company_id);
ALTER TABLE operational_notifications
 ADD CONSTRAINT notification_target_scope FOREIGN KEY(user_id,company_id) REFERENCES users(id,company_id),
 ADD CONSTRAINT notification_visit_scope FOREIGN KEY(visit_id,branch_id,company_id) REFERENCES dining_visits(id,branch_id,company_id);
ALTER TABLE operational_audit
 ADD CONSTRAINT operational_actor_scope FOREIGN KEY(actor_user_id,company_id) REFERENCES users(id,company_id),
 ADD CONSTRAINT audit_visit_scope FOREIGN KEY(visit_id,branch_id,company_id) REFERENCES dining_visits(id,branch_id,company_id);

-- Payments reference a visit through the bill. Neither reference may be reassigned.
DO $$ BEGIN
 IF EXISTS (SELECT FROM payments p JOIN bills b ON b.id=p.bill_id JOIN diners d ON d.id=p.diner_id
   WHERE d.visit_id<>b.visit_id) THEN RAISE EXCEPTION 'Existing payment scope mismatch'; END IF;
END $$;
CREATE POLICY payment_diner_scope ON payments AS RESTRICTIVE FOR INSERT TO riboyo_app
 WITH CHECK(diner_id IS NULL OR EXISTS(SELECT FROM bills b JOIN diners d ON d.visit_id=b.visit_id
   WHERE b.id=payments.bill_id AND d.id=payments.diner_id));
REVOKE UPDATE,DELETE ON operational_audit,payments,service_calls,operational_notifications,orders FROM riboyo_app;
REVOKE UPDATE ON diners,bills,bill_requests,branches,invitations,recovery_challenges FROM riboyo_app;
GRANT UPDATE(status,resolved_at) ON service_calls TO riboyo_app;
GRANT UPDATE(read_at) ON operational_notifications TO riboyo_app;
GRANT UPDATE(diner_id,status,total_minor,source,waiter_id,diner_name,note,lines,updated_at) ON orders TO riboyo_app;
GRANT UPDATE(nickname) ON diners TO riboyo_app;
GRANT UPDATE(status,total_minor,paid_minor) ON bills TO riboyo_app;
GRANT UPDATE(diner_id,mode,method,shares) ON bill_requests TO riboyo_app;
GRANT UPDATE(name,slug,city,address,capacity,status,currency_code,time_zone,payment_methods,stations) ON branches TO riboyo_app;
GRANT UPDATE(accepted_at,revoked_at) ON invitations TO riboyo_app;
GRANT UPDATE(used_at) ON recovery_challenges TO riboyo_app;
