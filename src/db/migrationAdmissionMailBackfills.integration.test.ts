import { sql } from "drizzle-orm";
import { expect, it, onTestFinished } from "vitest";
import { applyMigrations } from "./migrate";
import {
  freshMigrationDb,
  installPrefix,
  ledger,
  migrationFolder,
} from "./migrationAdmission.test-helpers";

it("preserves populated Gmail records across the account and provider identity backfills", async () => {
  const h = await freshMigrationDb();
  onTestFinished(() => h.close());
  await installPrefix(h, 88); // Last migration before the MAIL cut is 0087.
  const original = await ledger(h);
  await h.db.execute(sql`
    WITH owner AS (
      INSERT INTO users(email, name) VALUES ('backfill@example.invalid', 'Backfill') RETURNING id
    ), account AS (
      INSERT INTO email_accounts(user_id, email_address)
        SELECT id, 'backfill@example.invalid' FROM owner RETURNING id
    ), thread AS (
      INSERT INTO email_threads(account_id, gmail_thread_id)
        SELECT id, 'legacy-thread' FROM account RETURNING id, account_id
    ), message AS (
      INSERT INTO email_messages(thread_id, account_id, gmail_message_id, direction, from_email)
        SELECT id, account_id, 'legacy-inbound', 'inbound', 'sender@example.invalid' FROM thread
    )
    INSERT INTO email_send_attempts(account_id, thread_id, idempotency_key, message_id_header, payload, status, gmail_message_id)
      SELECT account_id, id, gen_random_uuid(), '<backfill@example.invalid>', '{}', 'sent', 'legacy-outbound' FROM thread
  `);
  const accountCut = await migrationFolder(89);
  onTestFinished(() => accountCut.dispose());
  expect(await applyMigrations(h.db, undefined, accountCut.folder)).toEqual({
    ok: true,
    value: { applied: true },
  });
  expect(
    (
      await h.db.execute(sql`
    SELECT is_default, provider FROM email_accounts WHERE email_address = 'backfill@example.invalid'
  `)
    ).rows,
  ).toEqual([{ is_default: true, provider: "gmail" }]);

  await h.db.execute(sql`
    UPDATE email_accounts SET connection_generation = 7 WHERE email_address = 'backfill@example.invalid'
  `);
  const identityCut = await migrationFolder(91);
  onTestFinished(() => identityCut.dispose());
  expect(await applyMigrations(h.db, undefined, identityCut.folder)).toEqual({
    ok: true,
    value: { applied: true },
  });
  const identities = sql`
    SELECT t.provider_thread_id, m.provider_message_id AS inbound, s.provider_message_id AS outbound,
      s.connection_generation, a.is_default
    FROM email_accounts a
    JOIN email_threads t ON t.account_id = a.id AND t.gmail_thread_id = 'legacy-thread'
    JOIN email_messages m ON m.thread_id = t.id AND m.gmail_message_id = 'legacy-inbound'
    JOIN email_send_attempts s ON s.thread_id = t.id AND s.gmail_message_id = 'legacy-outbound'
    WHERE a.email_address = 'backfill@example.invalid'`;
  const expected = [
    {
      provider_thread_id: "legacy-thread",
      inbound: "legacy-inbound",
      outbound: "legacy-outbound",
      connection_generation: 7,
      is_default: true,
    },
  ];
  expect((await h.db.execute(identities)).rows).toEqual(expected);
  expect(await applyMigrations(h.db)).toEqual({ ok: true, value: { applied: true } });
  expect((await h.db.execute(identities)).rows).toEqual(expected);
  expect((await ledger(h)).slice(0, original.length)).toEqual(original);
});
