# Deploy DealerOps

Install Azure CLI, Terraform, .NET 10, Node.js/npm, MySQL client, and Python 3. Sign in and
select the target subscription, then run from the repository root. Pick the command by the state
of Azure:

```bash
az login
az account set --subscription "<subscription id>"

# New environment (first deploy, or after terraform destroy): the Azure database starts empty.
# Creates the resources, publishes all apps, and loads every local dealership, account,
# vehicle and photo into Azure.
./deploy/deploy.sh --apply --seed

# Existing environment that already holds demo data: update resources and apps only.
# Keeps the data already in Azure.
./deploy/deploy.sh --apply
```

Without `--seed` a new environment has no dealerships or sign-ins. If that happened, load the
data without redeploying the apps:

```bash
deploy/seed/export-local-data.sh
deploy/seed/import-to-azure.sh
```

The command prints the frontend URL when deployment succeeds.

Before publishing, the app deployment script fetches the current branch's upstream and requires
the checkout to match it exactly. It also refuses tracked local edits and untracked files under
`backend/dotnet` or `frontend/react`, so all apps are built from the same pushed commit. Push
intended changes first, then rerun the deployment command.

Accounts and data that people create on the cloud demo live only in Azure, so a deploy to an
environment that already holds data leaves out `--seed`; with it, Azure rows are replaced by the
local database (after a backup). Use `--seed` for a new or empty database, or to reset the demo on
purpose.

Deploying the 2026-11-03 dealership role hierarchy to a database that holds demo data: follow
`deploy/ROLE-MIGRATION-2026-11-03.md` first, because that startup patch runs once and its revert is lossy.

## Before `terraform destroy`

Run this first, and do not destroy if it fails:

```bash
deploy/seed/save-cloud-to-seed.sh
```

It saves the Azure rows added, changed or removed since its last run to
`deploy/seed/backups/azure-incr-<time>.sql.gz`, then writes the rows created on the cloud to
`dealer-platform/seed/sql/09_cloud_additions.sql`. Commit that file. Rows are matched by natural key, so
none are duplicated. The next `./deploy/deploy.sh --apply --seed` publishes them. It stops if an account saved earlier is missing from
Azure, so an empty database cannot erase the saved rows; rerun it with `--allow-removal` if those
accounts were removed on purpose. Changes to rows that existed before the database was built are
not carried.

Because it regenerates `09_cloud_additions.sql` from whatever Azure currently holds, do not run it
against an Azure database that has not had the 2026-11-03 role migration applied yet: it would
restore the old `MANAGER`/`STAFF` role values into the committed seed. See
`deploy/ROLE-MIGRATION-2026-11-03.md` §3.

The backup files stay out of git because of their size. For an exact copy of an earlier state, join
them in order, leaving out the newest ones to go further back:

```bash
cat deploy/seed/backups/azure-incr-*.sql.gz > deploy/seed/restore.sql.gz
SEED_FILE=deploy/seed/restore.sql.gz deploy/seed/import-to-azure.sh
```

## What `--seed` publishes

`--seed` copies the local development database (`dealer_core`, the one `start-local.sh` uses) to
Azure: every dealership, logo, vehicle, photo, ad, customer, lead, work order and sign-in. Landing
page images ship inside the React build. Before the apps are uploaded it exports the local rows to
`deploy/seed/dealer_core_seed.sql.gz`; after they are up it:

1. stops if the export has a column the deployed dealer-core has not created, so deploy schema
   changes (commit and push them) before data that uses them;
2. stops if an Azure account is missing from the import, so it cannot lock anyone out; set
   `ALLOW_ACCOUNT_REMOVAL=1` to remove those accounts on purpose;
3. saves the current Azure rows to `deploy/seed/azure-backup-<time>.sql.gz`;
4. replaces every Azure row in one transaction, so a failure leaves Azure unchanged;
5. restarts dealer-core.

The export first adds `dealer-platform/seed/sql/09_cloud_additions.sql` to the local database when
that file exists, so `--seed` also publishes rows saved from the cloud demo.

Sign in on the cloud with the local accounts. Both `.sql.gz` files stay out of git. To undo a sync:

```bash
SEED_FILE=deploy/seed/azure-backup-<time>.sql.gz deploy/seed/import-to-azure.sh
```

A dump taken before the 2026-11-03 role migration holds the old `MANAGER`/`STAFF` membership values.
The import detects them, clears the one-shot migration marker and restarts dealer-core so the
migration converts them again; `load-demo-sql.sh` does the same but prints the restart command
instead of restarting. `deploy/ROLE-MIGRATION-2026-11-03.md` §7 lists which dumps in
`deploy/seed/` are pre-migration and why the owner list is re-derived rather than restored.

The two steps also run on their own: `deploy/seed/export-local-data.sh`, then
`deploy/seed/import-to-azure.sh`. `deploy/seed/load-demo-sql.sh` loads only the committed
`dealer-platform/seed` into Azure and keeps existing rows.

Frontend: [https://dealer-ops-dev.azurewebsites.net/](https://dealer-ops-dev.azurewebsites.net/)
