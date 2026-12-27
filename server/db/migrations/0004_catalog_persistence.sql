CREATE TABLE menus (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid NOT NULL, branch_id uuid NOT NULL,
 name text NOT NULL, description text, published boolean NOT NULL DEFAULT false,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(branch_id,company_id) REFERENCES branches(id,company_id)
);
CREATE TABLE menu_categories (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid NOT NULL, branch_id uuid NOT NULL,
 name text NOT NULL, slug text NOT NULL, icon text, sort_order integer NOT NULL CHECK(sort_order>=0),
 visible boolean NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(branch_id,slug), UNIQUE(id,branch_id,company_id),
 FOREIGN KEY(branch_id,company_id) REFERENCES branches(id,company_id)
);
CREATE TABLE menu_products (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid NOT NULL, branch_id uuid NOT NULL,
 category_id uuid NOT NULL, name text NOT NULL, description text NOT NULL,
 price integer NOT NULL CHECK(price BETWEEN 0 AND 100000000), currency text NOT NULL, image_url text,
 translations jsonb NOT NULL CHECK(jsonb_typeof(translations)='object'), allergens text[] NOT NULL,
 available boolean NOT NULL, available_days integer[] NOT NULL CHECK(available_days <@ ARRAY[1,2,3,4,5,6,7]),
 station text NOT NULL CHECK(station IN ('kitchen','bar')), modifiers jsonb NOT NULL CHECK(jsonb_typeof(modifiers)='array'),
 published boolean NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(category_id,branch_id,company_id) REFERENCES menu_categories(id,branch_id,company_id)
);
CREATE INDEX ON menus(branch_id);
CREATE INDEX ON menu_products(branch_id,category_id);
ALTER TABLE sectors ADD COLUMN created_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE dining_tables ADD COLUMN qr_token text UNIQUE, ADD COLUMN qr_revoked_at timestamptz,
 ADD COLUMN assigned_user_id uuid, ADD FOREIGN KEY(assigned_user_id,company_id) REFERENCES users(id,company_id),
 ADD CHECK(qr_token IS NULL OR qr_token_hash=encode(digest(qr_token,'sha256'),'hex'));
ALTER TABLE dining_visits ADD COLUMN token text UNIQUE, ADD COLUMN expires_at timestamptz;
CREATE UNIQUE INDEX one_open_visit ON dining_visits(table_id) WHERE status='active' AND ended_at IS NULL;
DO $$ DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['menus','menu_categories','menu_products'] LOOP
  EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('CREATE POLICY tenant_scope ON %I USING (company_id=riboyo_company_context() AND branch_id=riboyo_branch_context())',t);
 END LOOP;
END $$;
GRANT SELECT,INSERT,UPDATE,DELETE ON menus,menu_categories,menu_products TO riboyo_app;
GRANT DELETE ON sectors,dining_tables TO riboyo_app;
CREATE FUNCTION riboyo_qr_scope(q text) RETURNS TABLE("companyId" uuid,"branchId" uuid,"assignedUserId" uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT t.company_id,t.branch_id,t.assigned_user_id FROM public.dining_tables t
 JOIN public.branches b ON b.id=t.branch_id JOIN public.companies c ON c.id=t.company_id
 WHERE t.qr_token_hash=encode(public.digest(q,'sha256'),'hex') AND t.qr_token=q
 AND b.status='active' AND c.status='active'
$$;
REVOKE ALL ON FUNCTION riboyo_qr_scope(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION riboyo_qr_scope(text) TO riboyo_app;
