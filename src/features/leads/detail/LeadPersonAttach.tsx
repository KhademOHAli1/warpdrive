"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { useAppTranslations } from "@/features/i18n/LocaleProvider";
import { updateLeadAction } from "@/features/leads/leadServerActions";
import { trpc } from "@/lib/trpc-client";
import { readCsrfToken } from "@/utils/csrfCookie";

// An admin may select only an existing visible person belonging to this lead's organization.
// The server rechecks all references, permission and the lead version at write time.
export function LeadPersonAttach({
  leadId,
  updatedAt,
  orgId,
  orgName,
  hideEmail = false,
}: {
  leadId: string;
  updatedAt: Date | string;
  orgId: string;
  orgName: string;
  hideEmail?: boolean;
}): React.ReactNode {
  const t = useAppTranslations("leads");
  const router = useRouter();
  const people = trpc.contacts.listPeopleForOrg.useQuery({ orgId });
  const [selected, setSelected] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);
  const inFlight = useRef(false);
  const unavailable = people.isLoading || people.isFetching || people.isError;
  // Discard a previous selection when a background refetch fails, so recovery cannot
  // silently restore a choice based on cached results.
  const [previousError, setPreviousError] = useState(people.isError);
  if (people.isError !== previousError) {
    setPreviousError(people.isError);
    if (people.isError) setSelected("");
  }
  const active = (people.data ?? []).filter((p) => p.orgId === orgId && p.deletedAt === null);
  const label = (p: (typeof active)[number]) =>
    `${p.name.trim()}${
      !hideEmail && p.primaryEmail !== null && p.primaryEmail.trim() !== ""
        ? ` — ${p.primaryEmail.trim()}`
        : ""
    }`;
  const frequencies = new Map<string, number>();
  for (const candidate of active) {
    const key = label(candidate).toLocaleLowerCase();
    frequencies.set(key, (frequencies.get(key) ?? 0) + 1);
  }
  // Two identical display labels cannot be reliably distinguished by an operator.
  const candidates = active.filter((p) => frequencies.get(label(p).toLocaleLowerCase()) === 1);
  const ambiguous = candidates.length !== active.length;
  const person = candidates.find((p) => p.id === selected);

  async function attach(): Promise<void> {
    if (person === undefined || inFlight.current || unavailable) return;
    inFlight.current = true;
    setPending(true);
    setError(false);
    try {
      const result = await updateLeadAction(
        { leadId, expectedUpdatedAt: new Date(updatedAt).toISOString(), personId: person.id },
        readCsrfToken(),
      );
      if (!result.ok) {
        setSelected("");
        setError(true);
      }
      router.refresh();
    } catch {
      setSelected("");
      setError(true);
      router.refresh();
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  return (
    <section className="rounded-md border p-3" aria-label={t("attachExistingPerson")}>
      <h3 className="text-sm font-medium">{t("attachExistingPerson")}</h3>
      <p className="mt-1 text-xs text-muted-foreground">
        {t("attachPersonOrganization", { name: orgName })}
      </p>
      <label className="mt-2 block text-xs font-medium" htmlFor={`lead-person-${leadId}`}>
        {t("selectExistingPerson")}
      </label>
      <select
        id={`lead-person-${leadId}`}
        className="mt-1 w-full rounded-md border bg-background px-2 py-1.5 text-sm"
        value={selected}
        onChange={(event) => {
          setSelected(event.target.value);
          setError(false);
        }}
        disabled={pending || unavailable}
      >
        <option value="">{t("selectExistingPerson")}</option>
        {candidates.map((candidate) => (
          <option key={candidate.id} value={candidate.id}>
            {label(candidate)}
          </option>
        ))}
      </select>
      {people.isError && (
        <p role="alert" className="mt-1 text-xs text-destructive">
          {t("attachPersonLoadError")}
        </p>
      )}
      {!people.isLoading && !people.isError && active.length === 0 && (
        <p className="mt-1 text-xs text-muted-foreground">{t("attachPersonNone")}</p>
      )}
      {ambiguous && (
        <p className="mt-1 text-xs text-muted-foreground">{t("attachPersonAmbiguous")}</p>
      )}
      {person && !unavailable && (
        <p className="mt-2 text-xs">
          {t("attachPersonConfirmation", { person: label(person), organization: orgName })}
        </p>
      )}
      <button
        type="button"
        className="mt-2 rounded-md border px-3 py-1.5 text-sm disabled:opacity-50"
        disabled={!person || pending || unavailable}
        onClick={() => void attach()}
      >
        {pending ? t("attachingPerson") : t("attachPerson")}
      </button>
      {error && (
        <p role="alert" className="mt-1 text-xs text-destructive">
          {t("attachPersonError")}
        </p>
      )}
    </section>
  );
}
