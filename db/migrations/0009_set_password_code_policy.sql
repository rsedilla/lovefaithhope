-- migrate:up
-- 0009 set_password code policy (ADR 0035 Decision 2; SKILL.md §3.15, §3.19, §4.23; DM 1.1 "set_password", 4.5).
-- DM 1.1 and 4.5 require that lfh_auth can insert a `set_password` code only for an unclaimed staff account.
-- 0007 never built that: its one policy `auth_code_auth ... FOR ALL ... USING (true) WITH CHECK (true)` let
-- lfh_auth insert any code for any account, so only application code stood between "Forgot password" and a
-- first-password code for a claimed account. This migration makes the database refuse it.
--
-- What changes, all on lfh.auth_code for the lfh_auth login only (no table, column, row or other login):
--   1. The FOR ALL policy becomes one policy per command. SELECT, UPDATE and DELETE stay as open as before.
--   2. INSERT: a row of purpose `set_password` passes only when its user is `pending_verification`, has no
--      `password_hash` and is not a parent (the condition of DM 1.1 and ADR 0035 Decision 2). A disabled or
--      erased account, an active one, a parent, and a user that does not exist are all refused (42501). Other
--      purposes are not narrowed.
--   3. UPDATE: the table-level grant becomes a column grant on `attempts` and `consumed_at`, the only two
--      columns the auth module changes (apps/api/src/auth/sql.ts). Without this the INSERT rule could be walked
--      round on the same login: insert a `reset_password` code for a claimed account, then UPDATE its purpose
--      (a policy's WITH CHECK cannot compare the old row with the new one, and a WITH CHECK on the account's
--      state would stop the used code being marked used after the account became active).
--
-- The policy reads lfh.app_user as lfh_auth, which that login may already read (policy app_user_auth_select).
-- Every auth_code writer locks the app_user row first (DM 1.1, one lock order), so the account's state cannot
-- change between this check and the insert on that path; the statement that later uses the code repeats the
-- condition (ADR 0035 Decision 2), so a code that slipped through a race outside that path is still useless.
--
-- Locks: DROP/CREATE POLICY and REVOKE/GRANT take a short ACCESS EXCLUSIVE lock on lfh.auth_code, a small
-- operational table (rows live 24 hours, §10.13). No row is read or rewritten. dbmate runs this file in one
-- transaction, so there is no moment with no policy (deny-all for a moment would only be a failed request anyway)
-- and none with the old grant and the new policy mixed.
-- Expand-then-contract (§12.4): the previous API release inserts no `set_password` code and updates only
-- `attempts` and `consumed_at`, so it keeps working on this schema.

DROP POLICY auth_code_auth ON lfh.auth_code;
CREATE POLICY auth_code_auth_select ON lfh.auth_code FOR SELECT TO lfh_auth USING (true);
CREATE POLICY auth_code_auth_update ON lfh.auth_code FOR UPDATE TO lfh_auth USING (true) WITH CHECK (true);
CREATE POLICY auth_code_auth_delete ON lfh.auth_code FOR DELETE TO lfh_auth USING (true);
CREATE POLICY auth_code_auth_insert ON lfh.auth_code FOR INSERT TO lfh_auth
  WITH CHECK (purpose <> 'set_password'
              OR EXISTS (SELECT 1 FROM lfh.app_user u
                         WHERE u.id = auth_code.user_id
                           AND u.status = 'pending_verification'
                           AND u.password_hash IS NULL
                           AND u.role <> 'parent'));

REVOKE UPDATE ON lfh.auth_code FROM lfh_auth;
GRANT UPDATE (attempts, consumed_at) ON lfh.auth_code TO lfh_auth;

-- migrate:down
-- Puts back exactly what 0007 had: the one FOR ALL policy and the table-level UPDATE grant. No table, column or
-- row is touched (SKILL.md §12.13). After this undo the database no longer refuses a set_password code for a
-- claimed account: roll the API back to a version that never issues one (before ADR 0035) first.
DROP POLICY auth_code_auth_insert ON lfh.auth_code;
DROP POLICY auth_code_auth_delete ON lfh.auth_code;
DROP POLICY auth_code_auth_update ON lfh.auth_code;
DROP POLICY auth_code_auth_select ON lfh.auth_code;
CREATE POLICY auth_code_auth ON lfh.auth_code FOR ALL TO lfh_auth USING (true) WITH CHECK (true);
REVOKE UPDATE (attempts, consumed_at) ON lfh.auth_code FROM lfh_auth;
GRANT UPDATE ON lfh.auth_code TO lfh_auth;
