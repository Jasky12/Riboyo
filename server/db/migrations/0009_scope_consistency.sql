-- Check the relational binding as well as the provenance of the context.
-- The definer sees the directory without recursively invoking its policies.
CREATE FUNCTION public.riboyo_consistent_scope() RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE actor uuid; company uuid; branch uuid;
BEGIN
 IF NOT public.riboyo_valid_scope() THEN RETURN false; END IF;
 actor := nullif(current_setting('app.user_id',true),'')::uuid;
 company := nullif(current_setting('app.company_id',true),'')::uuid;
 branch := nullif(current_setting('app.branch_id',true),'')::uuid;
 IF actor IS NOT NULL AND NOT EXISTS (
   SELECT FROM public.users u WHERE u.id=actor AND u.company_id IS NOT DISTINCT FROM company
   AND u.status='active'
 ) THEN RETURN false; END IF;
 -- Directory operations, initial registration and global administration do not select a branch.
 IF branch IS NULL THEN RETURN true; END IF;
 IF NOT EXISTS (SELECT FROM public.branches b JOIN public.companies c ON c.id=b.company_id
   WHERE b.id=branch AND b.company_id=company AND c.status='active' AND b.status='active')
 THEN RETURN false; END IF;
 -- Signed QR operations have no employee, and are additionally checked against the visit.
 RETURN actor IS NULL OR EXISTS (
   SELECT FROM public.role_assignments r WHERE r.user_id=actor AND r.company_id=company
   AND ((r.role='owner' AND r.branch_id IS NULL) OR r.branch_id=branch)
 );
EXCEPTION WHEN invalid_text_representation THEN RETURN false;
END $$;
REVOKE ALL ON FUNCTION public.riboyo_consistent_scope() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.riboyo_consistent_scope() TO riboyo_app;
DO $$
DECLARE t text;
BEGIN
 FOR t IN SELECT tablename FROM pg_catalog.pg_policies
   WHERE schemaname='public' AND policyname='authenticated_scope'
 LOOP
   EXECUTE format('ALTER POLICY authenticated_scope ON public.%I
     USING ((SELECT public.riboyo_consistent_scope()))
     WITH CHECK ((SELECT public.riboyo_consistent_scope()))',t);
 END LOOP;
END $$;

-- Retain the application write columns but never allow changing a tenant key.
DO $$
DECLARE t text; fields text;
BEGIN
 FOREACH t IN ARRAY ARRAY['menus','menu_categories','menu_products','sectors','dining_tables','dining_visits']
 LOOP
   SELECT string_agg(quote_ident(attname),',' ORDER BY attnum) INTO fields
   FROM pg_catalog.pg_attribute WHERE attrelid=format('public.%I',t)::regclass
     AND attnum>0 AND NOT attisdropped AND attname NOT IN ('id','branch_id','company_id');
   EXECUTE format('REVOKE UPDATE ON public.%I FROM riboyo_app',t);
   EXECUTE format('GRANT UPDATE(%s) ON public.%I TO riboyo_app',fields,t);
 END LOOP;
END $$;
