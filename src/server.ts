import app from "./app";
import config from "./app/config";
import {
  deleteUnverifiedDoctors,
  reindexDoctorEmbeddings,
} from "./app/lib/cron";
import { transporter } from "./app/lib/nodemailer";
import { prisma } from "./app/lib/prisma";
import { isUsingRedisFallback, redisClient } from "./app/lib/redis";
import { reindexAllDoctors } from "./app/module/chat/chat.indexer";
import {
  seedSuperAdmin,
  seedTesterAdmin,
  seedTesterDoctor,
} from "./app/utils/seed";

const PORT = config.port;

const main = async () => {
  try {
    await prisma.$connect();
    console.log("Connected to the database successfully.");

    await redisClient.connect();
    if (!isUsingRedisFallback()) {
      console.log("Redis Connected Successfully.");
    }

    await transporter.verify();
    console.log("Nodemailer Connected Successfully.");

    if (process.env.RUN_SEEDS !== "false") {
      await seedSuperAdmin();
      await seedTesterAdmin();
      await seedTesterDoctor();
    }

    if (process.env.ENABLE_CRON !== "false") {
      await deleteUnverifiedDoctors();
      await reindexDoctorEmbeddings();
    }

    app.listen(PORT, () => {
      const instance = process.env.INSTANCE_NAME || "backend";
      console.log(`[${instance}] Server is running on port ${PORT}`);
    });
  } catch (error) {
    console.error("Error starting the server:", error);
    await prisma.$disconnect();
    process.exit(1);
  }
};

if (!process.env.VERCEL) {
  main();
}

export default app;
