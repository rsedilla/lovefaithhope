-- infra/backup/restore-checks.sql
-- The checks of a restored database (SKILL.md §2.19, §4.6, §4.8; ADR 0058 Decisions 5-7). Run by
-- infra/backup/lfh-backup.sh as lfh_owner after restore-cleanup.sql, in the same transaction, before COMMIT: a
-- failed check stops here (\quit), the transaction ends without COMMIT and nothing is kept. The same checks run in the
-- monthly restore test and in a real restore. Prints names and counts, never a row.
-- psql variable image_versions: the migration versions in this image, sorted, comma-separated.

SELECT count(*) = 12 AS core_ok
FROM unnest(ARRAY['lfh.app_user', 'lfh.guardian', 'lfh.client', 'lfh.guardian_client_link', 'lfh.appointment',
                  'lfh.appointment_participant', 'lfh.payment', 'lfh.payment_proof', 'lfh.notification',
                  'audit.change_log', 'audit.access_log', 'audit.auth_event']) AS t(name)
WHERE to_regclass(t.name) IS NOT NULL \gset
\if :core_ok
\else
  \echo lfh-restore: failed=a core table is missing
  \quit
\endif

-- The backup's migrations are the image's, or an older release's: the first ones of the same list, none missing in
-- between. Anything else means the image is older than the backup, or belongs to another history.
SELECT count(*) AS n_have,
       coalesce(array_agg(version::text ORDER BY version COLLATE "C"), '{}')
         = (string_to_array(:'image_versions', ','))[1:count(*)::int] AND count(*) > 0 AS migrations_ok,
       cardinality(string_to_array(:'image_versions', ',')) AS n_image
FROM public.schema_migrations \gset
\if :migrations_ok
\else
  \echo lfh-restore: failed=the migrations in the backup do not match this image (use the image of the release the backup came from, or a newer one)
  \quit
\endif

SELECT count(*) = 0 AS rls_ok
FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname IN ('lfh', 'audit') AND c.relkind IN ('r', 'p') AND NOT c.relrowsecurity \gset
\if :rls_ok
\else
  \echo lfh-restore: failed=a table has no row-level security
  \quit
\endif

-- Every schema, table, view, sequence, function and type of ours belongs to lfh_owner.
SELECT count(*) = 0 AS owner_ok
FROM (
  SELECT nspowner AS o FROM pg_catalog.pg_namespace WHERE nspname IN ('lfh', 'audit')
  UNION ALL
  SELECT c.relowner FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname IN ('lfh', 'audit') OR c.oid = 'public.schema_migrations'::regclass
  UNION ALL
  SELECT p.proowner FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname IN ('lfh', 'audit')
  UNION ALL
  SELECT t.typowner FROM pg_catalog.pg_type t JOIN pg_catalog.pg_namespace n ON n.oid = t.typnamespace
  WHERE n.nspname IN ('lfh', 'audit')
) AS owned
WHERE pg_catalog.pg_get_userbyid(owned.o) <> 'lfh_owner' \gset
\if :owner_ok
\else
  \echo lfh-restore: failed=another login owns something in the database
  \quit
\endif

-- The clean-up did its job (counted again, not taken from its own numbers).
SELECT (SELECT count(*) FROM lfh.user_session) = 0
   AND (SELECT count(*) FROM lfh.push_subscription) = 0
   AND (SELECT count(*) FROM lfh.auth_code WHERE consumed_at IS NULL) = 0
   AND (SELECT count(*) FROM lfh.link_invite WHERE consumed_at IS NULL AND voided_at IS NULL) = 0
   AND (SELECT count(*) FROM lfh.notification
        WHERE status = 'sending' OR (status = 'pending' AND (kind <> 'reminder' OR not_before <= now()))) = 0
   AS cleanup_ok \gset
\if :cleanup_ok
\else
  \echo lfh-restore: failed=a session, a code, an open invite or an unsent email is left after the clean-up
  \quit
\endif

SELECT count(*) AS n_tables,
       true AS checks_done,   -- lfh-backup.sh commits only when this last check set it
       coalesce(sum((xpath('/row/c/text()',
         query_to_xml(format('SELECT count(*) AS c FROM %I.%I', n.nspname, c.relname), false, true, '')))[1]::text::bigint), 0)
         AS n_rows
FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname IN ('lfh', 'audit') AND c.relkind = 'r' \gset
\echo lfh-restore: tables=:n_tables
\echo lfh-restore: rows=:n_rows
\echo lfh-restore: migrations=:n_have of :n_image
