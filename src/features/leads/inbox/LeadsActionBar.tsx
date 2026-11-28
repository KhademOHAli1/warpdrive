"use client";
import { Ellipsis } from "lucide-react";
import type React from "react";
import { ColumnsMenu } from "@/components/data-table/ColumnsMenu";
import { Button } from "@/components/ui/Button";
import { useAppTranslations } from "@/features/i18n/LocaleProvider";
import type { LeadNextActivityBucket } from "../schemas";
import { AddLeadButton } from "./AddLeadButton";
import type { LeadColumn } from "./columns";
import { LeadFilters, type OwnerFilter } from "./LeadFilters";
import styles from "./leadsActionBar.module.css";
import { POP_ITEM, PopMenu } from "./PopMenu";

type Filter = "inbox" | "archived";

export interface LeadsActionBarProps {
  filter: Filter;
  onFilter: (f: Filter) => void;
  count: number | null;
  baseCurrency?: string;
  // Gates the "Import leads" link in the add-lead menu (data.import permission).
  canImport: boolean;
  onCreated: () => void;
  // Filter state (all server-side; owner filtering is always by id, see LeadFilters).
  labelKeys: string[];
  onLabelKeys: (keys: string[]) => void;
  nextActivity: LeadNextActivityBucket | null;
  onNextActivity: (b: LeadNextActivityBucket | null) => void;
  owner: OwnerFilter;
  // Column show/hide + drag-reorder.
  catalog: readonly LeadColumn[];
  order: readonly string[];
  visibleKeys: ReadonlySet<string>;
  onToggleColumn: (key: string) => void;
  onReorderColumn: (from: string, to: string) => void;
  // Export the current filtered/sorted rows to CSV (client-side).
  onExport: () => void;
  exportDisabled?: boolean;
  // Inline ad-hoc condition builder, rendered alongside the fixed-chip LeadFilters (additive).
  filterBuilder?: React.ReactNode;
}

function ScopeButton({
  active,
  label,
  onClick,
}: {
  active: boolean;
  label: string;
  onClick: () => void;
}): React.ReactNode {
  return (
    <Button
      variant="ghost"
      size="sm"
      static
      aria-pressed={active}
      onClick={onClick}
      className="px-3 text-muted-foreground hover:text-foreground aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-xs max-sm:h-11"
    >
      {label}
    </Button>
  );
}

export function LeadsActionBar(props: LeadsActionBarProps): React.ReactNode {
  const tLeads = useAppTranslations("leads");

  const { filter, onFilter, count } = props;
  return (
    <header className="mb-3 shrink-0">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 sm:mb-5">
        <div className="min-w-0">
          <h1 className="text-display font-semibold leading-tight tracking-tight text-foreground">
            {tLeads("leads")}
          </h1>
          <div className="mt-1 min-h-5 text-sm tabular-nums text-muted-foreground">
            {count !== null && tLeads("leadCount", { count })}
          </div>
        </div>
        <AddLeadButton
          baseCurrency={props.baseCurrency}
          canImport={props.canImport}
          onCreated={props.onCreated}
        />
      </div>
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="inline-flex gap-0.5 rounded-lg bg-muted p-0.5">
          <ScopeButton
            active={filter === "inbox"}
            label={tLeads("inbox")}
            onClick={() => onFilter("inbox")}
          />
          <ScopeButton
            active={filter === "archived"}
            label={tLeads("archiveView")}
            onClick={() => onFilter("archived")}
          />
        </div>
        <div
          className={`${styles.controls} flex min-w-0 flex-wrap items-center gap-1.5 max-sm:basis-full`}
        >
          {props.filterBuilder}
          <LeadFilters
            labelKeys={props.labelKeys}
            onLabelKeys={props.onLabelKeys}
            nextActivity={props.nextActivity}
            onNextActivity={props.onNextActivity}
            owner={props.owner}
          />
          <ColumnsMenu
            catalog={props.catalog}
            order={props.order}
            visibleKeys={props.visibleKeys}
            onToggle={props.onToggleColumn}
            onReorder={props.onReorderColumn}
          />
          <PopMenu
            triggerLabel={tLeads("moreActions")}
            triggerClassName="rounded-md border p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground"
            align="right"
            trigger={<Ellipsis aria-hidden="true" className="h-4 w-4" />}
          >
            {(close) => (
              <button
                type="button"
                role="menuitem"
                disabled={props.exportDisabled}
                className={POP_ITEM}
                onClick={() => {
                  close();
                  props.onExport();
                }}
              >
                {tLeads("exportLeads")}
              </button>
            )}
          </PopMenu>
        </div>
      </div>
    </header>
  );
}
