# SANAD Nhost backend

- `nhost/nhost.toml` configures Nhost services.
- `nhost/config.yaml` configures the Hasura CLI project used to apply database migrations.
- `nhost/migrations/default/` contains the PostgreSQL schema migration.
- `functions/` contains Nhost serverless functions; the repository root lockfile is generated and committed by the deployment workflow so Nhost can install the shared runtime dependencies reproducibly.
