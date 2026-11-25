import { closeDatabasePool, getDatabasePool } from "./pool.js";
import { migrateDatabase } from "./migrate.js";

const pool = getDatabasePool();
if (!pool) {
  console.error("DATABASE_URL is not configured");
  process.exitCode = 1;
} else {
  try {
    const applied = await migrateDatabase(pool);
    console.log(
      applied.length
        ? "Applied migrations: " + applied.join(", ")
        : "Database is up to date",
    );
  } catch {
    console.error(
      "Database migration failed. Check the connection and migration history.",
    );
    process.exitCode = 1;
  } finally {
    await closeDatabasePool();
  }
}
