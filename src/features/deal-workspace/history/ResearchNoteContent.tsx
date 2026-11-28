"use client";

import { ChevronDown, ShieldAlert } from "lucide-react";
import type React from "react";
import { LinkifiedText } from "@/features/collaboration/LinkifiedText";
import { useAppTranslations } from "@/features/i18n/LocaleProvider";
import type { ResearchNote } from "./researchNote";

const STANDARD_OUTREACH = "review required; public contact information is not consent.";

export function ResearchNoteSummary({ note }: { note: ResearchNote }): React.ReactNode {
  const t = useAppTranslations("sales");
  const [, score, tier] = note.score?.match(/^(\d{1,3}) \/ ([A-Z])$/) ?? [];

  return (
    <div className="min-w-0 space-y-2">
      <h3 className="text-xs font-semibold text-muted-foreground">
        {t("researchNote.application")}
      </h3>
      <p dir="auto" className="max-w-[62ch] wrap-anywhere text-base leading-snug font-medium">
        <LinkifiedText text={note.application} />
      </p>
      {(note.location !== undefined || note.score !== undefined) && (
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs leading-relaxed text-muted-foreground">
          {note.location !== undefined && (
            <li dir="auto" className="wrap-anywhere">
              {note.location}
            </li>
          )}
          {note.score !== undefined && (
            <li className="wrap-anywhere">
              {score !== undefined && tier !== undefined ? (
                t("researchNote.scoreAndTier", {
                  score: Number(score),
                  tier,
                })
              ) : (
                <>
                  {t("researchNote.score")} <bdi>{note.score}</bdi>
                </>
              )}
            </li>
          )}
        </ul>
      )}
      {note.outreach !== undefined && (
        <p className="flex w-fit max-w-full items-start gap-1.5 rounded-md bg-attention px-2 py-1 text-xs leading-normal text-attention-foreground">
          <ShieldAlert aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
          <bdi className="wrap-anywhere">
            {note.outreach === STANDARD_OUTREACH ? t("researchNote.outreachReview") : note.outreach}
          </bdi>
        </p>
      )}
    </div>
  );
}

export function ResearchNoteDetails({ note }: { note: ResearchNote }): React.ReactNode {
  const t = useAppTranslations("sales");

  return (
    <details className="group/research mt-3 border-t border-border pt-1">
      <summary className="flex min-h-8 w-fit cursor-pointer list-none items-center gap-1.5 rounded-sm pe-2 text-xs font-semibold text-foreground hover:text-link focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none [&::-webkit-details-marker]:hidden">
        <ChevronDown
          aria-hidden="true"
          className="size-3.5 -rotate-90 text-muted-foreground group-open/research:rotate-0 motion-safe:transition-transform rtl:rotate-90"
        />
        {t("researchNote.details")}
      </summary>
      <div className="max-w-[76ch] space-y-4 pb-3 text-sm">
        {(note.outreach !== undefined || note.buyingSignal !== undefined) && (
          <dl className="space-y-2 pt-2">
            {note.outreach !== undefined && (
              <div>
                <dt className="text-xs font-medium text-muted-foreground">
                  {t("researchNote.outreach")}
                </dt>
                <dd dir="auto" className="wrap-anywhere">
                  {note.outreach}
                </dd>
              </div>
            )}
            {note.buyingSignal !== undefined && (
              <div>
                <dt className="text-xs font-medium text-muted-foreground">
                  {t("researchNote.buyingSignal")}
                </dt>
                <dd dir="auto" className="wrap-anywhere">
                  {note.buyingSignal}
                </dd>
              </div>
            )}
          </dl>
        )}
        {note.groups.map(({ key, entries }) => (
          <section key={key} className="space-y-2 border-t border-border pt-3">
            <h4 className="text-sm font-semibold">{t(`researchNote.groups.${key}`)}</h4>
            <ul className="space-y-2">
              {entries.map(({ label, value }, index) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: Parsed entries are read-only and can repeat.
                <li key={index} className="wrap-anywhere">
                  {label !== undefined && (
                    <span dir="auto" className="block text-xs font-medium text-muted-foreground">
                      {label}
                    </span>
                  )}
                  <p dir="auto" className="whitespace-pre-wrap">
                    <LinkifiedText text={value} />
                  </p>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </details>
  );
}
