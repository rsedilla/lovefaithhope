# Database image (SKILL.md §2.15, §12.1, §12.10): the one-shot `migrate` and `db-bootstrap` services in
# infra/compose.yaml. Holds dbmate, psql 18, db/migrations, db/seeds and infra/bootstrap.sql, so the
# migrations a server applies are always those of the commit its web and api images come from.
# Built only by CI, tagged with the full commit SHA and pushed to ghcr.io/<owner>/lfh-migrate; servers
# only pull it (§2.14). CI runs, from the repo root:
#   docker build -f infra/migrate.Dockerfile -t ghcr.io/<owner>/lfh-migrate:<full-sha> .
#
# Same PostgreSQL tag as the postgres service and CI (§2.2), so psql is version 18.
FROM postgres:18.7

# dbmate: same version and sha256 as the CI `db` job (.github/workflows/ci.yml, DBMATE_VERSION and
# DBMATE_SHA256). Change both places together. The build fails if the download differs.
ADD --checksum=sha256:4c6059e4e52558605d39e8c8075f3b15f96cac293043c0c71bb464d8950f235c \
    --chmod=755 \
    https://github.com/amacneil/dbmate/releases/download/v2.38.2/dbmate-linux-amd64 /usr/local/bin/dbmate

# Context modes (dirs 755, files 644 in a git checkout), owned by root: the postgres user can read, not change.
COPY --chown=root:root db/migrations/ /db/migrations/
COPY --chown=root:root db/seeds/ /db/seeds/
COPY --chown=root:root --chmod=644 infra/bootstrap.sql /db/bootstrap.sql
# Started only by the operator from the console, `lfh-db staff-therapist` (infra/README.md section 9); the default command never reads it.
COPY --chown=root:root --chmod=644 infra/staff-therapist.sql /db/staff-therapist.sql
# The first staff account and its undo (ADR 0034): also started only by the operator from the console,
# `lfh-db first-staff-account` and `lfh-db first-staff-account-undo` (infra/README.md section 10).
COPY --chown=root:root --chmod=644 infra/first-staff-account.sql /db/first-staff-account.sql
COPY --chown=root:root --chmod=644 infra/first-staff-account-undo.sql /db/first-staff-account-undo.sql
COPY --chown=root:root --chmod=755 infra/db/lfh-db.sh /usr/local/bin/lfh-db

# Never the server: this image only runs short client commands (no healthcheck, no data volume).
USER postgres
ENTRYPOINT ["/usr/local/bin/lfh-db"]
CMD ["migrate"]
