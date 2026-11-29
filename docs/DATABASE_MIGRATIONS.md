# BuildFlow Database Migration & Operations Guide

This guide documents the PostgreSQL database lifecycle, schema management, migration workflow, and deployment procedures for the BuildFlow Construction Business Management System using Prisma ORM.

---

## 1. Prerequisites & Environment Configuration

BuildFlow uses PostgreSQL as its primary relational store. To run database operations locally, a PostgreSQL instance (v14+) is required.

### Local Development Setup
1. Copy `.env.example` to `.env`:
   ```bash
   cp .env.example .env
   ```
2. Configure `DATABASE_URL` with a local or dedicated disposable development connection string:
   ```env
   # Local PostgreSQL example:
   DATABASE_URL="postgresql://postgres:postgres@localhost:5432/buildflow_dev?schema=public"

   # Or remote development/staging database (e.g., Supabase / Neon / Render):
   DATABASE_URL="postgresql://postgres:[PASSWORD]@[HOST]:5432/[DB_NAME]?schema=public"
   ```

> [!CAUTION]
> **NEVER connect to or test with production database credentials.**
> All local development, migration generation, and test seeding must strictly use disposable local or development databases.

---

## 2. Migration Workflow

Prisma tracks schema migrations declaratively in `prisma/schema.prisma` and persists sequential SQL migration scripts in `prisma/migrations/`.

### Initial Migration
The initial schema migration is generated under:
`prisma/migrations/20261126132500_init/migration.sql`

It creates:
* 8 PostgreSQL Enums: `UserRole`, `ProjectStatus`, `AttendanceStatus`, `PaymentMethod`, `MaterialTxnType`, `WageStatus`, `AdvanceStatus`, `PaymentStatus`.
* 17 Core Relational Tables: `users`, `sessions`, `clients`, `projects`, `project_assignments`, `workers`, `attendance`, `wages`, `advances`, `expenses`, `materials`, `material_transactions`, `suppliers`, `supplier_payments`, `client_payments`, `progress_reports`, `documents`.
* All foreign key constraints with explicit referential actions (`CASCADE`, `RESTRICT`, `SET NULL`).
* Primary keys, unique indexes, and performance indexes on high-cardinality query columns (`date`, `projectId`, `workerId`, `clientId`, `materialId`).

---

## 3. Essential Database Commands

| Task | Command | Description |
| :--- | :--- | :--- |
| **Generate Prisma Client** | `npm run db:generate` | Generates TypeScript types into `@prisma/client` |
| **Apply Migrations Locally** | `npm run db:migrate` | Runs `prisma migrate dev`: applies pending migrations and regenerates client |
| **Check Migration Status** | `npm run db:status` | Runs `prisma migrate status`: reports applied, pending, and unapplied migrations |
| **Deploy Migrations (Production/CI)** | `npm run db:deploy` | Runs `prisma migrate deploy`: non-interactively applies pending migrations |
| **Idempotent Seed** | `npm run db:seed` | Populates database with initial owner and demo accounts |
| **Prisma Studio GUI** | `npm run db:studio` | Opens interactive browser database viewer at `http://localhost:5555` |

---

## 4. How to Create a New Migration

When modifying `prisma/schema.prisma`:
1. Ensure your development database is running and reachable via `DATABASE_URL`.
2. Make your schema changes in `prisma/schema.prisma`.
3. Generate and apply the migration with a descriptive name:
   ```bash
   npx prisma migrate dev --name add_feature_name
   ```
4. Prisma will:
   * Generate the SQL migration file in `prisma/migrations/<timestamp>_add_feature_name/migration.sql`.
   * Apply the migration to your development database.
   * Regenerate the Prisma Client TypeScript definitions.
5. Review the generated `migration.sql` file before committing to Git.

---

## 5. How Migrations Are Applied During Deployment (Render / Cloud)

BuildFlow uses a two-stage release process configured in `render.yaml`:

```yaml
services:
  - type: web
    name: buildflow
    env: node
    plan: free
    buildCommand: npm install --legacy-peer-deps && npm run db:generate && npm run server:build && npm run build
    preDeployCommand: npx prisma migrate deploy
    startCommand: npm run server:start
```

### Why `preDeployCommand` Is Used
1. **Zero-Downtime Protection**: Render runs `preDeployCommand` in an isolated ephemeral container *before* spinning up the new service instances. If migrations fail, the deployment is aborted immediately and existing web traffic remains on the stable current version.
2. **Horizontal Scaling Safety**: Placing migration commands in `startCommand` causes race conditions and database locking when running multiple replicas. `preDeployCommand` runs exactly once per release.
3. **No Container Startup Penalty**: The web server starts instantly without waiting for migration checks on every restart.
4. **No Automatic Seeding in Production**: Seeding is intentionally separated from deployment to prevent accidental overrides of live customer data.

---

## 6. Handling Existing Databases (Baselining)

If connecting to an existing PostgreSQL database that already contains BuildFlow tables:

> [!WARNING]
> **NEVER run `prisma migrate reset` on an existing database.** It will drop all schemas and permanently delete all data.

To baseline an existing database without modifying existing tables:
1. Mark the initial migration as already applied:
   ```bash
   npx prisma migrate resolve --applied 20261126132500_init
   ```
2. Verify migration status:
   ```bash
   npm run db:status
   ```
3. Future migrations can then be created and applied normally via `npm run db:migrate`.

---

## 7. Safety Rules & Data Integrity Checklist

- [x] **Safe Monetary Storage**: All financial balances (`budget`, `grossWage`, `deductions`, `netWage`, `amount`, `unitCost`) use `Decimal` with explicit precision (`Decimal(12,2)` / `Decimal(14,2)`), never floating-point types.
- [x] **Safe Idempotent Seeding**: `prisma/seed.ts` uses `upsert` queries exclusively, allowing repeated safe execution without duplicating records.
- [x] **Referential Integrity**: Foreign keys prevent dangling records (e.g., deleting a client with active projects is blocked by `RESTRICT`).
