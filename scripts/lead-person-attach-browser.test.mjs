import assert from "node:assert/strict";
import { test } from "node:test";
import { seedLeadPersonAttachBrowserFixture } from "./lead-person-attach-browser.mjs";

test("synthetic selector fixture covers admin, editor, organization, deleted and ambiguous people", async () => {
  const calls = [];
  await seedLeadPersonAttachBrowserFixture(
    { query: async (sql, values) => calls.push({ sql, values }) },
    "synthetic-password-hash",
    ["deal.edit_any", "contact.edit_any"],
  );
  const permission = calls.find(({ sql }) => sql.includes("INSERT INTO permission_sets"));
  assert.deepEqual(JSON.parse(permission.values[2]), {
    "deal.edit_any": true,
    "contact.edit_any": false,
  });
  const users = calls.filter(({ sql }) => sql.includes("INSERT INTO users("));
  assert.deepEqual(
    users.map(({ values }) => values[3]),
    [true, true, false],
  );
  const authAccounts = calls.filter(({ sql }) => sql.includes("INSERT INTO auth_accounts"));
  assert.equal(authAccounts.length, 3);
  // The native-auth user ID is UUID and account ID is text: reusing one SQL
  // parameter for both columns is rejected by PostgreSQL's type inference.
  for (const { sql, values } of authAccounts) {
    assert.match(sql, /VALUES\(\$1,\$2,'credential',\$3\)/);
    assert.equal(values[0], values[1]);
  }
  const orgs = calls.filter(({ sql }) => sql.includes("INSERT INTO organizations"));
  assert.equal(orgs.length, 2);
  const people = calls.filter(({ sql }) => sql.includes("INSERT INTO persons"));
  assert.equal(people.length, 5);
  assert.equal(people.filter(({ values }) => values[5]).length, 1);
  assert.equal(people.filter(({ values }) => values[3] === orgs[1].values[0]).length, 1);
  assert.equal(people.filter(({ values }) => values[1] === "CI Ambiguous Person").length, 2);
  const leads = calls.filter(({ sql }) => sql.includes("INSERT INTO leads"));
  assert.equal(leads.length, 3);
  assert.ok(
    leads.every(({ values, sql }) => values[2] === orgs[0].values[0] && !sql.includes("person_id")),
  );
});
