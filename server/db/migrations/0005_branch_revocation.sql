CREATE FUNCTION riboyo_revoke_branch_sessions() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 UPDATE public.auth_sessions SET revoked_at=now()
 WHERE branch_id=NEW.id AND revoked_at IS NULL;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION riboyo_revoke_branch_sessions() FROM PUBLIC;
CREATE TRIGGER branch_inactive AFTER UPDATE OF status ON branches FOR EACH ROW
 WHEN (OLD.status IS DISTINCT FROM NEW.status AND NEW.status='inactive')
 EXECUTE FUNCTION riboyo_revoke_branch_sessions();
