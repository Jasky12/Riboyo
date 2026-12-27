ALTER TABLE sectors ENABLE ROW LEVEL SECURITY;
ALTER TABLE diners ENABLE ROW LEVEL SECURITY;
ALTER TABLE auth_sessions ENABLE ROW LEVEL SECURITY;

-- FOR ALL applies USING to new rows too when WITH CHECK is omitted.
CREATE POLICY tenant_sectors_isolation ON sectors FOR ALL
  USING (
    company_id = riboyo_company_context()
    AND (riboyo_branch_context() IS NULL OR branch_id = riboyo_branch_context())
  );

CREATE POLICY tenant_diners_isolation ON diners FOR ALL
  USING (EXISTS (
    SELECT 1 FROM dining_visits v
    WHERE v.id = diners.visit_id
      AND v.company_id = riboyo_company_context()
      AND (riboyo_branch_context() IS NULL OR v.branch_id = riboyo_branch_context())
  ));

-- Sessions without a branch are visible only in company-wide context.
CREATE POLICY tenant_sessions_isolation ON auth_sessions FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM users u
      WHERE u.id = auth_sessions.user_id AND u.company_id = riboyo_company_context()
    )
    AND (riboyo_branch_context() IS NULL OR branch_id = riboyo_branch_context())
    AND (branch_id IS NULL OR EXISTS (
      SELECT 1 FROM branches b
      WHERE b.id = auth_sessions.branch_id AND b.company_id = riboyo_company_context()
    ))
  );

REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON schema_migrations FROM riboyo_app, PUBLIC;
