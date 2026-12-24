import { PrismaClient } from "../src/generated/prisma/client.js";
import { PrismaPg } from "@prisma/adapter-pg";
import { env } from "../src/config/env.js";
import { resolveDatabaseSsl } from "../src/config/databaseSsl.js";
import { logger } from "../src/utils/logger.js";

const adapter = new PrismaPg({
  ...resolveDatabaseSsl(env.DATABASE_URL, env),
  max: 1,
  min: 0,
  connectionTimeoutMillis: 30_000,
  idleTimeoutMillis: 30_000,
});

const prisma = new PrismaClient({ adapter });

async function main() {
  logger.info("Starting database seed...");

  const user = await prisma.user.upsert({
    where: {
      email: "admin@docusense.local",
    },
    update: {},
    create: {
      id: "user_seed_admin",
      email: "admin@docusense.local",
      firstName: "Admin",
      lastName: "User",
    },
  });

  logger.info(
    {
      userId: user.id,
      email: user.email,
    },
    "Seed complete!",
  );
}

main()
  .catch((e) => {
    logger.error({ err: e }, "Seeding failed");
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
