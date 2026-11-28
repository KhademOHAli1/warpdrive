import { MessageSquare, X } from "lucide-react";
import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Textarea } from "@/components/ui/Textarea";
import type { WorkflowV2Definition } from "@/features/blocks/contracts";
import { useSharedBlocksMessages } from "@/features/blocks/sharedBlocksMessages";
import { proposeRaptorEdit, raptorExamplePrompt } from "../raptor/authoring";
import styles from "./RaptorPanel.module.css";

type Message = { id: number; speaker: "You" | "Raptor"; text: string };
type Proposal = {
  base: WorkflowV2Definition;
  definition: WorkflowV2Definition;
  focusId?: string;
};

export function RaptorPanel({
  definition,
  disabled,
  dirty,
  onApply,
}: {
  definition: WorkflowV2Definition;
  disabled: boolean;
  dirty: boolean;
  onApply: (definition: WorkflowV2Definition, focusId?: string) => void;
}) {
  const { save } = useSharedBlocksMessages();
  const id = useId();
  const launch = useRef<HTMLButtonElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const transcript = useRef<HTMLDivElement>(null);
  const preview = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [prompt, setPrompt] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [proposal, setProposal] = useState<Proposal>();
  const [applied, setApplied] = useState(false);
  const stale = proposal !== undefined && proposal.base !== definition;

  useEffect(() => {
    if (open) {
      const firstControl = composer.current?.disabled === true ? close.current : composer.current;
      firstControl?.focus();
    }
  }, [open]);

  useEffect(() => {
    if (open && messages.length > 0 && transcript.current) {
      transcript.current.scrollTop = transcript.current.scrollHeight;
    }
  }, [messages, open]);

  useEffect(() => {
    if (proposal) preview.current?.focus();
  }, [proposal]);

  function closePanel() {
    setOpen(false);
    launch.current?.focus();
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = prompt.trim();
    if (disabled || text === "") return;
    const working = proposal !== undefined && !stale ? proposal.definition : definition;
    const result = proposeRaptorEdit(working, text);
    setMessages((current) => [
      ...current,
      { id: current.length, speaker: "You", text },
      { id: current.length + 1, speaker: "Raptor", text: result.message },
    ]);
    setPrompt("");
    setApplied(false);
    if (result.definition !== undefined) {
      setProposal({ base: definition, definition: result.definition, focusId: result.focusId });
    }
    composer.current?.focus();
  }

  function previewOnCanvas() {
    if (disabled || stale || proposal === undefined) return;
    onApply(proposal.definition, proposal.focusId);
    setProposal(undefined);
    setApplied(true);
    composer.current?.focus();
  }

  return (
    <div className={styles.root}>
      <Button
        ref={launch}
        className={styles.launch}
        aria-expanded={open}
        aria-controls={id}
        onClick={() => (open ? closePanel() : setOpen(true))}
      >
        <MessageSquare size={16} aria-hidden />
        Raptor
      </Button>
      <section
        id={id}
        hidden={!open}
        aria-labelledby={`${id}-title`}
        className={styles.panel}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            closePanel();
          }
        }}
      >
        <header className={styles.header}>
          <div>
            <h2 id={`${id}-title`}>Raptor</h2>
            <p>Local prototype for synthetic workflows</p>
          </div>
          <Button
            ref={close}
            size="icon"
            variant="ghost"
            aria-label="Close Raptor"
            onClick={closePanel}
          >
            <X size={16} aria-hidden />
          </Button>
        </header>
        <div
          ref={transcript}
          className={styles.transcript}
          role="log"
          aria-label="Raptor conversation"
        >
          {messages.length === 0 ? (
            <div className={styles.start}>
              <Button
                variant="outline"
                size="sm"
                disabled={disabled}
                onClick={() => {
                  setPrompt(raptorExamplePrompt);
                  composer.current?.focus();
                }}
              >
                Use website enquiry example
              </Button>
              <p>Follow up with “Add a 10-minute wait before creating the lead.”</p>
            </div>
          ) : (
            <ol className={styles.messages}>
              {messages.map((message) => (
                <li key={message.id} data-speaker={message.speaker} className={styles.message}>
                  <strong>{message.speaker}</strong>
                  <p>{message.text}</p>
                </li>
              ))}
            </ol>
          )}
        </div>
        <div className={styles.review} role="status">
          {stale ? (
            <p>
              The workflow changed on the canvas. Send your request again to refresh the proposal.
            </p>
          ) : applied && dirty ? (
            <p>
              Previewed on the canvas. Choose <strong>{save}</strong> in the toolbar to keep it for
              review.
            </p>
          ) : null}
        </div>
        {proposal !== undefined && !stale && (
          <div className={styles.proposal}>
            <Button
              ref={preview}
              size="sm"
              variant="outline"
              disabled={disabled}
              onClick={previewOnCanvas}
            >
              Preview on canvas
            </Button>
          </div>
        )}
        <form className={styles.form} onSubmit={submit}>
          <label htmlFor={`${id}-input`}>Describe a workflow or change</label>
          <Textarea
            ref={composer}
            id={`${id}-input`}
            className={styles.prompt}
            dir="auto"
            rows={2}
            maxLength={1000}
            value={prompt}
            disabled={disabled}
            onChange={(event) => setPrompt(event.target.value)}
          />
          <Button type="submit" size="sm" disabled={disabled || prompt.trim() === ""}>
            Send
          </Button>
        </form>
      </section>
    </div>
  );
}
