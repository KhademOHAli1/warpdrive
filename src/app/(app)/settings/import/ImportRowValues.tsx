"use client";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import type { ImportRow } from "@/db/schema";
import { useLocalePreferences } from "@/features/i18n/LocaleProvider";
import { useSettingsMessages } from "@/features/identity/useSettingsMessages";
import { importDiagnosticField } from "@/features/import/diagnosticFormatter";
import type { ColumnChoice, WizardState } from "@/features/import/wizardState";
import { useFormatters } from "@/lib/useFormatters";
import type { CustomFieldDef } from "@/types/customFields";
import { upgradeMappedRow } from "@/types/import";

export type PreviewMapping = Pick<
  WizardState,
  "target" | "headers" | "columns" | "rowNoteFromUnmapped"
>;

function property(value: unknown, key: string): unknown {
  if (typeof value !== "object" || value === null || !Object.hasOwn(value, key)) return undefined;
  return (value as Record<string, unknown>)[key];
}

function interpretedValue(
  row: ImportRow,
  header: string,
  mapping: PreviewMapping,
  choice: ColumnChoice | undefined,
) {
  if ((row.raw[header] ?? "").trim() === "") return undefined;
  const values = upgradeMappedRow(row.mapped);
  if (choice === undefined || (choice.field === "" && choice.key === "")) {
    return mapping.rowNoteFromUnmapped ? values.note?.body : undefined;
  }
  const group = choice.entity === mapping.target ? values.primary : property(values, choice.entity);
  if (choice.isCustom) return property(property(group, "customFields"), choice.key);
  // Validation combines a mapped Due time and Due date into a single instant.
  if (choice.field === "dueTime") return property(group, "dueTime") ?? property(group, "dueAt");
  return choice.field.split(".").reduce<unknown>((value, key) => property(value, key), group);
}

function display(value: unknown, yes: string, no: string): string {
  if (value === undefined || value === null) return "—";
  if (Array.isArray(value)) return value.map((item) => display(item, yes, no)).join(", ") || "—";
  if (typeof value === "boolean") return value ? yes : no;
  if (typeof value === "string" || typeof value === "number") return String(value);
  const number = property(value, "e164");
  if (typeof number === "string") return number;
  const point = property(value, "value");
  if (typeof point === "string") return point;
  return JSON.stringify(value);
}

export function ImportRowValues({
  rows,
  mapping,
  defs,
}: {
  rows: readonly ImportRow[];
  mapping: PreviewMapping;
  defs?: readonly CustomFieldDef[];
}) {
  const [index, setIndex] = useState(0);
  const format = useFormatters();
  const preferences = useLocalePreferences();
  const L = useSettingsMessages();
  const J = L._extra.importJourney;
  const row = rows[Math.min(index, rows.length - 1)];
  if (!row) return null;
  const collectsUnmapped =
    mapping.rowNoteFromUnmapped && mapping.target !== "note" && mapping.target !== "activity";
  return (
    <section className="space-y-2" aria-label={J.previewValues}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-medium">
          {L._extra.importDiagnostics.row} {format.number(row.rowNumber)}
        </h2>
        {rows.length > 1 && (
          <div className="flex gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={index === 0}
              onClick={() => setIndex(index - 1)}
            >
              {J.previousRow}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={index >= rows.length - 1}
              onClick={() => setIndex(index + 1)}
            >
              {J.nextRow}
            </Button>
          </div>
        )}
      </div>
      <div className="overflow-x-auto rounded-md border">
        <table className="w-full text-start text-sm">
          <thead className="border-b bg-muted/30 text-muted-foreground">
            <tr>
              {[
                L.importer.column,
                L.importer.mapTo,
                J.csvValue,
                row.status === "invalid" ? J.beforeValidation : J.interpretedValue,
              ].map((label) => (
                <th key={label} scope="col" className="px-3 py-2 text-start">
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {mapping.headers.map((header) => {
              const choice = mapping.columns[header];
              const field =
                choice?.isCustom === true ? `customFields.${choice.key}` : choice?.field;
              const label =
                choice !== undefined && field !== undefined && field !== ""
                  ? importDiagnosticField(`${choice.entity}.${field}`, {
                      ...preferences,
                      target: mapping.target,
                      defs,
                    })
                  : collectsUnmapped && (row.raw[header] ?? "").trim() !== ""
                    ? L.importer.rowNote
                    : L.importer.unmapped;
              return (
                <tr key={header} className="border-t align-top">
                  <th scope="row" className="px-3 py-2 text-start font-medium">
                    <bdi>{header}</bdi>
                  </th>
                  <td className="px-3 py-2">{label}</td>
                  <td className="whitespace-pre-wrap px-3 py-2 [overflow-wrap:anywhere]">
                    <bdi>{row.raw[header] ?? ""}</bdi>
                  </td>
                  <td className="whitespace-pre-wrap px-3 py-2 [overflow-wrap:anywhere]">
                    <bdi>
                      {display(
                        interpretedValue(row, header, mapping, choice),
                        L.values.yes,
                        L.values.no,
                      )}
                    </bdi>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
