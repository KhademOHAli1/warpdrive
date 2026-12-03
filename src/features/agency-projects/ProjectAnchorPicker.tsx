import { useEffect, useEffectEvent, useState } from "react";
import { Button, buttonVariants } from "@/components/ui/Button";
import { ComboboxTriggerLabel } from "@/components/ui/comboboxPresentation";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/Popover";
import {
  Command,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/primitives/command";
import { useLocalePreferences } from "@/features/i18n/LocaleProvider";
import { directionForLocale } from "@/features/i18n/registry";
import { BLOCK_CLASS } from "@/features/observability/replayMasking";
import { agencyProjectsTranslator } from "./agencyProjectsMessages";
import type {
  ProjectAnchorChoice,
  ProjectAnchorLookup,
  ProjectAnchorQuery,
} from "./projectCreationUiTypes";

type AnchorContext = Omit<ProjectAnchorQuery, "query">;

export function ProjectAnchorPicker(props: {
  context: AnchorContext;
  choice: ProjectAnchorChoice | null;
  hasSelection: boolean;
  onUnavailable: () => void;
  lookup: ProjectAnchorLookup;
  disabled: boolean;
  onSelect: (choice: ProjectAnchorChoice | null) => void;
}) {
  const { locale, numberingSystem } = useLocalePreferences();
  const t = agencyProjectsTranslator(locale, numberingSystem);
  const [open, setOpen] = useState(false);
  const person = props.context.kind === "person";
  const label = t(person ? "anchors.person" : "anchors.deal");

  return (
    <div className="space-y-1">
      <span className="text-sm font-medium">{label}</span>
      <div className="flex items-center gap-2">
        <Popover open={open && !props.disabled} onOpenChange={setOpen}>
          <PopoverTrigger
            type="button"
            aria-label={label}
            aria-description={props.choice?.label}
            disabled={props.disabled}
            className={buttonVariants({
              variant: "outline",
              size: "sm",
              className: "min-w-0 flex-1 justify-between font-normal",
            })}
          >
            <ComboboxTriggerLabel
              option={
                props.choice ? { value: props.choice.id, label: props.choice.label } : undefined
              }
              placeholder={
                props.hasSelection
                  ? t(person ? "anchors.selectedPerson" : "anchors.selectedDeal")
                  : t(person ? "anchors.searchPeople" : "anchors.searchDeals")
              }
            />
          </PopoverTrigger>
          <PopoverContent
            dir={directionForLocale(locale)}
            className={`${BLOCK_CLASS} ph-no-capture w-(--radix-popover-trigger-width) p-0`}
          >
            <AnchorSearch
              context={props.context}
              lookup={props.lookup}
              onUnavailable={props.onUnavailable}
              onSelect={(choice) => {
                setOpen(false);
                props.onSelect(choice);
              }}
            />
          </PopoverContent>
        </Popover>
        {props.hasSelection && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={props.disabled}
            aria-label={t(person ? "anchors.clearPerson" : "anchors.clearDeal")}
            onClick={() => props.onSelect(null)}
          >
            {t("anchors.clear")}
          </Button>
        )}
      </div>
    </div>
  );
}

type Search = { query: string };
type SearchResult = { ok: true; value: ProjectAnchorChoice[] } | { ok: false };

function AnchorSearch({
  context,
  lookup,
  onUnavailable,
  onSelect,
}: {
  context: AnchorContext;
  lookup: ProjectAnchorLookup;
  onUnavailable: () => void;
  onSelect: (choice: ProjectAnchorChoice) => void;
}) {
  const { locale, numberingSystem } = useLocalePreferences();
  const t = agencyProjectsTranslator(locale, numberingSystem);
  const [search, setSearch] = useState<Search>({ query: "" });
  const [response, setResponse] = useState<{ search: Search; result: SearchResult } | null>(null);
  const result = response?.search === search ? response.result : null;
  const { kind, orgId, ownerUserId, personId, dealId } = context;
  const suppressPrivateLabels = useEffectEvent(onUnavailable);
  useEffect(() => {
    let current = true;
    async function readOptions() {
      try {
        const result = await lookup({
          kind,
          orgId,
          ownerUserId,
          personId,
          dealId,
          query: search.query,
        });
        if (!current) return;
        if (!result.ok) suppressPrivateLabels();
        setResponse({ search, result });
      } catch {
        if (current) setResponse({ search, result: { ok: false } });
      }
    }
    const timer = setTimeout(() => {
      void readOptions();
    }, 150);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [kind, orgId, ownerUserId, personId, dealId, search, lookup]);
  const searchLabel = t(kind === "person" ? "anchors.searchPeople" : "anchors.searchDeals");
  return (
    <Command shouldFilter={false} label={searchLabel}>
      <CommandInput
        aria-label={searchLabel}
        placeholder={searchLabel}
        value={search.query}
        maxLength={120}
        onValueChange={(value) => {
          const query = value.slice(0, 120);
          if (query === search.query) return;
          setSearch({ query });
        }}
      />
      <CommandList>
        {result === null && (
          <p className="p-2 text-sm text-muted-foreground" role="status">
            {t("anchors.loading")}
          </p>
        )}
        {result?.ok === true && result.value.length === 0 && (
          <p className="p-2 text-sm text-muted-foreground" role="status">
            {t("anchors.empty")}
          </p>
        )}
        {result?.ok === true &&
          result.value.map((choice) => (
            <CommandItem key={choice.id} value={choice.id} onSelect={() => onSelect(choice)}>
              <bdi>{choice.label}</bdi>
            </CommandItem>
          ))}
      </CommandList>
      {result?.ok === false && (
        <div className="p-2 text-sm">
          <p role="alert">{t("anchors.failed")}</p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              setSearch({ ...search });
            }}
          >
            {t("anchors.retry")}
          </Button>
        </div>
      )}
    </Command>
  );
}
