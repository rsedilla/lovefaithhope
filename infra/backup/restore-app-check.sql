-- infra/backup/restore-app-check.sql
-- Run by the restore test as lfh_app, with no app.user_id set: every table that login may read must show 0 rows
-- (SKILL.md §4.6). Throwaway database only. Prints two counts.
SELECT count(*) AS n_tables,
       coalesce(sum((xpath('/row/c/text()',
         query_to_xml(format('SELECT count(*) AS c FROM %I.%I', n.nspname, c.relname), false, true, '')))[1]::text::bigint), 0)
         AS n_rows
FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname IN ('lfh', 'audit') AND c.relkind = 'r'
  AND has_schema_privilege(n.oid, 'USAGE') AND has_any_column_privilege(c.oid, 'SELECT') \gset
\echo lfh-restore: app_tables=:n_tables
\echo lfh-restore: app_rows=:n_rows
