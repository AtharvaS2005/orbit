import { Check, Cpu, ImagePlus, Loader2, RotateCcw, Send, ShieldAlert, ShieldCheck, Sparkles, Square, X } from "lucide-react";
import { Fragment, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { activityKey } from "../db/types";
import {
  chooseModels,
  llmStatus,
  readImage,
  runTurn,
  saveModel,
  type ChatMessage,
  type LlmStatus,
  type Step,
} from "../lib/assistant";
import { cleanInput, LIMITS } from "../lib/guards";
import { useWorkspace, type Workspace } from "../lib/workspace";

type Item =
  | { id: number; kind: "user"; text: string; image?: string }
  | { id: number; kind: "assistant"; text: string }
  | { id: number; kind: "step"; step: Step }
  | { id: number; kind: "confirm"; text: string; warnings: string[]; state: "pending" | "yes" | "no"; resolve?: (ok: boolean) => void }
  | { id: number; kind: "error"; text: string };

/** Item without its id (distributes over the union). */
type NewItem = Item extends infer T ? (T extends Item ? Omit<T, "id"> : never) : never;

const SUGGESTIONS = ["What should I work on today?", "How am I doing on my projects?", "What did I do this week?", "Is anything blocked or behind?"];
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
let nextId = 1;

/** Slide-in chat panel backed by a local model (Ollama). Toggle with the button or Ctrl+J. */
export function Assistant() {
  const ws = useWorkspace();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<LlmStatus | null>(null);
  const [model, setModel] = useState("");
  const [vision, setVision] = useState("");
  const [items, setItems] = useState<Item[]>([]);
  const [input, setInput] = useState("");
  const [image, setImage] = useState<{ data: string; url: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const history = useRef<ChatMessage[]>([]);
  const signal = useRef({ cancelled: false });
  const scroller = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const filePick = useRef<HTMLInputElement>(null);

  const add = useCallback((item: NewItem) => {
    const withId = { ...item, id: nextId++ } as Item;
    setItems((xs) => [...xs, withId]);
    return withId.id;
  }, []);

  const refreshStatus = useCallback(async () => {
    const s = await llmStatus();
    setStatus(s);
    if (s.running) {
      const m = await chooseModels(s);
      setModel(m.chat);
      setVision(m.vision);
    }
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "j") {
        e.preventDefault();
        setOpen((o) => !o);
      } else if (e.key === "Escape" && open && !busy) setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, busy]);

  useEffect(() => {
    if (!open) return;
    void refreshStatus();
    setTimeout(() => field.current?.focus(), 60);
  }, [open, refreshStatus]);

  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" });
  }, [items, busy]);

  const attach = (file: File | null | undefined) => {
    if (!file || !file.type.startsWith("image/")) return;
    if (file.size > MAX_IMAGE_BYTES) return add({ kind: "error", text: "That image is over 8 MB. Try a smaller screenshot." });
    const reader = new FileReader();
    reader.onload = () => {
      const url = String(reader.result);
      setImage({ url, data: url.slice(url.indexOf(",") + 1) });
    };
    reader.readAsDataURL(file);
  };

  const send = async (text: string) => {
    const q = cleanInput(text);
    if ((!q && !image) || busy || !model) return;
    const img = image;
    setInput("");
    setImage(null);
    add({ kind: "user", text: q, image: img?.url });
    signal.current = { cancelled: false };
    try {
      let content = q || "Here's an image. What's useful in it for my plan?";
      if (img) {
        if (!vision) throw new Error("No vision model is installed. Run: ollama pull qwen2.5vl:7b");
        setBusy(`Reading the image with ${vision}…`);
        const seen = await readImage(img.data, vision);
        add({ kind: "step", step: { kind: "vision", label: `Read the image with ${vision}` } });
        content += `\n\n[Attached image, transcribed by the vision model:]\n${seen}`;
      }
      history.current.push({ role: "user", content });
      const before = history.current.length;
      setBusy(`Thinking with ${model}…`);
      await runTurn(history.current, {
        model,
        visionModel: vision,
        ctx: { navigate },
        signal: signal.current,
        onStep: (step) => add({ kind: "step", step }),
        confirm: (t, warnings) =>
          new Promise<boolean>((resolve) => {
            setBusy("Waiting for your OK…");
            add({ kind: "confirm", text: t, warnings, state: "pending", resolve });
          }).finally(() => setBusy(`Thinking with ${model}…`)),
      });
      if (signal.current.cancelled) return;
      const replies = history.current.slice(before).filter((m) => m.role === "assistant" && m.content.trim());
      if (replies.length) add({ kind: "assistant", text: replies[replies.length - 1].content });
      else add({ kind: "assistant", text: "Done." });
    } catch (e) {
      add({ kind: "error", text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(null);
    }
  };

  const decide = (id: number, ok: boolean) =>
    setItems((xs) =>
      xs.map((x) => {
        if (x.id !== id || x.kind !== "confirm" || x.state !== "pending") return x;
        x.resolve?.(ok);
        return { ...x, state: ok ? "yes" : "no", resolve: undefined };
      }),
    );

  const stop = () => {
    signal.current.cancelled = true;
    setItems((xs) => xs.map((x) => (x.kind === "confirm" && x.state === "pending" ? (x.resolve?.(false), { ...x, state: "no" }) : x)));
    setBusy(null);
    add({ kind: "error", text: "Stopped." });
  };

  const reset = () => {
    if (busy) stop();
    history.current = [];
    setItems([]);
  };

  const toolModels = status?.models.filter((m) => m.capabilities.includes("tools")) ?? [];

  return (
    <>
      {!open && (
        <button className="asst-fab" onClick={() => setOpen(true)} title="Assistant (Ctrl+J)" aria-label="Open assistant">
          <Sparkles size={20} />
        </button>
      )}
      <aside className={`asst-panel${open ? " is-open" : ""}`} aria-hidden={!open}>
        <header className="asst-head">
          <div className="asst-title">
            <span className="asst-orb">
              <Sparkles size={15} />
            </span>
            <div>
              <b>Assistant</b>
              <span className="faint">runs on this PC</span>
            </div>
          </div>
          <button className="icon-btn" onClick={reset} title="New chat">
            <RotateCcw size={16} />
          </button>
          <button className="icon-btn" onClick={() => setOpen(false)} title="Close (Esc)">
            <X size={17} />
          </button>
        </header>

        <div className="asst-model">
          <Cpu size={14} />
          {status === null ? (
            <span className="faint">Checking Ollama…</span>
          ) : !status.running ? (
            <span className="asst-warn">
              Ollama isn't running. Start the Ollama app, then{" "}
              <button className="linkish" onClick={() => void refreshStatus()}>
                retry
              </button>
              .
            </span>
          ) : toolModels.length === 0 ? (
            <span className="asst-warn">No installed model supports tools. Run: ollama pull qwen3:8b</span>
          ) : (
            <>
              <select
                value={model}
                onChange={(e) => {
                  setModel(e.target.value);
                  void saveModel("chat", e.target.value);
                }}
                title="Chat model"
              >
                {toolModels.map((m) => (
                  <option key={m.name} value={m.name}>
                    {m.name}
                  </option>
                ))}
              </select>
              {vision && (
                <span className="faint" title="Reads attached images">
                  + {vision} for images
                </span>
              )}
            </>
          )}
        </div>

        <div className="asst-body" ref={scroller}>
          {items.length === 0 && (
            <div className="asst-empty">
              <div className="asst-empty-orb">
                <Sparkles size={22} />
              </div>
              <h3>Ask about your plan</h3>
              <p>It reads your projects, activities and work log, can log work for you, and reads screenshots or photos of a syllabus. Nothing leaves this PC.</p>
              <div className="asst-suggest">
                {SUGGESTIONS.map((s) => (
                  <button key={s} onClick={() => void send(s)} disabled={!model || !!busy}>
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}
          {items.map((it) => {
            if (it.kind === "user")
              return (
                <div key={it.id} className="asst-msg is-user">
                  {it.image && <img src={it.image} alt="Attached" />}
                  {it.text && <div>{it.text}</div>}
                </div>
              );
            if (it.kind === "assistant")
              return (
                <div key={it.id} className="asst-msg is-bot">
                  <Rich text={it.text} ws={ws} />
                </div>
              );
            if (it.kind === "step")
              return (
                <div
                  key={it.id}
                  className={`asst-step${it.step.kind === "guard" ? " is-guard" : it.step.kind === "tool" && !it.step.ok ? " is-bad" : ""}`}
                  title={it.step.kind === "tool" ? it.step.detail : undefined}
                >
                  {it.step.kind === "guard" ? <ShieldAlert size={12} /> : it.step.kind === "tool" && !it.step.ok ? <X size={12} /> : <Check size={12} />}
                  {it.step.label}
                  {it.step.kind === "tool" && it.step.detail ? <span className="faint"> · {it.step.detail}</span> : null}
                </div>
              );
            if (it.kind === "confirm")
              return (
                <div key={it.id} className={`asst-confirm is-${it.state}`}>
                  <div className="asst-confirm-label">
                    <ShieldCheck size={13} /> Needs your OK
                  </div>
                  <div className="asst-confirm-text">{it.text}</div>
                  {it.warnings.length > 0 && (
                    <ul className="asst-confirm-warn">
                      {it.warnings.map((w) => (
                        <li key={w}>{w}</li>
                      ))}
                    </ul>
                  )}
                  {it.state === "pending" ? (
                    <div className="asst-confirm-actions">
                      <button className="btn primary sm" onClick={() => decide(it.id, true)}>
                        Confirm
                      </button>
                      <button className="btn sm" onClick={() => decide(it.id, false)}>
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <div className="asst-confirm-state">{it.state === "yes" ? "Confirmed" : "Cancelled"}</div>
                  )}
                </div>
              );
            return (
              <div key={it.id} className="asst-error">
                {it.text}
              </div>
            );
          })}
          {busy && (
            <div className="asst-busy">
              <Loader2 size={14} className="spin" /> {busy}
            </div>
          )}
        </div>

        <form
          className="asst-input"
          onSubmit={(e) => {
            e.preventDefault();
            void send(input);
          }}
        >
          {image && (
            <div className="asst-attach">
              <img src={image.url} alt="Attachment" />
              <button type="button" className="icon-btn" onClick={() => setImage(null)} title="Remove image">
                <X size={14} />
              </button>
            </div>
          )}
          <div className="asst-row">
            <button
              type="button"
              className="icon-btn"
              onClick={() => filePick.current?.click()}
              disabled={!vision || !!busy}
              title={vision ? `Attach an image (read by ${vision}); you can also paste one` : "Install a vision model to attach images"}
            >
              <ImagePlus size={18} />
            </button>
            <input ref={filePick} type="file" accept="image/*" hidden onChange={(e) => (attach(e.target.files?.[0]), (e.target.value = ""))} />
            <textarea
              ref={field}
              rows={1}
              value={input}
              maxLength={LIMITS.maxInput}
              placeholder={model ? "Ask, or say “log 2h on AML-3, finished”" : "Waiting for a local model…"}
              onChange={(e) => setInput(e.target.value)}
              onPaste={(e) => {
                const file = [...e.clipboardData.items].find((i) => i.type.startsWith("image/"))?.getAsFile();
                if (file && vision) {
                  e.preventDefault();
                  attach(file);
                }
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void send(input);
                }
              }}
            />
            {busy ? (
              <button type="button" className="icon-btn asst-send" onClick={stop} title="Stop">
                <Square size={15} />
              </button>
            ) : (
              <button type="submit" className="icon-btn asst-send" disabled={!model || (!input.trim() && !image)} title="Send (Enter)">
                <Send size={16} />
              </button>
            )}
          </div>
        </form>
      </aside>
    </>
  );
}

/** Minimal, safe formatting: paragraphs, "- " bullets, **bold**, `code`, and activity keys as links. */
function Rich({ text, ws }: { text: string; ws?: Workspace }) {
  const lines = text.replace(/\r/g, "").split("\n");
  const blocks: ReactNode[] = [];
  let list: string[] = [];
  const flush = () => {
    if (list.length) blocks.push(<ul key={`u${blocks.length}`}>{list.map((l, i) => <li key={i}>{inline(l, ws)}</li>)}</ul>);
    list = [];
  };
  for (const raw of lines) {
    const line = raw.trimEnd();
    const bullet = line.match(/^\s*(?:[-*•]|\d+[.)])\s+(.*)$/);
    if (bullet) list.push(bullet[1]);
    else {
      flush();
      if (line.trim()) blocks.push(<p key={`p${blocks.length}`}>{inline(line.replace(/^#+\s*/, ""), ws)}</p>);
    }
  }
  flush();
  return <>{blocks}</>;
}

function inline(s: string, ws?: Workspace): ReactNode {
  const parts = s.split(/(\*\*[^*]+\*\*|`[^`]+`|\b[A-Z][A-Z0-9]{0,9}-\d+\b)/g);
  return parts.map((p, i) => {
    if (!p) return null;
    if (p.startsWith("**") && p.endsWith("**")) return <b key={i}>{p.slice(2, -2)}</b>;
    if (p.startsWith("`") && p.endsWith("`")) return <code key={i}>{p.slice(1, -1)}</code>;
    const a = ws?.activities.find((x) => activityKey(x) === p);
    if (a)
      return (
        <Link key={i} to={`/activities/${a.id}`} className="asst-key" style={{ ["--pc" as string]: a.project_color }}>
          {p}
        </Link>
      );
    return <Fragment key={i}>{p}</Fragment>;
  });
}
