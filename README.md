<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://github.com/user-attachments/assets/0aa67016-6eaf-458a-adb2-6e31a0763ed6" />
</div>

# BuildFlow Construction Business Management System

A full-stack construction business management platform designed for Owners, Supervisors, Workers, and Clients.

---

## Quick Start (Local Development)

### 1. Prerequisites
- Node.js (v20+)
- PostgreSQL (v14+) — optional for frontend UI prototype, required for full-stack API

### 2. Environment Configuration
Copy `.env.example` to `.env`:
```bash
cp .env.example .env
```
Configure your `DATABASE_URL`, `JWT_SECRET`, and optional Supabase object storage keys.

### 3. Install Dependencies
```bash
npm install --legacy-peer-deps
```

### 4. Database Setup & Migrations
See detailed database documentation: [docs/DATABASE_MIGRATIONS.md](docs/DATABASE_MIGRATIONS.md)

```bash
# Generate Prisma Client
npm run db:generate

# Apply migrations to development database
npm run db:migrate

# Seed development/demo users
npm run db:seed
```

### 5. Running the Application
```bash
# Frontend development server (port 3000)
npm run dev

# Full-stack backend server (port 4000)
npm run server:dev

# Run all test suites
npm run test:all
```

---

## Documentation
- [Database Migrations & Lifecycle](docs/DATABASE_MIGRATIONS.md)
- [Render Deployment Configuration](render.yaml)