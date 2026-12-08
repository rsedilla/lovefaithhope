-- infra/bootstrap.sql
-- Runs ONCE per environment as the `postgres` superuser (SKILL.md §4.8, §12.10; DM 3.0; ADR 0003).
-- Reviewed like a migration. Not a dbmate file. After this script no running service uses the superuser.
--
-- Passwords are NEVER in this file or in Git (SKILL.md §1.11). They come from psql variables that the
-- operator fills from the server env file at run time, for example:
--
--   psql -v ON_ERROR_STOP=1 -h <host> -U postgres -d postgres \
--        -v dbname=lfh \
--        -v owner_pw="$LFH_OWNER_PW" -v app_pw="$LFH_APP_PW" -v worker_pw="$LFH_WORKER_PW" \
--        -v auth_pw="$LFH_AUTH_PW" -v backup_pw="$LFH_BACKUP_PW" \
--        -f infra/bootstrap.sql
--
-- `dbname` defaults to `lfh`. The local test runner (db/tests/run.sh) passes a fresh name per run and
-- throwaway passwords generated at run time.
--
-- Roles are cluster-wide, so the role steps are written to be safe on a cluster where the roles already
-- exist (a second database on the same server, or a test cluster): a missing role is created, and every
-- role then gets its attributes and password set explicitly with ALTER ROLE, so an existing role can't
-- keep a wrong attribute (for example BYPASSRLS on an app login).
--
-- Recovery plan (DM §10 item 0): nothing depends on this database yet; drop it and run this script again.

\set ON_ERROR_STOP 1
-- No statement of this session reaches the server log (guardian finding 6; SKILL.md §1.11, §10.8): a re-run
-- after log_statement = 'ddl' is set below would otherwise log the ALTER ROLE ... PASSWORD lines in plain text,
-- and a failing statement is logged with its text unless log_min_error_statement is raised. Session-only
-- settings (superuser); they end with this connection, before \connect below opens a new one.
SET log_statement = 'none';
SET log_min_error_statement = 'panic';
SET log_min_duration_statement = -1;
SET log_duration = off;
SET password_encryption = 'scram-sha-256';

\if :{?dbname}
\else
  \set dbname lfh
\endif

\if :{?owner_pw}
\else
  \echo 'bootstrap: missing -v owner_pw=...'
  \quit 3
\endif
\if :{?app_pw}
\else
  \echo 'bootstrap: missing -v app_pw=...'
  \quit 3
\endif
\if :{?worker_pw}
\else
  \echo 'bootstrap: missing -v worker_pw=...'
  \quit 3
\endif
\if :{?auth_pw}
\else
  \echo 'bootstrap: missing -v auth_pw=...'
  \quit 3
\endif
\if :{?backup_pw}
\else
  \echo 'bootstrap: missing -v backup_pw=...'
  \quit 3
\endif

-- 1. The five logins (DM 4.1). lfh_readonly is deferred (N4, ADR 0003 amended).
SELECT format('CREATE ROLE %I', r)
FROM unnest(ARRAY['lfh_owner', 'lfh_app', 'lfh_worker', 'lfh_auth', 'lfh_backup']) AS r
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r)
\gexec

ALTER ROLE lfh_owner  LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS PASSWORD :'owner_pw';
ALTER ROLE lfh_app    LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS PASSWORD :'app_pw';
ALTER ROLE lfh_worker LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS PASSWORD :'worker_pw';
ALTER ROLE lfh_auth   LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS PASSWORD :'auth_pw';
-- Only lfh_backup bypasses RLS: a backup must be complete (SKILL.md §4.8, DM 4.10).
ALTER ROLE lfh_backup LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION BYPASSRLS   PASSWORD :'backup_pw';

-- No login is a member of another role (a stray membership would widen its rights).
SELECT format('REVOKE %I FROM %I', g.rolname, m.rolname)
FROM pg_auth_members am
JOIN pg_roles g ON g.oid = am.roleid
JOIN pg_roles m ON m.oid = am.member
WHERE m.rolname IN ('lfh_owner', 'lfh_app', 'lfh_worker', 'lfh_auth', 'lfh_backup')
\gexec

-- 2. The database, owned by lfh_owner (so dbmate, running as lfh_owner, can create schemas).
CREATE DATABASE :"dbname" OWNER lfh_owner;

\connect :dbname

-- 3. Database-level rights (S1: no temp schemas for app logins).
REVOKE CONNECT, TEMPORARY ON DATABASE :"dbname" FROM PUBLIC;
GRANT CONNECT ON DATABASE :"dbname" TO lfh_owner, lfh_app, lfh_worker, lfh_auth, lfh_backup;

-- 4. Nothing lives in `public` (DM §0). Default since PG 15; stated anyway.
REVOKE CREATE ON SCHEMA public FROM PUBLIC;

-- 4b. lfh_backup reads every table lfh_owner makes, from the first one on. Migration 0001 sets the same
-- defaults, but dbmate creates public.schema_migrations before 0001 runs, so without these lines a dump as
-- lfh_backup fails on that table (SKILL.md §2.15, §2.18, §4.8). Repeated in 0001 on purpose; harmless.
ALTER DEFAULT PRIVILEGES FOR ROLE lfh_owner GRANT SELECT ON TABLES    TO lfh_backup;
ALTER DEFAULT PRIVILEGES FOR ROLE lfh_owner GRANT SELECT ON SEQUENCES TO lfh_backup;

-- 5. GiST equality for uuid and enums in the exclusion constraints (SKILL.md §6.1, DM 3.1).
CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA public;

-- 6. Every DDL statement goes to the server log (N7 / A5; DM 3.8 residual risk).
ALTER SYSTEM SET log_statement = 'ddl';
SELECT pg_reload_conf();
