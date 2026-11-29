import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

async function main() {
  const email = (process.env.OWNER_EMAIL || process.argv[2] || 'vasanthvvt@gmail.com').trim().toLowerCase();
  const password = process.env.OWNER_PASSWORD || process.argv[3];
  const name = (process.env.OWNER_NAME || process.argv[4] || 'Vasanth').trim();
  const isUpdate = process.argv.includes('--update') || process.env.OWNER_UPDATE === 'true';

  if (!email || !email.includes('@')) {
    console.error('❌ Error: A valid OWNER_EMAIL must be provided.');
    process.exit(1);
  }

  if (!password || password.length < 8) {
    console.error('❌ Error: A secure password with at least 8 characters must be provided via OWNER_PASSWORD environment variable or argument.');
    process.exit(1);
  }

  try {
    const existingUser = await prisma.user.findUnique({
      where: { email },
      select: { id: true, email: true, role: true, name: true },
    });

    if (existingUser) {
      if (!isUpdate) {
        console.log(`ℹ️ Account for ${email} already exists (Role: ${existingUser.role}).`);
        console.log('To update its password securely, re-run with --update flag or OWNER_UPDATE=true.');
        process.exit(0);
      }

      console.log(`🔒 Updating existing owner account password for: ${email}...`);
      const saltRounds = 12;
      const passwordHash = await bcrypt.hash(password, saltRounds);

      await prisma.user.update({
        where: { email },
        data: {
          passwordHash,
          role: 'owner',
          isActive: true,
          name: name || existingUser.name,
        },
      });

      console.log(`✅ Successfully updated owner account password for: ${email}`);
      console.log('Role: owner (Full administrative & owner permissions)');
      process.exit(0);
    }

    console.log(`🔒 Creating primary owner account for: ${email}...`);
    const saltRounds = 12;
    const passwordHash = await bcrypt.hash(password, saltRounds);

    const created = await prisma.user.create({
      data: {
        email,
        name,
        passwordHash,
        role: 'owner',
        isActive: true,
      },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        createdAt: true,
      },
    });

    console.log(`✅ Successfully created primary owner account:`);
    console.log(`   ID: ${created.id}`);
    console.log(`   Email: ${created.email}`);
    console.log(`   Name: ${created.name}`);
    console.log(`   Role: ${created.role} (Full Application Access)`);
    console.log(`   Password hash stored securely via bcrypt (cost factor: 12).`);
  } catch (err: any) {
    console.error('❌ Failed to create owner account:', err.message || err);
    process.exit(1);
  } finally {
    await prisma.$disconnect();
  }
}

main();
