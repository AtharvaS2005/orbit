import { useState } from "react";
import {
  BookOpen,
  CirclePlay,
  ExternalLink,
  File,
  FileText,
  Folder,
  FolderGit2,
  FolderOpen,
  FolderSearch,
  Link2,
  NotebookText,
  Plus,
  X,
  type LucideIcon,
} from "lucide-react";
import { isTauri } from "../db/driver";
import { addResource, listResources, removeResource } from "../db/repo";
import type { Resource, ResourceKind } from "../db/types";
import { defaultTitle, guessKind, isLocal, openExternal, openLocal, parseTarget, pickLocal, revealLocal, subtitle } from "../lib/links";
import { useData } from "../lib/useData";
import { useDialogs } from "./dialogs";

const KINDS: { kind: ResourceKind; label: string; icon: LucideIcon; local?: boolean }[] = [
  { kind: "book", label: "Book / chapter", icon: BookOpen },
  { kind: "video", label: "Video", icon: CirclePlay },
  { kind: "repo", label: "Repo", icon: FolderGit2 },
  { kind: "notebook", label: "Notebook", icon: NotebookText },
  { kind: "paper", label: "Paper", icon: FileText },
  { kind: "link", label: "Link", icon: Link2 },
  { kind: "file", label: "File", icon: File, local: true },
  { kind: "folder", label: "Folder", icon: Folder, local: true },
];
const ICON = Object.fromEntries(KINDS.map((k) => [k.kind, k.icon])) as Record<ResourceKind, LucideIcon>;
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Links and local files/folders (chapters, videos, repos, notebooks, papers) attached to one activity. */
export function ResourcesPanel({ activityId }: { activityId: number }) {
  const { toast } = useDialogs();
  const { data: items = [] } = useData(() => listResources(activityId), [activityId]);
  const [adding, setAdding] = useState(false);
  const [target, setTarget] = useState("");
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState<ResourceKind | "auto">("auto");
  const desktop = isTauri();

  const parsed = parseTarget(target);
  const local = parsed?.kind === "local";
  const kindOptions = parsed ? KINDS.filter((k) => !!k.local === local) : KINDS;
  const reset = () => {
    setTarget("");
    setTitle("");
    setKind("auto");
    setAdding(false);
  };
  const save = async () => {
    if (!parsed) return;
    const k = kind !== "auto" && kindOptions.some((o) => o.kind === kind) ? kind : guessKind(parsed.value);
    await addResource(activityId, parsed.value, title.trim() || defaultTitle(parsed.value), k);
    reset();
  };
  const browse = async (k: "file" | "folder") => {
    try {
      const picked = await pickLocal(k);
      if (picked) {
        setTarget(picked);
        setKind(k);
      }
    } catch (e) {
      toast(errText(e));
    }
  };
  return (
    <div className="panel">
      <div className="panel-head">
        <h3>Resources</h3>
        <div className="right">
          {!adding && (
            <button className="btn sm" onClick={() => setAdding(true)}>
              <Plus size={14} /> Add
            </button>
          )}
        </div>
      </div>

      {items.length > 0 && <ResourceList items={items} onRemove={removeResource} />}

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
            placeholder={desktop ? "Paste a URL or a path like C:\\Users\\you\\notes" : "Paste a URL: chapter, video, repo, notebook…"}
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && reset()}
          />
          {desktop && (
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <span className="faint" style={{ fontSize: 13 }}>
                or pick from this PC:
              </span>
              <button type="button" className="btn sm" onClick={() => browse("file")}>
                <File size={14} /> File…
              </button>
              <button type="button" className="btn sm" onClick={() => browse("folder")}>
                <Folder size={14} /> Folder…
              </button>
            </div>
          )}
          <div style={{ display: "flex", gap: 8 }}>
            <input
              className="input"
              style={{ flex: 1 }}
              placeholder={parsed ? defaultTitle(parsed.value) : "Title (optional)"}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
            <select className="input" style={{ width: 150 }} value={kind} onChange={(e) => setKind(e.target.value as ResourceKind | "auto")}>
              <option value="auto">{parsed ? `Auto: ${KINDS.find((k) => k.kind === guessKind(parsed.value))!.label}` : "Type: auto"}</option>
              {kindOptions.map((k) => (
                <option key={k.kind} value={k.kind}>
                  {k.label}
                </option>
              ))}
            </select>
          </div>
          {target.trim() && !parsed && (
            <div style={{ color: "var(--bad)", fontSize: 13 }}>
              That isn't a web link or a full path. Paths start with a drive letter, like C:\.
            </div>
          )}
          {local && !desktop && <div className="faint" style={{ fontSize: 13 }}>Local files open only from the desktop app.</div>}
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
            <button type="button" className="btn ghost sm" onClick={reset}>
              Cancel
            </button>
            <button type="submit" className="btn primary sm" disabled={!parsed}>
              Save
            </button>
          </div>
        </form>
      ) : (
        items.length === 0 && (
          <div className="panel-body faint" style={{ fontSize: 13.5 }}>
            Attach the book chapter, video, repo, notebook, or a file or folder on this PC, then open it from here in one click.
          </div>
        )
      )}
    </div>
  );
}

/** Clickable list of resources: web links open in the browser, files and folders on this PC. */
export function ResourceList({ items, onRemove, compact }: { items: Resource[]; onRemove?: (id: number) => void; compact?: boolean }) {
  const { toast } = useDialogs();
  const open = (url: string, k: ResourceKind) =>
    (isLocal(k) ? openLocal(url) : openExternal(url)).catch((e) =>
      toast(isLocal(k) ? `Couldn't open it: ${errText(e)}. Was it moved or renamed?` : "Couldn't open the link"),
    );
  const reveal = (path: string) => revealLocal(path).catch((e) => toast(`Couldn't show it: ${errText(e)}`));
  return (
    <ul className={compact ? "resources compact" : "resources"}>
      {items.map((r) => {
        const Icon = ICON[r.kind] ?? Link2;
        const isLoc = isLocal(r.kind);
        return (
          <li key={r.id}>
            <button className="res-open" onClick={() => open(r.url, r.kind)} title={isLoc ? `Open ${r.url}` : r.url}>
              <Icon size={compact ? 15 : 17} className="res-icon" />
              <span className="res-text">
                <span className="res-title">{r.title}</span>
                {!compact && <span className="res-host mono">{subtitle(r.url, r.kind)}</span>}
              </span>
              {isLoc ? <FolderOpen size={14} className="res-go" /> : <ExternalLink size={14} className="res-go" />}
            </button>
            {isLoc && (
              <button className="btn ghost sm" title="Show in File Explorer" onClick={() => reveal(r.url)}>
                <FolderSearch size={14} />
              </button>
            )}
            {onRemove && (
              <button className="btn ghost sm" title="Remove" onClick={() => onRemove(r.id)}>
                <X size={14} />
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}
