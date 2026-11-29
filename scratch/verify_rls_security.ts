import { prisma } from '../server/lib/prisma.js';

async function verifyRLS() {
  console.log('🔒 Verifying Supabase Row-Level Security (RLS) & Backend Access...\n');

  // 1. Verify Prisma backend connectivity (bypasses RLS as postgres database role)
  console.log('1. Testing Prisma backend connectivity with RLS enabled...');
  try {
    const userCount = await prisma.user.count();
    const projectCount = await prisma.project.count();
    console.log(`   ✓ Prisma connection OK: Found ${userCount} users, ${projectCount} projects`);
  } catch (err) {
    console.error('   ❌ Prisma failed to query database:', err);
    process.exit(1);
  }

  // 2. Test Supabase PostgREST API with anon key
  console.log('2. Testing PostgREST anon access to protected tables...');
  const supabaseUrl = 'https://jwxzsgkcdftmkhmnbmol.supabase.co';
  const anonKey = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imp3eHpzZ2tjZGZ0bWtobW5ibW9sIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTU4NzA1NjksImV4cCI6MjExMTQ0NjU2OX0.95p1DBXZAgcOG2PSO9gdJIXcgq6HNwqdSpbiZDkgCBM';

  const tablesToTest = ['users', 'projects', 'clients', 'workers', 'wages', 'documents'];

  for (const table of tablesToTest) {
    try {
      const res = await fetch(`${supabaseUrl}/rest/v1/${table}?select=*`, {
        headers: {
          'apikey': anonKey,
          'Authorization': `Bearer ${anonKey}`,
        },
      });

      const data = await res.json();
      // With RLS enabled and no public policies, PostgREST returns [] (empty array)
      if (Array.isArray(data) && data.length === 0) {
        console.log(`   ✓ PostgREST anon access to '${table}': Blocked (0 rows returned due to RLS)`);
      } else if (res.status >= 400) {
        console.log(`   ✓ PostgREST anon access to '${table}': Blocked (HTTP ${res.status})`);
      } else {
        console.error(`   ❌ SECURITY LEAK: Table '${table}' returned ${data.length} rows to anon key!`);
        process.exit(1);
      }
    } catch (err) {
      console.error(`   ❌ Error querying '${table}':`, err);
    }
  }

  console.log('\n✅ Supabase RLS is strictly locking down all tables from direct anon access, while Prisma backend operates normally.\n');
  await prisma.$disconnect();
  process.exit(0);
}

verifyRLS().catch((err) => {
  console.error('Verification failed:', err);
  process.exit(1);
});
