-- CreateTable
CREATE TABLE "public"."role_wage_configs" (
    "id" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "defaultDailySalary" DECIMAL(10,2) NOT NULL,
    "description" TEXT,
    "updatedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "role_wage_configs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."shift_rules" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "startTime" TEXT NOT NULL,
    "endTime" TEXT NOT NULL,
    "breakDurationMinutes" INTEGER NOT NULL DEFAULT 60,
    "attendanceUnits" DECIMAL(4,2) NOT NULL DEFAULT 1.0,
    "wageMultiplier" DECIMAL(4,2) NOT NULL DEFAULT 1.0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "isDefaultNormal" BOOLEAN NOT NULL DEFAULT false,
    "description" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "shift_rules_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "role_wage_configs_role_key" ON "public"."role_wage_configs"("role");

-- CreateIndex
CREATE UNIQUE INDEX "shift_rules_code_key" ON "public"."shift_rules"("code");

-- Enable Row Level Security (RLS)
ALTER TABLE "public"."role_wage_configs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."shift_rules" ENABLE ROW LEVEL SECURITY;

-- Seed default role wage configs
INSERT INTO "public"."role_wage_configs" ("id", "role", "defaultDailySalary", "description", "updatedBy", "createdAt", "updatedAt")
VALUES
  ('rwc-1', 'Mason / Masteri', 950.00, 'Skilled masonry, brickwork, plastering, and stone laying work.', 'System', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('rwc-2', 'Carpenter / Shuttering', 900.00, 'Formwork, slab shuttering, centering, and woodwork operations.', 'System', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('rwc-3', 'Barbender', 900.00, 'Rebar cutting, bending, column tying, and slab reinforcement.', 'System', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('rwc-4', 'Painter', 800.00, 'Putty application, primer, interior/exterior wall painting.', 'System', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('rwc-5', 'Electrician', 950.00, 'Concealed piping, wiring, distribution board, and fixtures.', 'System', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('rwc-6', 'Plumber', 950.00, 'Sanitary lines, CPVC/PVC piping, drainage, and plumbing fittings.', 'System', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('rwc-7', 'General Labour', 750.00, 'Excavation, material handling, concrete pouring, and site assistance.', 'System', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('rwc-8', 'Site Helper', 600.00, 'General lifting, cleaning, water curing, and helper duties.', 'System', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('rwc-9', 'Tile Layer', 900.00, 'Flooring, wall dado tiles, granite, and marble fixing.', 'System', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('rwc-10', 'Site Supervisor', 1200.00, 'Site supervision, quality checks, daily progress, and coordination.', 'System', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("role") DO NOTHING;

-- Seed default shift rules
INSERT INTO "public"."shift_rules" ("id", "name", "code", "startTime", "endTime", "breakDurationMinutes", "attendanceUnits", "wageMultiplier", "active", "isDefaultNormal", "description", "createdAt", "updatedAt")
VALUES
  ('shift-1', 'Normal Working Day', 'NORMAL', '09:00', '18:00', 60, 1.00, 1.00, true, true, 'Standard 8-hour shift with 1 hour lunch break. Standard 1.0x day salary.', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('shift-2', 'Long Working Day', 'LONG', '06:00', '18:00', 60, 1.50, 1.50, true, false, 'Early concrete pour / slab cast day. 11 net hours worked. 1.5x day salary.', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('shift-3', 'Half Day Shift', 'HALF', '09:00', '13:30', 0, 0.50, 0.50, true, false, 'Morning half-day shift ending at lunch. 0.5x day salary.', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("code") DO NOTHING;
