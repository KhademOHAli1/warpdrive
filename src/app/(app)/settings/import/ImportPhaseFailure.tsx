"use client";
import { Button } from "@/components/ui/Button";
import { useSettingsMessages } from "@/features/identity/useSettingsMessages";

// Validation failures can return to the same batch. Older failures without phase
// evidence can only start another upload.
export function ImportPhaseFailure({
  kind,
  onEdit,
  onKeepDraft,
  onStartOver,
}: {
  kind: "validation" | "unknown";
  onEdit?: () => void;
  onKeepDraft?: () => void;
  onStartOver?: () => void;
}) {
  const L = useSettingsMessages();
  const J = L._extra.importJourney;
  return (
    <section className="space-y-2">
      <p role="alert">{kind === "validation" ? J.validationStopped : J.unknownLegacyFailure}</p>
      <div className="flex flex-wrap gap-2">
        {onEdit && (
          <Button size="sm" type="button" onClick={onEdit}>
            {J.backToMapping}
          </Button>
        )}
        {onStartOver && (
          <Button size="sm" type="button" onClick={onStartOver}>
            {L.importer.startOver}
          </Button>
        )}
        {onKeepDraft && (
          <Button size="sm" type="button" variant="outline" onClick={onKeepDraft}>
            {J.keepDraftMapping}
          </Button>
        )}
      </div>
    </section>
  );
}
