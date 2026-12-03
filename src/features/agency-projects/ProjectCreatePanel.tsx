"use client";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Combobox } from "@/components/ui/Combobox";
import { useLocalePreferences } from "@/features/i18n/LocaleProvider";
import { BLOCK_CLASS } from "@/features/observability/replayMasking";
import { readCsrfToken } from "@/utils/csrfCookie";
import {
  agencyProjectAnchorOptionsAction,
  agencyProjectOptionsAction,
  createAgencyProjectAction,
} from "./actions";
import { agencyProjectsTranslator } from "./agencyProjectsMessages";
import { ProjectCreationForm } from "./ProjectCreationForm";
import type { ProjectAnchorLookup, ProjectCreationDraft } from "./projectCreationUiTypes";

type Choice = { id: string; label: string };
type PanelProps = {
  actorId: string;
  actorName: string;
  onCreated: (id: string) => void;
};

export function ProjectCreatePanel(props: PanelProps) {
  return <ProjectCreateFields key={props.actorId} {...props} />;
}

function ProjectCreateFields(props: PanelProps) {
  const { locale, numberingSystem } = useLocalePreferences();
  const t = agencyProjectsTranslator(locale, numberingSystem);
  const lookupAnchors = useCallback<ProjectAnchorLookup>(
    (input) => agencyProjectAnchorOptionsAction(props.actorId, input),
    [props.actorId],
  );
  const [query, setQuery] = useState("");
  const [choices, setChoices] = useState<{ clients: Choice[]; owners: Choice[] }>({
    clients: [],
    owners: [],
  });
  const [client, setClient] = useState<Choice | null>(null);
  const [drafts, setDrafts] = useState<Record<string, ProjectCreationDraft>>({});
  const [completed, setCompleted] = useState<ReadonlySet<string>>(() => new Set());
  useEffect(() => {
    let alive = true;
    const timer = setTimeout(() => {
      void agencyProjectOptionsAction(props.actorId, query)
        .then((result) => {
          if (alive) setChoices(result.ok ? result.value : { clients: [], owners: [] });
        })
        .catch(() => {
          if (alive) setChoices({ clients: [], owners: [] });
        });
    }, 150);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [props.actorId, query]);
  function selectClient(id: string) {
    const selected = choices.clients.find((choice) => choice.id === id);
    if (!selected) return;
    const key = `${props.actorId}:${selected.id}`;
    setDrafts((current) =>
      current[key]
        ? current
        : {
            ...current,
            [key]: {
              contextKey: key,
              attempt: null,
              input: {
                intentId: crypto.randomUUID(),
                title: "",
                ownerUserId: props.actorId,
                orgId: id,
                personId: null,
                dealId: null,
              },
            },
          },
    );
    setClient(selected);
  }
  const contextKey = client === null ? "" : `${props.actorId}:${client.id}`;
  const draft = drafts[contextKey];
  return (
    <section className={`${BLOCK_CLASS} ph-no-capture space-y-4`}>
      <h2 className="text-lg font-semibold">{t("createProject")}</h2>
      <Combobox
        ariaLabel={t("screen.client")}
        contentClassName={`${BLOCK_CLASS} ph-no-capture`}
        placeholder={t("screen.chooseClient")}
        value={client?.id ?? ""}
        options={choices.clients.map(({ id, label }) => ({ value: id, label }))}
        onChange={selectClient}
        search={{ value: query, onChange: setQuery }}
      />
      {client !== null && draft !== undefined && (
        <div className="space-y-4">
          {completed.has(contextKey) && (
            <Button
              variant="outline"
              onClick={() => {
                setDrafts((current) => ({
                  ...current,
                  [contextKey]: {
                    ...draft,
                    attempt: null,
                    anchors: {},
                    input: {
                      ...draft.input,
                      intentId: crypto.randomUUID(),
                      title: "",
                      personId: null,
                      dealId: null,
                    },
                  },
                }));
                setCompleted((current) => {
                  const next = new Set(current);
                  next.delete(contextKey);
                  return next;
                });
              }}
            >
              {t("screen.new")}
            </Button>
          )}
          <ProjectCreationForm
            key={`${contextKey}:${draft.input.intentId}`}
            contextKey={contextKey}
            draft={draft}
            contextLabel={client.label}
            canCreate
            lookupAnchors={lookupAnchors}
            owners={choices.owners}
            onDraftChange={(next) => setDrafts((current) => ({ ...current, [contextKey]: next }))}
            submit={async (input, signal) => {
              signal.throwIfAborted();
              const result = await createAgencyProjectAction(props.actorId, input, readCsrfToken());
              signal.throwIfAborted();
              return result;
            }}
            onCreated={(id) => {
              setCompleted((current) => new Set([...current, contextKey]));
              props.onCreated(id);
            }}
          />
        </div>
      )}
    </section>
  );
}
