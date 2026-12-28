ALTER TABLE orders
  ALTER COLUMN diner_id DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'guest' CHECK(source IN ('guest','waiter')),
  ADD COLUMN IF NOT EXISTS waiter_id uuid,
  ADD COLUMN IF NOT EXISTS diner_name text,
  ADD COLUMN IF NOT EXISTS note text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS lines jsonb NOT NULL DEFAULT '[]'::jsonb CHECK(jsonb_typeof(lines)='array'),
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_idempotency_key_key;
ALTER TABLE orders ADD CONSTRAINT orders_visit_idempotency_key_unique UNIQUE(visit_id,idempotency_key);
ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_waiter_id_fkey;
ALTER TABLE orders ADD CONSTRAINT orders_waiter_id_fkey FOREIGN KEY(waiter_id) REFERENCES users(id);

CREATE TABLE IF NOT EXISTS bill_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  visit_id uuid NOT NULL UNIQUE REFERENCES dining_visits(id),
  diner_id uuid REFERENCES diners(id),
  mode text NOT NULL CHECK(mode IN ('mine','equal','all')),
  method text NOT NULL CHECK(method IN ('cash','card','transfer')),
  shares jsonb NOT NULL CHECK(jsonb_typeof(shares)='array'),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS service_calls (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid NOT NULL,
  branch_id uuid NOT NULL, table_id uuid NOT NULL, visit_id uuid,
  kind text NOT NULL, status text NOT NULL DEFAULT 'open', payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(), resolved_at timestamptz,
  FOREIGN KEY(branch_id,company_id) REFERENCES branches(id,company_id),
  FOREIGN KEY(table_id,branch_id) REFERENCES dining_tables(id,branch_id),
  FOREIGN KEY(visit_id) REFERENCES dining_visits(id)
);
CREATE TABLE IF NOT EXISTS operational_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid NOT NULL,
  branch_id uuid NOT NULL, user_id uuid, visit_id uuid, kind text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb, created_at timestamptz NOT NULL DEFAULT now(), read_at timestamptz,
  FOREIGN KEY(branch_id,company_id) REFERENCES branches(id,company_id),
  FOREIGN KEY(user_id) REFERENCES users(id), FOREIGN KEY(visit_id) REFERENCES dining_visits(id)
);
CREATE TABLE IF NOT EXISTS operational_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid NOT NULL, branch_id uuid NOT NULL,
  actor_user_id uuid, visit_id uuid, entity_type text NOT NULL, entity_id uuid NOT NULL,
  action text NOT NULL, payload jsonb NOT NULL DEFAULT '{}'::jsonb, created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(branch_id,company_id) REFERENCES branches(id,company_id)
);

ALTER TABLE bill_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE service_calls ENABLE ROW LEVEL SECURITY;
ALTER TABLE operational_notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE operational_audit ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_bill_requests ON bill_requests USING(EXISTS(SELECT 1 FROM dining_visits v WHERE v.id=visit_id AND v.company_id=riboyo_company_context() AND (riboyo_branch_context() IS NULL OR v.branch_id=riboyo_branch_context())));
CREATE POLICY tenant_service_calls ON service_calls USING(company_id=riboyo_company_context() AND (riboyo_branch_context() IS NULL OR branch_id=riboyo_branch_context()));
CREATE POLICY tenant_operational_notifications ON operational_notifications USING(company_id=riboyo_company_context() AND (riboyo_branch_context() IS NULL OR branch_id=riboyo_branch_context()));
CREATE POLICY tenant_operational_audit ON operational_audit USING(company_id=riboyo_company_context() AND (riboyo_branch_context() IS NULL OR branch_id=riboyo_branch_context()));
GRANT SELECT,INSERT,UPDATE,DELETE ON orders,bill_requests,service_calls,operational_notifications,operational_audit TO riboyo_app;
CREATE INDEX IF NOT EXISTS idx_orders_visit_created ON orders(visit_id,created_at,id);
CREATE INDEX IF NOT EXISTS idx_calls_branch_status ON service_calls(branch_id,status,created_at);
CREATE INDEX IF NOT EXISTS idx_notifications_user_unread ON operational_notifications(user_id,read_at,created_at);
