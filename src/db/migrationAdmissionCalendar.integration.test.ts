import { createHash } from "node:crypto";
import { copyFile, readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { sql } from "drizzle-orm";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { expect, it, onTestFinished } from "vitest";
import type { TestDb } from "@/test/db";
import { applyMigrations } from "./migrate";
import { freshMigrationDb, ledger, migrationFolder } from "./migrationAdmission.test-helpers";

async function originalCalendarSource(folder: string) {
  const migrations = readMigrationFiles({ migrationsFolder: folder });
  const digest = createHash("sha256").update(await readFile(join(folder, "meta/_journal.json")));
  for (const { hash } of migrations) digest.update(hash);
  return {
    digest: digest.digest("hex"),
    expectedLedger: migrations.map(({ hash, folderMillis }, index) => ({
      id: index + 1,
      hash,
      created_at: String(folderMillis),
    })),
  };
}

async function calendarState(h: TestDb) {
  return (
    await h.db.execute(sql`
      SELECT to_jsonb(a) AS activity, to_jsonb(c) AS calendar,
        t.tgenabled AS enabled, pg_get_triggerdef(t.oid) AS trigger_definition,
        pg_get_functiondef(t.tgfoid) AS trigger_function,
        (SELECT count(*)::int FROM pg_class
          WHERE relnamespace = 'public'::regnamespace AND starts_with(relname, 'privacy_')) AS privacy_objects
      FROM activities a JOIN calendars c ON c.id = a.calendar_id
      JOIN pg_trigger t ON t.tgrelid = 'public.activities'::regclass
        AND t.tgname = 'activity_revision_before_update'
      WHERE a.subject = 'Calendar admission fixture'
    `)
  ).rows;
}

it("refuses original Calendar 0092 without changing its ledger, activity or revision guard", async () => {
  const h = await freshMigrationDb();
  onTestFinished(() => h.close());
  const { folder, dispose } = await migrationFolder(83); // Canonical through the common 0082.
  onTestFinished(dispose);
  const archive = fileURLToPath(
    new URL("../../docs/migration-history/calendar-original/", import.meta.url),
  );
  await copyFile(join(archive, "_journal.json"), join(folder, "meta/_journal.json"));
  for (const name of await readdir(archive)) {
    if (name.endsWith(".sql")) await copyFile(join(archive, name), join(folder, name));
  }
  const original = await originalCalendarSource(folder);
  // Pin the original journal bytes and the 93 ordered SQL file hashes independently of main.
  expect(original.digest).toBe("34e6343405c142cb65070542a2edd6e43bf80777ce464d96275ed614860e50b3");
  expect(original.expectedLedger).toHaveLength(93);
  await migrate(h.db, { migrationsFolder: folder });
  expect(await ledger(h)).toEqual(original.expectedLedger);

  await h.db.execute(sql`
    WITH owner AS (
      INSERT INTO users(email, name) VALUES ('calendar@example.invalid', 'Calendar owner') RETURNING id
    ), calendar AS (
      INSERT INTO calendars(owner_id, name, time_zone)
        SELECT id, 'Original calendar', 'Europe/Berlin' FROM owner RETURNING id, owner_id
    )
    INSERT INTO activities(subject, type_id, calendar_id, owner_id, assignee_id, event_time_zone)
      SELECT 'Calendar admission fixture', (SELECT id FROM activity_types ORDER BY id LIMIT 1),
        id, owner_id, owner_id, 'Europe/Berlin' FROM calendar
  `);
  await h.db.execute(
    sql`UPDATE activities SET done = true WHERE subject = 'Calendar admission fixture'`,
  );
  const before = await calendarState(h);
  expect(before).toMatchObject([
    {
      activity: { version: 2, done: true },
      calendar: { name: "Original calendar" },
      enabled: "O",
      privacy_objects: 0,
    },
  ]);

  expect(await applyMigrations(h.db)).toEqual({
    ok: false,
    error: "unsupported migration history: expected an exact canonical prefix",
  });
  expect(await ledger(h)).toEqual(original.expectedLedger);
  expect(await calendarState(h)).toEqual(before);
  expect(await originalCalendarSource(folder)).toEqual(original);
});
