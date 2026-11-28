"use client";
import type React from "react";
import { customFieldCellClass } from "@/components/data-table/CustomFieldCell";
import { SortableHeader } from "@/components/data-table/SortableHeader";
import { Checkbox } from "@/components/ui/Checkbox";
import { useAppTranslations } from "@/features/i18n/LocaleProvider";
import { type RecordPreview, useRecordPreview } from "@/features/navigation/recordPreviewStore";
import { cn } from "@/lib/utils";
import type { LeadRow } from "../leadRepo";
import type { LeadSortField } from "../schemas";
import type { LeadColumn } from "./columns";
import { LeadCell } from "./LeadCell";
import { SourceOriginInfo } from "./SourceOriginInfo";
import type { LeadSort } from "./useLeadSort";

const HEADER_CELL = "h-10 whitespace-nowrap px-3 text-start align-middle font-medium";
const BODY_CELL = "h-11 px-3 py-1.5 align-middle";
const CONTROL_FOCUS =
  "rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

// The fields the drawer skeleton paints instantly while the server detail streams: the lead title,
// with the linked person or org as the subtitle. Omit the subtitle (not set to undefined) when the
// lead has neither, so the optional stays absent under exactOptionalPropertyTypes.
function leadPreview(row: LeadRow): RecordPreview {
  const subtitle = row.personName ?? row.orgName;
  return subtitle !== null
    ? { id: row.id, title: row.title, subtitle }
    : { id: row.id, title: row.title };
}

export interface LeadsTableProps {
  rows: LeadRow[];
  columns: LeadColumn[];
  now: Date | null;
  currency: string;
  // What replaces the rows when there are none. The caller owns the wording: only it knows
  // whether the list is empty or merely filtered down to nothing.
  empty: React.ReactNode;
  sort: LeadSort;
  onSort: (field: LeadSortField) => void;
  // Selection.
  isSelected: (id: string) => boolean;
  allSelected: boolean;
  onToggleRow: (id: string) => void;
  onToggleAll: () => void;
  onOpen: (id: string) => void;
  renderRowActions: (row: LeadRow) => React.ReactNode;
}

export function LeadsTable({
  rows,
  columns,
  now,
  currency,
  empty,
  sort,
  onSort,
  isSelected,
  allSelected,
  onToggleRow,
  onToggleAll,
  onOpen,
  renderRowActions,
}: LeadsTableProps): React.ReactNode {
  const tLeads = useAppTranslations("leads");

  const setPreview = useRecordPreview((s) => s.setPreview);
  const colSpan = columns.length + 2;
  function openLead(row: LeadRow) {
    setPreview(leadPreview(row));
    onOpen(row.id);
  }

  return (
    <table className="w-full text-sm">
      <thead className="sticky top-0 z-10 bg-card text-xs text-foreground">
        <tr className="border-b border-border">
          <th scope="col" className={cn(HEADER_CELL, "w-10")}>
            <Checkbox
              label={tLeads("selectAllLeads")}
              checked={allSelected}
              onCheckedChange={onToggleAll}
            />
          </th>
          {columns.map((col) => {
            const sourceInfo =
              col.key === "sourceOrigin" ? <SourceOriginInfo key={col.key} /> : null;
            const numeric =
              col.customField?.type === "numeric" || col.customField?.type === "monetary";
            const headerClassName = cn(
              HEADER_CELL,
              col.key === "title" && "min-w-48",
              numeric && "text-end",
            );
            return col.sortField !== undefined ? (
              <SortableHeader
                key={col.key}
                field={col.sortField}
                label={col.header}
                sort={sort}
                onSort={onSort}
                className={headerClassName}
                buttonClassName={cn("inline-flex items-center hover:underline", CONTROL_FOCUS)}
                inactiveAriaSort={null}
                afterButton={sourceInfo}
              />
            ) : (
              <th key={col.key} scope="col" className={headerClassName}>
                {col.header}
                {sourceInfo}
              </th>
            );
          })}
          <th scope="col" className="w-12">
            <span className="sr-only">{tLeads("actions")}</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.length === 0 ? (
          <tr>
            <td colSpan={colSpan} className="px-3">
              {empty}
            </td>
          </tr>
        ) : (
          rows.map((row) => (
            <tr
              key={row.id}
              // Seed the preview on hover as well as click: opening a lead from its row-actions menu
              // (kebab "Open") navigates from LeadsInbox and never runs this onClick, but a mouse
              // user hovers the row first, so the preview is already captured by the time the menu
              // fires. Both handlers seed the same row, so the drawer paints the real name instantly
              // regardless of which open path is used. onClick still seeds for touch taps that skip
              // hover.
              onMouseEnter={() => setPreview(leadPreview(row))}
              onClick={() => openLead(row)}
              className="cursor-pointer border-t border-border/60 focus-within:bg-muted/50 hover:bg-muted/50"
            >
              <td className={BODY_CELL}>
                {/* Stop the row's open-detail onClick from firing when toggling selection. */}
                {/* biome-ignore lint/a11y/noStaticElementInteractions: wrapper only guards event bubbling */}
                {/* biome-ignore lint/a11y/useKeyWithClickEvents: keyboard toggling is handled by the Checkbox itself */}
                <span onClick={(e) => e.stopPropagation()}>
                  <Checkbox
                    label={tLeads("selectRecord", { name: row.title })}
                    checked={isSelected(row.id)}
                    onCheckedChange={() => onToggleRow(row.id)}
                  />
                </span>
              </td>
              {columns.map((col) => {
                const content = <LeadCell column={col} row={row} now={now} currency={currency} />;
                if (col.key === "title") {
                  return (
                    <th
                      key={col.key}
                      scope="row"
                      className={cn(BODY_CELL, "text-start font-normal")}
                    >
                      <button
                        type="button"
                        className={cn("block text-start hover:underline", CONTROL_FOCUS)}
                        onClick={(event) => {
                          event.stopPropagation();
                          openLead(row);
                        }}
                      >
                        {content}
                      </button>
                    </th>
                  );
                }
                return (
                  <td
                    key={col.key}
                    className={cn(
                      col.customField && customFieldCellClass(col.customField),
                      BODY_CELL,
                    )}
                  >
                    {content}
                  </td>
                );
              })}
              <td className={cn(BODY_CELL, "text-end")}>{renderRowActions(row)}</td>
            </tr>
          ))
        )}
      </tbody>
    </table>
  );
}
