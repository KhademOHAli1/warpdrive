import { Check, Copy } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Tip } from "@/components/ui/Tooltip";
import styles from "./RaptorPanel.module.css";

export function RaptorCopyReply({ text }: { text: string }) {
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
        {status === "copied" ? "Copied" : status === "failed" ? "Select the reply to copy it." : ""}
      </span>
      <Tip label="Copy reply">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          static
          aria-label="Copy reply"
          className={`size-8 ${styles.copyButton}`}
          onClick={() => void copy()}
        >
          {status === "copied" ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}
        </Button>
      </Tip>
    </div>
  );
}
