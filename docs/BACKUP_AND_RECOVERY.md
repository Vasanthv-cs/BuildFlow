# BuildFlow Backup & Disaster Recovery Procedure

## 1. Current Infrastructure & Backup Capabilities

| Component | Provider | Plan / Tier | Backup & Recovery Status |
|---|---|---|---|
| **PostgreSQL Database** | Supabase (`jwxzsgkcdftmkhmnbmol`, `ap-south-1`) | Standard / Free Tier | **Manual `pg_dump` required.** Automated daily backups and Point-in-Time Recovery (PITR) are only included on Supabase Pro/Team plans and are **not** assumed active here. |
| **Document Storage** | Supabase Storage (`buildflow-docs`, Private) | Standard / Free Tier | Private bucket with access strictly mediated by Express RBAC (`/api/v1/documents/download`). |
| **Application Hosting** | Render Web Service (`buildflow-1-wn8u`) | Free Tier | Stateless Node.js container built from GitHub (`buildflow-backend-integration`). Instant rollback to any previous commit via Render Dashboard. |

---

## 2. Database Backup Procedure (`pg_dump`)

Run a logical backup using `DIRECT_URL` (port `5432`, never the transaction pooler):

```bash
# Export full schema + data in custom compressed format
pg_dump "$DIRECT_URL" --format=custom --no-owner --no-privileges -f "buildflow_backup_$(date +%Y%m%d_%H%M%S).dump"
```

Verify the backup file is non-empty before storing it in an encrypted location (e.g., encrypted drive or private backup vault).

---

## 3. Database Restore Procedure (Accidental Deletion / Corruption)

**Warning:** Never run a destructive restore against production without first backing up the current state.

1. Restore into a staging/temporary PostgreSQL database first to verify data integrity:
   ```bash
   pg_restore --dbname="$STAGING_DIRECT_URL" --clean --if-exists --no-owner buildflow_backup_YYYYMMDD.dump
   ```
2. Verify critical tables (`users`, `projects`, `clients`, `workers`, `attendance`, `wages`, `expenses`, `purchase_orders`, `documents`, `audit_logs`).
3. Re-verify Row Level Security (`ENABLE ROW LEVEL SECURITY`) is active on all `public` tables via:
   ```bash
   npx prisma migrate status
   ```

---

## 4. Supabase Storage Document Recovery

- Documents are stored inside the private `buildflow-docs` bucket using keys like `<category>/<timestamp>-<filename>` and indexed in the PostgreSQL `documents` table (`storageKey`).
- To back up uploaded files periodically, use the Supabase Storage API or `rclone` / Supabase CLI with the `SUPABASE_SERVICE_KEY` (server-side only, never in frontend code).
- When deleting a record from `documents`, `DELETE /api/v1/documents/:id` removes both the storage object and database metadata.

---

## 5. Prisma Migration Recovery

- All schema changes are versioned in `prisma/migrations/`.
- Production deploys run `npx prisma migrate deploy` automatically via `preDeployCommand` in `render.yaml`.
- If a migration fails mid-deploy:
  1. Inspect status: `npx prisma migrate status`
  2. Resolve failed migration state only after inspecting the SQL: `npx prisma migrate resolve --rolled-back <migration_name>`
  3. Fix the migration SQL and re-run `npx prisma migrate deploy`.
- **Never** run `prisma migrate reset` or `prisma db push --force-reset` against production.

---

## 6. Required Production Environment Variables (Render)

| Variable | Purpose | Sensitivity |
|---|---|---|
| `NODE_ENV` | `production` | Public |
| `PORT` | `10000` (injected by Render) | Public |
| `DATABASE_URL` | Supabase pooled PostgreSQL URI (`?sslmode=require`) | **SECRET** |
| `DIRECT_URL` | Supabase direct PostgreSQL URI (port 5432, `?sslmode=require`) | **SECRET** |
| `JWT_SECRET` | 64-byte hex signing key for HS256 JWTs | **SECRET** |
| `COOKIE_SECRET` | 64-byte hex cookie secret | **SECRET** |
| `CORS_ORIGIN` | `https://buildflow-1-wn8u.onrender.com` | Public |
| `SUPABASE_URL` | `https://jwxzsgkcdftmkhmnbmol.supabase.co` | Public |
| `SUPABASE_SERVICE_KEY` | Supabase `service_role` secret for private Storage | **SECRET** |
| `SUPABASE_BUCKET` | `buildflow-docs` | Public |

---

## 7. Failed Deployment Rollback

1. Open **Render Dashboard** → `buildflow` → **Events**.
2. Locate the last known healthy deployment.
3. Click **Rollback to this deploy** (or revert the Git commit and push).
4. Verify `/api/v1/health` returns `200 OK`.
