-- Only a provisioned backend can issue a global session, even if an application
-- connection sets app.user_id to a known administrator UUID.
CREATE TABLE identity_bootstrap (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 issuer_digest bytea NOT NULL
);
REVOKE ALL ON identity_bootstrap FROM PUBLIC,riboyo_app;
CREATE FUNCTION riboyo_issuer() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
 SET search_path=pg_catalog,public AS $$
 SELECT EXISTS(SELECT FROM public.identity_bootstrap
 WHERE issuer_digest=public.digest(nullif(current_setting('app.issuer',true),''),'sha256'))
$$;
REVOKE ALL ON FUNCTION riboyo_issuer() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION riboyo_issuer() TO riboyo_app;
DROP POLICY global_session ON auth_sessions;
CREATE POLICY global_session ON auth_sessions FOR SELECT USING (
 user_id=riboyo_actor() AND branch_id IS NULL AND token_hash=current_setting('app.session_hash',true)
 AND riboyo_admin());
CREATE POLICY global_issue ON auth_sessions FOR INSERT WITH CHECK (
 user_id=riboyo_actor() AND branch_id IS NULL AND riboyo_issuer()
 AND EXISTS(SELECT FROM users u WHERE u.id=user_id AND u.company_id IS NULL));
CREATE POLICY global_touch ON auth_sessions FOR UPDATE USING (
 user_id=riboyo_actor() AND branch_id IS NULL AND token_hash=current_setting('app.session_hash',true)
 AND riboyo_admin()) WITH CHECK(user_id=riboyo_actor() AND branch_id IS NULL);
DROP POLICY global_self ON users;
CREATE POLICY global_self ON users FOR SELECT USING(
 company_id IS NULL AND id=riboyo_actor() AND (riboyo_issuer() OR riboyo_admin()));
REVOKE UPDATE ON auth_sessions, users, companies FROM riboyo_app;
GRANT UPDATE(last_seen_at,revoked_at,branch_id) ON auth_sessions TO riboyo_app;
GRANT UPDATE(display_name,locale,status,password_hash,session_version,email_verified_at) ON users TO riboyo_app;
GRANT UPDATE(name,category,rut,phone,contact_email,address,city,status) ON companies TO riboyo_app;

-- A tenant session cannot be used to grant the global role or to create
-- another owner. Initial owner registration runs before the company has users.
CREATE FUNCTION riboyo_first_owner(cid uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
 SET search_path=pg_catalog,public AS $$
 SELECT NOT EXISTS(SELECT FROM role_assignments WHERE company_id=cid AND role='owner')
$$;
REVOKE ALL ON FUNCTION riboyo_first_owner(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION riboyo_first_owner(uuid) TO riboyo_app;
CREATE POLICY owner_guard ON role_assignments AS RESTRICTIVE FOR INSERT
 WITH CHECK(role<>'super_admin' AND (role<>'owner' OR riboyo_admin() OR riboyo_first_owner(company_id)));
CREATE POLICY protect_owner ON role_assignments AS RESTRICTIVE FOR DELETE USING(role NOT IN ('super_admin','owner'));
CREATE POLICY tenant_status ON companies AS RESTRICTIVE FOR UPDATE
 USING(riboyo_admin() OR status='active') WITH CHECK(riboyo_admin() OR status='active');
CREATE FUNCTION riboyo_prune_limits() RETURNS void LANGUAGE sql SECURITY DEFINER
 SET search_path=pg_catalog,public AS $$
 DELETE FROM rate_limit_buckets WHERE updated_at < now()-interval '1 day'
$$;
REVOKE ALL ON FUNCTION riboyo_prune_limits() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION riboyo_prune_limits() TO riboyo_app;
