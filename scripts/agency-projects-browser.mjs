import assert from "node:assert/strict";

export const agencyBrowserClient = {
  id: "00000000-0000-4000-8000-0000000005a1",
  name: "CI Agency Client / استودیو Ä",
};

const contact = { id: "00000000-0000-4000-8000-0000000005a6", name: "CI Agency Contact / سارا" };
const terminalDeals = {
  en: { status: "won", title: "CI Agency Won Contract" },
  de: { status: "lost", title: "CI Agency Lost Contract" },
};

// Called only after the existing disposable browser environment has been admitted.
export async function seedAgencyBrowserFixture(client, password, flagKeys) {
  const permissionId = "00000000-0000-4000-8000-0000000005a5";
  await client.query(
    "INSERT INTO permission_sets(id,name,flags) VALUES($1,'CI agency permissions',$2)",
    [
      permissionId,
      JSON.stringify(Object.fromEntries(flagKeys.map((key) => [key, key === "project.create"]))),
    ],
  );
  for (const [index, locale] of ["en", "de", "fa"].entries()) {
    const id = `00000000-0000-4000-8000-0000000005a${index + 2}`;
    const email = `agency-${locale}@example.invalid`;
    const name = `CI Agency ${locale}`;
    await client.query(
      "INSERT INTO users(id,email,name,is_admin,permission_set_id) VALUES($1,$2,$3,false,$4)",
      [id, email, name, permissionId],
    );
    await client.query(
      "INSERT INTO auth_users(id,email,name,email_verified) VALUES($1,$2,$3,true)",
      [id, email, name],
    );
    await client.query(
      "INSERT INTO auth_accounts(user_id,account_id,provider_id,password) VALUES($1,$2,'credential',$3)",
      [id, id, password],
    );
    const timeZone = locale === "fa" ? "Asia/Tehran" : locale === "de" ? "Europe/Berlin" : "UTC";
    await client.query(
      "INSERT INTO user_preferences(user_id,timezone,density,ui) VALUES($1,$2,'comfortable',$3)",
      [
        id,
        timeZone,
        JSON.stringify({
          localePreferences: {
            locale,
            calendar: locale === "fa" ? "persian" : "gregory",
            timeZone,
            country: locale === "fa" ? "IR" : locale === "de" ? "DE" : "US",
            numberingSystem: locale === "fa" ? "arabext" : "latn",
            timeZoneMode: "manual",
          },
        }),
      ],
    );
  }
  await client.query(
    "INSERT INTO organizations(id,name,owner_id,visibility_level) VALUES($1,$2,$3,'all')",
    [agencyBrowserClient.id, agencyBrowserClient.name, "00000000-0000-4000-8000-0000000005a2"],
  );
  await seedAcquisitionRecords(client);
  await client.query(
    "INSERT INTO agency_project_settings(id,enabled) VALUES(true,true) ON CONFLICT(id) DO UPDATE SET enabled=true",
  );
}

async function seedAcquisitionRecords(client) {
  const ownerId = "00000000-0000-4000-8000-0000000005a2";
  const pipelineId = "00000000-0000-4000-8000-0000000005a7";
  const stageId = "00000000-0000-4000-8000-0000000005a8";
  await client.query(
    "INSERT INTO persons(id,name,org_id,owner_id,visibility_level) VALUES($1,$2,$3,$4,'all')",
    [contact.id, contact.name, agencyBrowserClient.id, ownerId],
  );
  await client.query(
    `INSERT INTO pipelines(id,name,"order") VALUES($1,'CI Agency acquisition',999)`,
    [pipelineId],
  );
  await client.query(
    `INSERT INTO stages(id,pipeline_id,name,"order") VALUES($1,$2,'Acquisition',0)`,
    [stageId, pipelineId],
  );
  for (const { status, title } of Object.values(terminalDeals)) {
    await client.query(
      `INSERT INTO deals(title,status,owner_id,pipeline_id,stage_id,person_id,org_id,visibility_level,won_time,lost_time)
       VALUES($1,$2,$3,$4,$5,$6,$7,'all',$8,$9)`,
      [
        title,
        status,
        ownerId,
        pipelineId,
        stageId,
        contact.id,
        agencyBrowserClient.id,
        status === "won" ? "2025-05-17T10:11:12Z" : null,
        status === "lost" ? "2025-05-17T10:11:12Z" : null,
      ],
    );
  }
}

export async function runAgencyProjectsBrowserSmoke({ journey, signIn, catalog }) {
  for (const locale of ["en", "de", "fa"]) {
    const copy = catalog(`src/features/agency-projects/messages/agencyProjects.${locale}.json`);
    await journey(`agency-projects-${locale}`, locale, async (page) => {
      await signIn(page, `agency-${locale}@example.invalid`);
      await page.goto("/projects");
      await page.getByRole("heading", { name: copy.screen.title, exact: true }).first().waitFor();
      await page.getByRole("button", { name: copy.screen.client, exact: true }).click();
      await page.getByRole("option", { name: agencyBrowserClient.name, exact: true }).click();
      const acquisition = terminalDeals[locale];
      if (acquisition) {
        await page.getByRole("button", { name: copy.anchors.person, exact: true }).click();
        await page.getByRole("option", { name: contact.name, exact: true }).click();
        await page.getByRole("button", { name: copy.anchors.deal, exact: true }).click();
        await page.getByRole("option", { name: acquisition.title, exact: true }).click();
      }
      const title = `CI Agency ${locale} / پروژه Ä`;
      await page.getByRole("textbox", { name: copy.projectName, exact: true }).fill(title);
      await page.getByRole("button", { name: copy.createProject, exact: true }).click();
      await page.getByRole("heading", { name: copy.workspaceHeading, exact: true }).waitFor();
      await page.getByRole("button", { name: copy.startWork, exact: true }).click();
      await page.getByText(copy.startConfirmed, { exact: true }).waitFor();
      await page.getByRole("button", { name: copy.refreshProject, exact: true }).click();
      await page.getByRole("definition").filter({ hasText: copy.stateActive }).waitFor();
      await page.getByRole("button", { name: copy.screen.back, exact: true }).click();
      await page.getByRole("button", { name: title, exact: true }).waitFor();
      await page.reload();
      await page.getByRole("button", { name: title, exact: true }).click();
      await page.getByRole("definition").filter({ hasText: copy.stateActive }).waitFor();
      const context = acquisition
        ? [acquisition.title, contact.name, agencyBrowserClient.name].join(" / ")
        : agencyBrowserClient.name;
      await page.getByRole("definition").filter({ hasText: context }).waitFor();
      assert.equal(
        await page.getByRole("button", { name: copy.startWork, exact: true }).count(),
        0,
      );
    });
  }
}
