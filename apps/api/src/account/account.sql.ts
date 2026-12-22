// SQL for a parent's own Account page, on the lfh_app login as the signed-in parent (SKILL.md §4.7, §4.11). Fixed text
// with $n placeholders only (§2.2, §15.2). Migration 0040 decides: the functions find the parent by the actor, never by
// an ID from the request (§3.19), keep one name, need the password re-check before a phone change, and queue the
// notice. The phone is read only through lfh.guardian_contact(), which logs the look (§10.5).

/** The parent's own contact record: its ID, name, and whether they are their own contact. No row before a link. */
export const MY_DETAILS = `SELECT d.guardian_id, d.full_name, d.own_contact FROM lfh.my_details() d WHERE d.guardian_id IS NOT NULL`;

/** The account's own name and email (row-level security: own row). */
export const MY_ACCOUNT = `SELECT u.display_name, u.email FROM lfh.app_user u WHERE u.id = lfh.actor_id()`;

/** $1 = the parent's own guardian ID. Logged by the function. */
export const MY_PHONE = `SELECT x.mobile_phone FROM lfh.guardian_contact(ARRAY[$1::uuid]) x`;

/** `done`, `same`, `own_contact` or `not_found`. */
export const CHANGE_NAME = `SELECT lfh.change_own_name($1) AS answer`;

/** `done`, `same`, `recheck_needed` or `not_found`. */
export const CHANGE_PHONE = `SELECT lfh.change_own_phone($1) AS answer`;
