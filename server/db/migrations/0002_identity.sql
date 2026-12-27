ALTER TABLE companies ADD COLUMN category text, ADD COLUMN rut text, ADD COLUMN phone text,
 ADD COLUMN contact_email text, ADD COLUMN address text, ADD COLUMN city text;
ALTER TABLE branches DROP CONSTRAINT branches_status_check,
 ADD CHECK(status IN ('active','maintenance','inactive')),
 ADD COLUMN city text NOT NULL DEFAULT '', ADD COLUMN address text NOT NULL DEFAULT '',
 ADD COLUMN capacity integer CHECK(capacity > 0), ADD COLUMN payment_methods text[] NOT NULL DEFAULT '{}',
 ADD COLUMN stations jsonb NOT NULL DEFAULT '[]';
ALTER TABLE users ALTER COLUMN company_id DROP NOT NULL,
 ADD COLUMN email_normalized text GENERATED ALWAYS AS (lower(btrim(email))) STORED UNIQUE,
 ADD COLUMN email_verified_at timestamptz, ADD COLUMN created_at timestamptz NOT NULL DEFAULT now(),
 ADD CHECK(locale IN ('es','en','fr','ht','pt','it'));
ALTER TABLE role_assignments DROP CONSTRAINT role_assignments_pkey,
 DROP CONSTRAINT role_assignments_role_check, ALTER COLUMN branch_id DROP NOT NULL,
 ALTER COLUMN company_id DROP NOT NULL, ADD COLUMN id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 ADD COLUMN created_at timestamptz NOT NULL DEFAULT now(),
 ADD UNIQUE NULLS NOT DISTINCT(user_id,branch_id,role),
 ADD CHECK((role='super_admin' AND company_id IS NULL AND branch_id IS NULL)
 OR (role='owner' AND company_id IS NOT NULL AND branch_id IS NULL)
 OR (role IN ('branch_admin','waiter','bar','kitchen') AND company_id IS NOT NULL AND branch_id IS NOT NULL)),
 ADD CHECK(actions <@ ARRAY['read','create','update','delete'] AND 'read'=ANY(actions)
 AND (role IN ('branch_admin','owner','super_admin') OR actions=ARRAY['read']));
-- A composite FK alone cannot check null-company assignments.
CREATE FUNCTION riboyo_role_scope() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog,public AS $$
BEGIN
 IF NOT EXISTS (SELECT FROM public.users u WHERE u.id=NEW.user_id AND u.company_id IS NOT DISTINCT FROM NEW.company_id)
 THEN RAISE EXCEPTION 'Invalid role scope' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER validate_role_scope BEFORE INSERT OR UPDATE ON role_assignments
 FOR EACH ROW EXECUTE FUNCTION riboyo_role_scope();
ALTER TABLE auth_sessions ADD COLUMN session_version integer NOT NULL DEFAULT 1,
 ADD COLUMN last_seen_at timestamptz NOT NULL DEFAULT now(),
 ADD CONSTRAINT session_branch_fk FOREIGN KEY(branch_id) REFERENCES branches(id);
CREATE TABLE recovery_challenges (
 id uuid PRIMARY KEY, user_id uuid NOT NULL REFERENCES users(id), token_hash text UNIQUE NOT NULL,
 created_at timestamptz NOT NULL, expires_at timestamptz NOT NULL, used_at timestamptz
);
CREATE INDEX recovery_user ON recovery_challenges(user_id,expires_at);
CREATE TABLE invitations (
 id uuid PRIMARY KEY, company_id uuid NOT NULL REFERENCES companies(id), email text NOT NULL,
 token_hash text UNIQUE NOT NULL, assignments jsonb NOT NULL CHECK(jsonb_typeof(assignments)='array'),
 created_at timestamptz NOT NULL, expires_at timestamptz NOT NULL, accepted_at timestamptz, revoked_at timestamptz
);
CREATE INDEX invitation_company ON invitations(company_id,email);
CREATE TABLE audit_events (
 id uuid PRIMARY KEY, actor_user_id uuid NOT NULL REFERENCES users(id), company_id uuid NOT NULL REFERENCES companies(id),
 action text NOT NULL, created_at timestamptz NOT NULL
);
CREATE INDEX audit_company ON audit_events(company_id,created_at);
CREATE TABLE rate_limit_buckets (
 scope text NOT NULL, key_hash text NOT NULL, window_start timestamptz NOT NULL,
 hits integer NOT NULL, max_hits integer NOT NULL, blocked_until timestamptz, updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(scope,key_hash,window_start)
);
CREATE INDEX rate_expiry ON rate_limit_buckets(updated_at);

-- Bootstrap from a single credential, never from a client-provided tenant or role.
CREATE FUNCTION riboyo_identity(kind text, proof text)
 RETURNS TABLE(uid uuid, cid uuid, bid uuid, roles jsonb)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 WITH principal AS (
 SELECT u.id,u.company_id,NULL::uuid AS branch_id FROM users u
 WHERE kind='email' AND u.email_normalized=proof
 UNION ALL
 SELECT u.id,u.company_id,s.branch_id FROM auth_sessions s JOIN users u ON u.id=s.user_id
 WHERE kind='session' AND s.token_hash=proof AND s.revoked_at IS NULL AND s.expires_at>now()
 AND s.session_version=u.session_version AND u.status='active' AND u.email_verified_at IS NOT NULL
 UNION ALL
 SELECT u.id,u.company_id,NULL FROM recovery_challenges r JOIN users u ON u.id=r.user_id
 WHERE kind='recovery' AND r.token_hash=proof AND r.used_at IS NULL AND r.expires_at>now()
 UNION ALL
 SELECT NULL,i.company_id,NULL FROM invitations i WHERE kind='invite' AND i.token_hash=proof
 AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.expires_at>now()
 )
 SELECT p.id,p.company_id,p.branch_id,COALESCE((SELECT jsonb_agg(r.role) FROM role_assignments r
 WHERE r.user_id=p.id AND (r.branch_id IS NULL OR EXISTS
 (SELECT FROM branches b WHERE b.id=r.branch_id AND b.status='active'))),'[]')
 FROM principal p WHERE p.company_id IS NULL OR EXISTS
 (SELECT FROM companies c WHERE c.id=p.company_id AND c.status='active')
$$;
CREATE FUNCTION riboyo_admin() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
 SET search_path=pg_catalog,public AS $$
 SELECT EXISTS(SELECT FROM riboyo_identity('session',current_setting('app.session_hash',true)) p
 WHERE p.cid IS NULL AND p.roles ? 'super_admin')
$$;
REVOKE ALL ON FUNCTION riboyo_identity(text,text), riboyo_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION riboyo_identity(text,text), riboyo_admin() TO riboyo_app;
CREATE FUNCTION riboyo_actor() RETURNS uuid LANGUAGE sql STABLE AS $$
 SELECT nullif(current_setting('app.user_id',true),'')::uuid
$$;
CREATE POLICY global_self ON users FOR SELECT USING(company_id IS NULL AND id=riboyo_actor());
CREATE POLICY global_profile ON users FOR UPDATE USING(company_id IS NULL AND id=riboyo_actor() AND riboyo_admin());
CREATE POLICY global_roles ON role_assignments FOR SELECT USING(company_id IS NULL AND user_id=riboyo_actor());
CREATE POLICY global_session ON auth_sessions USING(branch_id IS NULL AND user_id=riboyo_actor()
 AND EXISTS(SELECT FROM users u WHERE u.id=user_id AND u.company_id IS NULL));
CREATE POLICY admin_companies ON companies FOR SELECT USING(riboyo_admin());
CREATE POLICY admin_status ON companies FOR UPDATE USING(riboyo_admin());
CREATE POLICY admin_branches ON branches FOR SELECT USING(riboyo_admin());
CREATE POLICY admin_users ON users FOR SELECT USING(riboyo_admin());
CREATE POLICY admin_roles ON role_assignments FOR SELECT USING(riboyo_admin());
CREATE POLICY admin_grant ON role_assignments FOR INSERT WITH CHECK(riboyo_admin() AND company_id IS NOT NULL);
CREATE POLICY admin_revoke ON role_assignments FOR DELETE USING(riboyo_admin() AND company_id IS NOT NULL);
ALTER TABLE recovery_challenges ENABLE ROW LEVEL SECURITY;
ALTER TABLE invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE rate_limit_buckets ENABLE ROW LEVEL SECURITY;
CREATE POLICY own_recovery ON recovery_challenges USING(user_id=riboyo_actor()
 AND EXISTS(SELECT FROM users u WHERE u.id=user_id AND u.company_id=riboyo_company_context()));
CREATE POLICY tenant_invitations ON invitations USING(company_id=riboyo_company_context());
CREATE POLICY tenant_audit ON audit_events FOR SELECT USING(company_id=riboyo_company_context() OR riboyo_admin());
CREATE POLICY write_audit ON audit_events FOR INSERT WITH CHECK(actor_user_id=riboyo_actor()
 AND (company_id=riboyo_company_context() OR riboyo_admin()));
CREATE POLICY rate_key ON rate_limit_buckets USING(key_hash=current_setting('app.rate_key',true));
GRANT SELECT,INSERT,UPDATE ON invitations,recovery_challenges,rate_limit_buckets TO riboyo_app;
GRANT SELECT,INSERT ON audit_events TO riboyo_app;
REVOKE UPDATE ON role_assignments FROM riboyo_app;
GRANT DELETE ON role_assignments TO riboyo_app;
-- Revoke in the same transaction even when the caller cannot read other sessions.
CREATE FUNCTION riboyo_revoke() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
 SET search_path=pg_catalog,public AS $$
DECLARE target uuid;
BEGIN
 IF TG_TABLE_NAME='companies' THEN
   UPDATE auth_sessions SET revoked_at=now() WHERE revoked_at IS NULL AND user_id IN
    (SELECT id FROM users WHERE company_id=NEW.id);
   UPDATE recovery_challenges SET used_at=now() WHERE used_at IS NULL AND user_id IN
    (SELECT id FROM users WHERE company_id=NEW.id);
   RETURN NEW;
 ELSIF TG_TABLE_NAME='users' THEN target:=NEW.id;
 ELSIF TG_OP='DELETE' THEN target:=OLD.user_id;
 ELSE target:=NEW.user_id; END IF;
 UPDATE auth_sessions SET revoked_at=now() WHERE user_id=target AND revoked_at IS NULL;
 UPDATE recovery_challenges SET used_at=now() WHERE user_id=target AND used_at IS NULL;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION riboyo_revoke() FROM PUBLIC;
CREATE TRIGGER suspended AFTER UPDATE OF status ON companies FOR EACH ROW
 WHEN (NEW.status='suspended') EXECUTE FUNCTION riboyo_revoke();
CREATE TRIGGER credentials_changed AFTER UPDATE ON users FOR EACH ROW
 WHEN (NEW.session_version<>OLD.session_version OR NEW.status<>OLD.status) EXECUTE FUNCTION riboyo_revoke();
CREATE TRIGGER access_changed AFTER INSERT OR DELETE ON role_assignments FOR EACH ROW EXECUTE FUNCTION riboyo_revoke();
