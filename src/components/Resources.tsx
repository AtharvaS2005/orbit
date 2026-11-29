import { useState } from "react";
import { BookOpen, CirclePlay, ExternalLink, FileText, FolderGit2, Link2, NotebookText, Plus, X, type LucideIcon } from "lucide-react";
import { addResource, listResources, removeResource } from "../db/repo";
import type { ResourceKind } from "../db/types";
import { defaultTitle, guessKind, normalizeUrl, openExternal } from "../lib/links";
import { useData } from "../lib/useData";
import { useDialogs } from "./dialogs";

const KINDS: { kind: ResourceKind; label: string; icon: LucideIcon }[] = [
  { kind: "book", label: "Book / chapter", icon: BookOpen },
  { kind: "video", label: "Video", icon: CirclePlay },
  { kind: "repo", label: "Repo", icon: FolderGit2 },
  { kind: "notebook", label: "Notebook", icon: NotebookText },
  { kind: "paper", label: "Paper", icon: FileText },
  { kind: "link", label: "Link", icon: Link2 },
];
const ICON = Object.fromEntries(KINDS.map((k) => [k.kind, k.icon])) as Record<ResourceKind, LucideIcon>;

/** Links (chapters, videos, repos, notebooks, papers) attached to one activity. */
export function ResourcesPanel({ activityId }: { activityId: number }) {
  const { toast } = useDialogs();
  const { data: items = [] } = useData(() => listResources(activityId), [activityId]);
  const [adding, setAdding] = useState(false);
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState<ResourceKind | "auto">("auto");

  const parsed = normalizeUrl(url);
  const reset = () => {
    setUrl("");
    setTitle("");
    setKind("auto");
    setAdding(false);
  };
  const save = async () => {
    if (!parsed) return;
    await addResource(activityId, parsed, title.trim() || defaultTitle(parsed), kind === "auto" ? guessKind(parsed) : kind);
    reset();
  };
  const open = (u: string) => openExternal(u).catch(() => toast("Couldn't open the link"));

  return (
    <div className="panel">
      <div className="panel-head">
        <h3>Resources</h3>
        <div className="right">
          {!adding && (
            <button className="btn sm" onClick={() => setAdding(true)}>
              <Plus size={14} /> Add link
            </button>
          )}
        </div>
      </div>

      {items.length > 0 && (
        <ul className="resources">
          {items.map((r) => {
            const Icon = ICON[r.kind] ?? Link2;
            return (
              <li key={r.id}>
                <button className="res-open" onClick={() => open(r.url)} title={r.url}>
                  <Icon size={17} className="res-icon" />
                  <span className="res-text">
                    <span className="res-title">{r.title}</span>
                    <span className="res-host mono">{new URL(r.url).hostname.replace(/^www\./, "")}</span>
                  </span>
                  <ExternalLink size={14} className="res-go" />
                </button>
                <button className="btn ghost sm" title="Remove link" onClick={() => removeResource(r.id)}>
                  <X size={14} />
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {adding ? (
        <form
          className="panel-body form"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <input
            className="input"
            autoFocus
            placeholder="Paste a URL: chapter, video, repo, notebook…"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && reset()}
          />
          <div style={{ display: "flex", gap: 8 }}>
            <input
              className="input"
              style={{ flex: 1 }}
              placeholder={parsed ? defaultTitle(parsed) : "Title (optional)"}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
            <select className="input" style={{ width: 150 }} value={kind} onChange={(e) => setKind(e.target.value as ResourceKind | "auto")}>
              <option value="auto">{parsed ? `Auto: ${KINDS.find((k) => k.kind === guessKind(parsed))!.label}` : "Type: auto"}</option>
              {KINDS.map((k) => (
                <option key={k.kind} value={k.kind}>
                  {k.label}
                </option>
              ))}
            </select>
          </div>
          {url.trim() && !parsed && <div style={{ color: "var(--bad)", fontSize: 13 }}>That doesn't look like a web link.</div>}
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
            <button type="button" className="btn ghost sm" onClick={reset}>
              Cancel
            </button>
            <button type="submit" className="btn primary sm" disabled={!parsed}>
              Save link
            </button>
          </div>
        </form>
      ) : (
        items.length === 0 && (
          <div className="panel-body faint" style={{ fontSize: 13.5 }}>
            Attach the book chapter, video, repo or notebook for this activity, then open it from here in one click.
          </div>
        )
      )}
    </div>
  );
}
