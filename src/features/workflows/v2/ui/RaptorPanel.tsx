import { ArrowDown, Check, CircleAlert } from "lucide-react";
import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Textarea } from "@/components/ui/Textarea";
import type { WorkflowV2Definition } from "@/features/blocks/contracts";
import { useSharedBlocksMessages } from "@/features/blocks/sharedBlocksMessages";
import { raptorExamplePrompt } from "../raptor/authoring";
import type { RaptorAuthoringMode } from "../raptor/availability";
import {
  RAPTOR_HISTORY_LIMIT,
  RAPTOR_MESSAGE_LIMIT,
  type RaptorChatMessage,
  type RaptorTurnRequest,
  type RaptorTurnResult,
} from "../raptor/chatContract";
import { RaptorCopyReply } from "./RaptorCopyReply";
import styles from "./RaptorPanel.module.css";
import { useRaptorTranscript } from "./useRaptorTranscript";

const suggestedPrompts = [
  { label: "Use website enquiry example", prompt: raptorExamplePrompt },
  { label: "Start manually and wait 5 minutes", prompt: "Start manually and wait 5 minutes." },
];

type Reply = {
  message: string;
  mode: RaptorTurnResult["mode"];
  tools: (NonNullable<RaptorTurnResult["tools"]>[number] & { id: number })[];
};

type SubmittedPrompt = { id: number; text: string };
type Turn = SubmittedPrompt & { reply: Reply };
type Proposal = {
  base: WorkflowV2Definition;
  definition: WorkflowV2Definition;
  focusId?: string;
};

export function RaptorPanel({
  definition,
  disabled,
  dirty,
  open,
  mode,
  onApply,
  onSend,
  onClose,
}: {
  definition: WorkflowV2Definition;
  disabled: boolean;
  dirty: boolean;
  open: boolean;
  mode: Exclude<RaptorAuthoringMode, "disabled">;
  onApply: (definition: WorkflowV2Definition, focusId?: string) => void;
  onSend: (request: RaptorTurnRequest, signal: AbortSignal) => Promise<RaptorTurnResult>;
  onClose?: () => void;
}) {
  const { save } = useSharedBlocksMessages();
  const inputId = useId();
  const composer = useRef<HTMLTextAreaElement>(null);
  const transcriptViewport = useRef<HTMLDivElement>(null);
  const transcriptContent = useRef<HTMLDivElement>(null);
  const transcript = useRaptorTranscript(open, transcriptViewport, transcriptContent);
  const activeRequest = useRef<AbortController | null>(null);
  const turnId = useRef(0);
  const composing = useRef(false);
  const [prompt, setPrompt] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [pending, setPending] = useState<SubmittedPrompt>();
  const [proposal, setProposal] = useState<Proposal>();
  const [applied, setApplied] = useState(false);
  const [error, setError] = useState(false);
  const stale = proposal !== undefined && proposal.base !== definition;
  const conversation = pending === undefined ? turns : [...turns, { ...pending, reply: null }];

  useEffect(() => {
    if (open) composer.current?.focus({ preventScroll: true });
  }, [open]);

  useEffect(() => {
    return () => {
      const request = activeRequest.current;
      activeRequest.current = null;
      request?.abort();
    };
  }, []);

  function stop() {
    const request = activeRequest.current;
    if (request === null || pending === undefined) return;
    activeRequest.current = null;
    request.abort();
    setPending(undefined);
    setPrompt((current) => current || pending.text);
    composer.current?.focus();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = prompt.trim();
    if (disabled || activeRequest.current !== null || text === "") return;

    const controller = new AbortController();
    const submitted = { id: turnId.current++, text };
    const working = proposal !== undefined && !stale ? proposal.definition : definition;
    const messages = turns
      .slice(-Math.floor((RAPTOR_HISTORY_LIMIT - 1) / 2))
      .flatMap<RaptorChatMessage>((turn) => [
        { role: "user", text: turn.text },
        { role: "assistant", text: turn.reply.message.slice(0, RAPTOR_MESSAGE_LIMIT) },
      ]);
    messages.push({ role: "user", text });
    activeRequest.current = controller;
    transcript.followNextMessage();
    setPending(submitted);
    setPrompt("");
    setError(false);
    composer.current?.focus();

    try {
      const result = await onSend({ messages, definition: working }, controller.signal);
      if (activeRequest.current !== controller) return;
      setTurns((current) => [
        ...current,
        {
          ...submitted,
          reply: {
            message: result.message,
            mode: result.mode,
            tools: result.tools?.map((tool, id) => ({ ...tool, id })) ?? [],
          },
        },
      ]);
      if (result.definition !== undefined) {
        setProposal({
          base: definition,
          definition: result.definition,
          focusId: result.focusId,
        });
      }
    } catch {
      if (activeRequest.current !== controller) return;
      setError(true);
      setPrompt((current) => current || text);
    } finally {
      if (activeRequest.current === controller) {
        activeRequest.current = null;
        setPending(undefined);
      }
    }
  }

  function previewOnCanvas() {
    if (disabled || stale || proposal === undefined || activeRequest.current !== null) return;
    composer.current?.focus();
    onApply(proposal.definition, proposal.focusId);
    setProposal(undefined);
    setApplied(true);
  }

  return (
    <section
      className={styles.panel}
      hidden={!open}
      aria-label="Raptor conversation panel"
      onKeyDown={(event) => {
        if (
          event.key === "Escape" &&
          onClose &&
          !composing.current &&
          !event.nativeEvent.isComposing &&
          event.nativeEvent.keyCode !== 229
        ) {
          event.preventDefault();
          event.stopPropagation();
          onClose();
        }
      }}
    >
      <div className={styles.transcriptFrame}>
        <div
          ref={transcriptViewport}
          className={styles.transcript}
          role="log"
          aria-label="Raptor conversation"
          // biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard users can scroll the conversation
          tabIndex={0}
          onScroll={(event) => transcript.readPosition(event.currentTarget)}
        >
          <div ref={transcriptContent} className={styles.transcriptContent}>
            {conversation.length === 0 ? (
              <div className={styles.empty}>
                <p>What workflow would you like to build?</p>
                <p className={styles.modelHint}>
                  {mode === "model"
                    ? "Raptor uses the workspace’s configured workflow model when available."
                    : "Start from an example, or ask Raptor to rename a step or change a wait."}
                </p>
                <div className={styles.suggestions}>
                  {suggestedPrompts.map(({ label, prompt: suggestion }) => (
                    <Button
                      key={label}
                      variant="outline"
                      size="sm"
                      disabled={disabled}
                      onClick={() => {
                        setPrompt(suggestion);
                        composer.current?.focus();
                      }}
                    >
                      {label}
                    </Button>
                  ))}
                </div>
              </div>
            ) : (
              <ol className={styles.turns}>
                {conversation.map(({ id, text, reply }) => (
                  <li key={id} className={styles.turn}>
                    <div className={styles.userMessage}>
                      <span className="sr-only">You</span>
                      <p dir="auto">{text}</p>
                    </div>
                    {reply === null ? (
                      <p className={styles.processing}>Working on your workflow…</p>
                    ) : (
                      <div className={styles.assistantMessage}>
                        <div className={styles.speaker}>
                          <strong>Raptor</strong>
                          {reply.mode === "local" && <span>Local mode</span>}
                          <RaptorCopyReply text={reply.message} />
                        </div>
                        {reply.tools.length > 0 && (
                          <ul className={styles.tools} aria-label="Tool activity">
                            {reply.tools.map((tool) => (
                              <li key={tool.id} data-state={tool.state}>
                                {tool.state === "completed" ? (
                                  <Check size={14} aria-hidden />
                                ) : (
                                  <CircleAlert size={14} aria-hidden />
                                )}
                                <span dir="auto">
                                  <span className="sr-only">
                                    {tool.state === "failed" ? "Failed. " : "Completed. "}
                                  </span>
                                  {tool.label}
                                </span>
                              </li>
                            ))}
                          </ul>
                        )}
                        <p dir="auto">{reply.message}</p>
                      </div>
                    )}
                  </li>
                ))}
              </ol>
            )}
          </div>
        </div>
        {transcript.showJump && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className={styles.jump}
            onClick={() => transcript.followLatest(true)}
          >
            <ArrowDown size={14} aria-hidden />
            Jump to latest
          </Button>
        )}
      </div>
      {error && (
        <p className={styles.error} role="alert">
          Raptor could not respond. Send your request again to retry.
        </p>
      )}
      <div className={styles.reviewStatus} role="status">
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
          <span>Workflow proposal</span>
          <Button
            size="sm"
            variant="outline"
            disabled={disabled || pending !== undefined}
            onClick={previewOnCanvas}
          >
            Preview on canvas
          </Button>
        </div>
      )}
      <form className={styles.form} onSubmit={(event) => void submit(event)}>
        <label htmlFor={inputId} className="sr-only">
          Describe a workflow or change
        </label>
        <div className={styles.composerSurface}>
          <Textarea
            ref={composer}
            id={inputId}
            className={styles.prompt}
            dir="auto"
            rows={2}
            maxLength={RAPTOR_MESSAGE_LIMIT}
            placeholder="Describe a workflow or change…"
            value={prompt}
            disabled={disabled}
            onChange={(event) => setPrompt(event.target.value)}
            onCompositionStart={() => {
              composing.current = true;
            }}
            onCompositionEnd={() => {
              composing.current = false;
            }}
            onKeyDown={(event) => {
              if (
                event.key === "Enter" &&
                !event.shiftKey &&
                !composing.current &&
                !event.nativeEvent.isComposing &&
                event.nativeEvent.keyCode !== 229
              ) {
                event.preventDefault();
                event.currentTarget.form?.requestSubmit();
              }
            }}
          />
          <div className={styles.controls}>
            <span>Enter to send. Shift+Enter for a new line.</span>
            {pending === undefined ? (
              <Button type="submit" size="sm" disabled={disabled || prompt.trim() === ""}>
                Send
              </Button>
            ) : (
              <Button variant="outline" size="sm" onClick={stop}>
                Stop
              </Button>
            )}
          </div>
        </div>
      </form>
    </section>
  );
}
