import { Check, Copy } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Tip } from "@/components/ui/tooltip";
import { useAppTranslations } from "@/features/i18n/LocaleProvider";
import styles from "./RaptorPanel.module.css";

export function RaptorCopyReply({ text }: { text: string }) {
  const t = useAppTranslations("workflows.raptor");
  const [status, setStatus] = useState<"idle" | "copied" | "failed">("idle");

  useEffect(() => {
    if (status !== "copied") return;
    const timer = window.setTimeout(() => setStatus("idle"), 2_000);
    return () => window.clearTimeout(timer);
  }, [status]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setStatus("copied");
    } catch {
      setStatus("failed");
    }
  }

  return (
    <div className={styles.replyAction}>
      <span role="status">
        {status === "copied" ? t("copied") : status === "failed" ? t("copyFailed") : ""}
      </span>
      <Tip label={t("copy")}>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          static
          aria-label={t("copy")}
          className={`size-8 ${styles.copyButton}`}
          onClick={() => void copy()}
        >
          {status === "copied" ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}
        </Button>
      </Tip>
    </div>
  );
}
