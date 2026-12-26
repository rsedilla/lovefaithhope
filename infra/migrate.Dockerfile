# Database image (SKILL.md §2.15, §2.18, §12.1, §12.10): the one-shot `migrate`, `db-bootstrap`, `backup` and
# `restore` services in infra/compose.yaml. Holds dbmate, the PostgreSQL 18 tools, restic, db/migrations, db/seeds
# and infra/bootstrap.sql, so the migrations a server applies are always those of the commit its web and api
# images come from.
# Built only by CI, tagged with the full commit SHA and pushed to ghcr.io/<owner>/lfh-migrate; servers
# only pull it (§2.14). CI runs, from the repo root:
#   docker build -f infra/migrate.Dockerfile -t ghcr.io/<owner>/lfh-migrate:<full-sha> .
#
# Same PostgreSQL tag as the postgres service and CI (§2.2), so psql is version 18.
#
# restic, unpacked in its own stage because the postgres image has no bunzip2. Pinned by version and by the
# sha256 GitHub's release API gives for the asset; the build fails if the download differs. Upgrading: change
# the version here (three places) and in infra/backup/test/run.sh, and the sha256.
FROM postgres:18.7 AS restic
ADD --checksum=sha256:0ccd9fa7885074a24603b051e01bf9bd8b5e45d6a1791e9d9887e9e9372107f7 \
    https://github.com/restic/restic/releases/download/v0.20.0/restic_0.20.0_linux_amd64.bz2 /tmp/restic.bz2
RUN apt-get update \
 && apt-get install -y --no-install-recommends bzip2 \
 && bunzip2 -c /tmp/restic.bz2 > /restic \
 && chmod 755 /restic \
 && /restic version | grep -q '^restic 0\.20\.0 '

FROM postgres:18.7

# For the backup job (SKILL.md §2.18, §2.19; ADR 0058): curl calls the uptime monitor's heartbeat address, and
# ca-certificates lets restic and curl check https. The postgres image has neither. From Debian's own packages.
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl \
 && rm -rf /var/lib/apt/lists/*
COPY --from=restic --chown=root:root --chmod=755 /restic /usr/local/bin/restic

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
# Backups, the restore test and a restore (ADR 0058, infra/README.md section 8): the entrypoint of the `backup` and
# `restore` services. The restore test uses the PostgreSQL 18 server that this base image holds.
COPY --chown=root:root --chmod=644 infra/backup/restore-cleanup.sql infra/backup/restore-checks.sql infra/backup/restore-app-check.sql /db/
COPY --chown=root:root --chmod=755 infra/backup/lfh-backup.sh /usr/local/bin/lfh-backup
# The mount point of their state volume. A new named volume takes over this folder's owner and mode, so the
# postgres user can write to it.
RUN install -d -o postgres -g postgres -m 700 /state

# Never the site's database server: this image runs short jobs (no healthcheck, no data volume). The restore test
# starts a throwaway server inside its own container, with no network port.
USER postgres
ENTRYPOINT ["/usr/local/bin/lfh-db"]
CMD ["migrate"]
