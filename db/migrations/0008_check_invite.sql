-- migrate:up
-- 0008 check_invite: parent sign-up is invite-only (ADR 0027; SKILL.md §3.19, §3.20). The API asks, on the
-- lfh_auth login and before it makes the account, whether the typed invite code is live for this email. The
-- function answers only yes or no and changes nothing; the code is still used up later by consume_invite() on
-- lfh_app, after the email is verified (§3.20, DM 4.7). dbmate runs this file in one transaction, so the
-- function is created, revoked from PUBLIC and granted with no window where it is open (§4.15, §4.16).
--
-- Actor check (§4.16). At sign-up there is no account yet, so there is no app.user_id / actor_role() to check
-- (actor_role() is NULL for every login but lfh_app). The check is on the calling login instead, the way the
-- other definer functions without a human actor do it (run_retention() and meeting_link_for_notification()
-- check session_user = 'lfh_worker', DM 4.7): only the lfh_auth login gets an answer, every other caller gets
-- false. EXECUTE is granted to lfh_auth only, so this is a second gate, not the only one. lfh_auth still has no
-- grant on link_invite or guardian (§4.10); this definer function is the one read path, and it returns a boolean.
--
-- Matching (Guardian run 2, High: the answer must not reveal whether an email belongs to an invited family,
-- SKILL.md §3.15, §3.20). The answer depends only on the typed code and that invite's own recorded email:
--   find the live invite with this hash; true only if its guardian has no account and either no recorded
--   contact_email or a contact_email equal to the typed email (plain equality; both are lowercase by CHECK and
--   the API lowercases the email). Other invites are never looked up by the typed email.
-- "Live" = not consumed, not voided, not expired, and under the 5-failure limit (failed_attempts < 5; the fifth
-- failure also voids it, so this is belt and braces). Wrong codes here are not counted against any invite
-- (ADR 0027 Decision 3): no invite matched. The per-IP limit in the API bounds guessing.
--
-- Known difference from consume_invite() step 4 (DM 4.7), accepted: consume_invite() first takes the live invite
-- recorded for the account's verified email, if there is one, and compares the code with that invite only. So a
-- person whose email the clinic recorded on invite X, who signs up with a different, unbound live code Y, passes
-- here, but the redemption after verification compares Y with X and answers `invalid` (and counts a failure on
-- X). The account then exists unlinked and the parent sees the "not linked yet" screen with the clinic's phone
-- and Messenger (ADR 0027 Decision 4). Matching consume_invite() exactly here would need the email-first lookup,
-- which is the leak above.
-- STABLE: it reads only. No audit row is written (the API logs the outcome without the code or the email).

CREATE FUNCTION lfh.check_invite(p_code_hmac bytea, p_email text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, lfh, pg_temp AS $$
  SELECT coalesce(
    session_user = 'lfh_auth'
    AND octet_length(p_code_hmac) = 32
    AND p_email = lower(p_email)
    AND EXISTS (SELECT 1
                FROM lfh.link_invite i JOIN lfh.guardian g ON g.id = i.guardian_id
                WHERE i.code_hash = p_code_hmac
                  AND i.consumed_at IS NULL AND i.voided_at IS NULL AND i.expires_at > now() AND i.failed_attempts < 5
                  AND g.user_id IS NULL
                  AND (g.contact_email IS NULL OR g.contact_email = p_email)),
    false)
$$;
REVOKE ALL ON FUNCTION lfh.check_invite(bytea, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lfh.check_invite(bytea, text) TO lfh_auth;

-- migrate:down
-- Drops only the function (and with it its grant). No table, column or row is touched (SKILL.md §12.13).
-- After this undo, sign-up can no longer check codes: roll the API back to the version before ADR 0027 first.
DROP FUNCTION lfh.check_invite(bytea, text);
