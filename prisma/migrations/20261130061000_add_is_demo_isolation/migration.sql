-- Add explicit isDemo isolation flag (defaults to false for all real business records)
ALTER TABLE "users" ADD COLUMN "isDemo" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "clients" ADD COLUMN "isDemo" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "projects" ADD COLUMN "isDemo" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "workers" ADD COLUMN "isDemo" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "attendance" ADD COLUMN "isDemo" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "wages" ADD COLUMN "isDemo" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "advances" ADD COLUMN "isDemo" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "expenses" ADD COLUMN "isDemo" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "materials" ADD COLUMN "isDemo" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "material_transactions" ADD COLUMN "isDemo" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "suppliers" ADD COLUMN "isDemo" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "supplier_payments" ADD COLUMN "isDemo" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "client_payments" ADD COLUMN "isDemo" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "progress_reports" ADD COLUMN "isDemo" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "documents" ADD COLUMN "isDemo" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "purchase_orders" ADD COLUMN "isDemo" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "supplier_rates" ADD COLUMN "isDemo" BOOLEAN NOT NULL DEFAULT false;

-- Mark ONLY confirmed seeded demo accounts and sample records as isDemo = true.
-- Real owner account (vasanthvvt@gmail.com) and all real records remain isDemo = false.
UPDATE "users"
SET "isDemo" = true
WHERE "email" IN (
  'owner@buildflow.app',
  'admin@buildflow.app',
  'supervisor@buildflow.app',
  'worker@buildflow.app',
  'client@buildflow.app'
);

UPDATE "clients"
SET "isDemo" = true
WHERE "userId" IN (SELECT "id" FROM "users" WHERE "isDemo" = true);

UPDATE "workers"
SET "isDemo" = true
WHERE "userId" IN (SELECT "id" FROM "users" WHERE "isDemo" = true);

UPDATE "projects"
SET "isDemo" = true
WHERE "id" = 'proj-demo-001'
   OR "clientId" IN (SELECT "id" FROM "clients" WHERE "isDemo" = true);

UPDATE "suppliers"
SET "isDemo" = true
WHERE "id" = 'sup-demo-001';

UPDATE "materials"
SET "isDemo" = true
WHERE "id" = 'mat-demo-001';
