CREATE UNIQUE INDEX dining_visits_cart_scope ON dining_visits(id,branch_id,company_id);
CREATE UNIQUE INDEX diners_cart_scope ON diners(id,visit_id);
CREATE TABLE cart_drafts (
  diner_id uuid PRIMARY KEY,
  visit_id uuid NOT NULL,
  branch_id uuid NOT NULL,
  company_id uuid NOT NULL,
  version uuid NOT NULL DEFAULT gen_random_uuid(),
  lines jsonb NOT NULL DEFAULT '[]' CHECK(jsonb_typeof(lines)='array' AND jsonb_array_length(lines)<=30),
  note text NOT NULL DEFAULT '' CHECK(length(note)<=300),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (diner_id,visit_id) REFERENCES diners(id,visit_id),
  FOREIGN KEY (visit_id,branch_id,company_id) REFERENCES dining_visits(id,branch_id,company_id)
);
ALTER TABLE cart_drafts ENABLE ROW LEVEL SECURITY;
CREATE POLICY private_cart ON cart_drafts USING (
  company_id=riboyo_company_context() AND branch_id=riboyo_branch_context()
  AND EXISTS (SELECT FROM diners d JOIN dining_visits v ON v.id=d.visit_id
    WHERE d.id=cart_drafts.diner_id AND v.id=cart_drafts.visit_id
    AND d.token_hash=current_setting('app.guest_hash',true)
    AND v.status='active' AND v.ended_at IS NULL AND v.expires_at>now())
);
GRANT SELECT,INSERT,UPDATE(lines,note,version,updated_at) ON cart_drafts TO riboyo_app;
CREATE FUNCTION riboyo_expire_cart() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public AS $$
BEGIN
  DELETE FROM public.cart_drafts WHERE visit_id=NEW.id;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION riboyo_expire_cart() FROM PUBLIC;
CREATE TRIGGER expire_cart AFTER UPDATE OF status,ended_at ON dining_visits
FOR EACH ROW WHEN (NEW.status <> 'active' OR NEW.ended_at IS NOT NULL)
EXECUTE FUNCTION riboyo_expire_cart();
