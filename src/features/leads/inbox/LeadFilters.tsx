"use client";
import { ChevronDown } from "lucide-react";
import type React from "react";
import { Checkbox } from "@/components/ui/Checkbox";
import { useAppTranslations } from "@/features/i18n/LocaleProvider";
import { mergeLabelOptions } from "@/features/labels/mergeLabelOptions";
import { trpc } from "@/lib/trpc-client";
import { cn } from "@/lib/utils";
import type { LeadNextActivityBucket } from "../schemas";
import { POP_ITEM, PopMenu } from "./PopMenu";

// Owner filtering is always server-side: the menu lists real users from identity.assignableUsers
// (ungated) and drives filters.ownerIds by id. No client-name fallback: every user, manager or not,
// filters against the full server-side owner set.
export interface OwnerFilter {
  users: { id: string; name: string }[];
  selected: string[];
  onChange: (ids: string[]) => void;
}

function filterTrigger(label: string): React.ReactNode {
  return (
    <>
      <span>{label}</span>
      <ChevronDown aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
    </>
  );
}

function triggerClass(active: boolean): string {
  return cn(
    "inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-sm text-muted-foreground hover:bg-accent hover:text-foreground",
    active && "border-foreground/20 bg-muted font-medium text-foreground",
  );
}

function toggle<T>(list: readonly T[], item: T): T[] {
  return list.includes(item) ? list.filter((x) => x !== item) : [...list, item];
}

function OwnerMenu({ owner }: { owner: OwnerFilter }): React.ReactNode {
  const tLeads = useAppTranslations("leads");

  const label =
    owner.selected.length === 0
      ? tLeads("owner")
      : tLeads("ownerCount", { count: owner.selected.length });
  return (
    <PopMenu
      triggerLabel={tLeads("ownerFilter")}
      triggerClassName={triggerClass(owner.selected.length > 0)}
      trigger={filterTrigger(label)}
    >
      {() => (
        <div className="max-h-64 overflow-auto">
          <button type="button" className={POP_ITEM} onClick={() => owner.onChange([])}>
            {tLeads("everyone")}
          </button>
          {owner.users.map((u) => (
            <div key={u.id} className="flex items-center gap-2 rounded px-2 py-1.5 hover:bg-accent">
              <Checkbox
                label={u.name}
                checked={owner.selected.includes(u.id)}
                onCheckedChange={() => owner.onChange(toggle(owner.selected, u.id))}
              />
              <span>{u.name}</span>
            </div>
          ))}
        </div>
      )}
    </PopMenu>
  );
}

export interface LeadFiltersProps {
  labelKeys: string[];
  onLabelKeys: (keys: string[]) => void;
  nextActivity: LeadNextActivityBucket | null;
  onNextActivity: (b: LeadNextActivityBucket | null) => void;
  owner: OwnerFilter;
}

export function LeadFilters({
  labelKeys,
  onLabelKeys,
  nextActivity,
  onNextActivity,
  owner,
}: LeadFiltersProps): React.ReactNode {
  const tLeads = useAppTranslations("leads");
  const NEXT_ACTIVITY_OPTIONS: { key: LeadNextActivityBucket; label: string }[] = [
    { key: "overdue", label: tLeads("overdue") },
    { key: "today", label: tLeads("today") },
    { key: "week", label: tLeads("thisWeek") },
    { key: "none", label: tLeads("noActivity") },
  ];

  const catalogNames = (trpc.labels.listByTarget.useQuery({ target: "lead" }).data ?? []).map(
    (l) => l.name,
  );
  // Union in what leads actually carry. The catalog is the control point for applying a label, but
  // a name written straight to the database is still rendered on the row, and a filter that omits
  // a label the user can see on screen reads as broken. Catalog order first, then the strays.
  const appliedNames = trpc.labels.appliedNames.useQuery({ target: "lead" }).data ?? [];
  const allLabels = mergeLabelOptions(catalogNames, appliedNames);
  const labelText =
    labelKeys.length === 0
      ? tLeads("allLabels")
      : tLeads("labelCount", { count: labelKeys.length });
  const naText =
    nextActivity === null
      ? tLeads("nextActivity")
      : (NEXT_ACTIVITY_OPTIONS.find((o) => o.key === nextActivity)?.label ??
        tLeads("nextActivity"));

  return (
    <>
      <PopMenu
        triggerLabel={tLeads("labelFilter")}
        triggerClassName={triggerClass(labelKeys.length > 0)}
        trigger={filterTrigger(labelText)}
      >
        {() => (
          <div>
            <button type="button" className={POP_ITEM} onClick={() => onLabelKeys([])}>
              {tLeads("allLabels")}
            </button>
            {allLabels.map((name) => (
              <div
                key={name}
                className="flex items-center gap-2 rounded px-2 py-1.5 hover:bg-accent"
              >
                <Checkbox
                  label={name}
                  checked={labelKeys.includes(name)}
                  onCheckedChange={() => onLabelKeys(toggle(labelKeys, name))}
                />
                <span>{name}</span>
              </div>
            ))}
          </div>
        )}
      </PopMenu>

      <PopMenu
        triggerLabel={tLeads("nextActivityFilter")}
        triggerClassName={triggerClass(nextActivity !== null)}
        trigger={filterTrigger(naText)}
      >
        {(close) => (
          <div>
            <button
              type="button"
              className={POP_ITEM}
              onClick={() => {
                onNextActivity(null);
                close();
              }}
            >
              {tLeads("anyTime")}
            </button>
            {NEXT_ACTIVITY_OPTIONS.map((o) => (
              <button
                key={o.key}
                type="button"
                className={POP_ITEM}
                onClick={() => {
                  onNextActivity(o.key);
                  close();
                }}
              >
                {o.label}
              </button>
            ))}
          </div>
        )}
      </PopMenu>

      <OwnerMenu owner={owner} />
    </>
  );
}
