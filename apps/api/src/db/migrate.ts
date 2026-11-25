import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import type { Pool } from "pg";

const migrationsDirectory = fileURLToPath(
  new URL("../../migrations/", import.meta.url),
);

export async function migrateDatabase(pool: Pool) {
  const files = (await readdir(migrationsDirectory))
    .filter((file) => /^\d+_[a-z0-9_]+\.sql$/.test(file))
    .sort();
  if (files.length === 0) throw new Error("No database migrations found");
  const migrations = await Promise.all(
    files.map(async (name) => {
      const sql = await readFile(
        new URL("../../migrations/" + name, import.meta.url),
        "utf8",
      );
      return {
        name,
        sql,
        checksum: createHash("sha256").update(sql).digest("hex"),
      };
    }),
  );

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock($1, $2)", [1162757196, 1]);
    await client.query(
      "CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())",
    );
    const applied = await client.query<{ name: string; checksum: string }>(
      "SELECT name, checksum FROM schema_migrations",
    );
    const existing = new Map(
      applied.rows.map((row) => [row.name, row.checksum]),
    );
    for (const [name, checksum] of existing) {
      const migration = migrations.find((entry) => entry.name === name);
      if (!migration || migration.checksum !== checksum)
        throw new Error(
          "Migration history does not match local files: " + name,
        );
    }
    const appliedNames: string[] = [];
    for (const migration of migrations) {
      if (existing.has(migration.name)) continue;
      await client.query(migration.sql);
      await client.query(
        "INSERT INTO schema_migrations (name, checksum) VALUES ($1, $2)",
        [migration.name, migration.checksum],
      );
      appliedNames.push(migration.name);
    }
    await client.query("COMMIT");
    return appliedNames;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
