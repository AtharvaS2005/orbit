import { isTauri } from "../db/driver";
import type { ResourceKind } from "../db/types";

/** Kinds that point at something on this computer rather than the web. */
export const LOCAL_KINDS: ResourceKind[] = ["file", "folder"];
export const isLocal = (kind: ResourceKind) => LOCAL_KINDS.includes(kind);

/** Never launched from a saved link: opening these would run a program. Mirrors BLOCKED_EXTENSIONS in src-tauri/src/files.rs. */
const RUNNABLE =
  /\.(exe|com|scr|pif|msi|msp|mst|appx|appxbundle|msix|msixbundle|application|appref-ms|gadget|cpl|msc|dll|ocx|sys|drv|jar|bat|cmd|ps1|psm1|psd1|ps1xml|psc1|vbs|vbe|js|jse|wsf|wsh|ws|hta|py|pyw|pyz|pyc|rb|pl|sh|lnk|url|website|scf|shb|shs|settingcontent-ms|library-ms|search-ms|searchconnector-ms|reg|inf|ins|isp|diagcab|chm|hlp|theme|themepack|iso|img|vhd|vhdx|xll|xlam|ppam|wll)$/i;
export const isRunnable = (path: string) => RUNNABLE.test(path);

/** Returns the URL only if it is an http(s) link; anything else (javascript:, file:, data:…) is dropped. */
export function safeWebUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch {
    return null;
  }
}

/** Open a web link in the user's default browser (the desktop webview cannot follow target=_blank). */
export async function openExternal(raw: string): Promise<void> {
  const url = safeWebUrl(raw);
  if (!url) throw new Error("Only http and https links can be opened");
  if (isTauri()) {
    const { openUrl } = await import("@tauri-apps/plugin-opener");
    await openUrl(url);
  } else {
    window.open(url, "_blank", "noopener,noreferrer");
  }
}

/**
 * Open a local file with its default app, or a folder in File Explorer.
 * The Rust side (src-tauri/src/files.rs) re-checks the path: local drives only,
 * must exist, and programs/scripts/shortcuts are refused.
 */
export async function openLocal(path: string): Promise<void> {
  if (!isTauri()) throw new Error("Local files can only be opened from the desktop app");
  if (isRunnable(path)) throw new Error("Programs, scripts and shortcuts can't be launched from Orbit. Use \"Show in folder\" instead.");
  const { invoke } = await import("@tauri-apps/api/core");
  await invoke("open_local_path", { path });
}

/** Open File Explorer with the item selected (never runs anything). */
export async function revealLocal(path: string): Promise<void> {
  if (!isTauri()) throw new Error("Local files can only be opened from the desktop app");
  const { invoke } = await import("@tauri-apps/api/core");
  await invoke("reveal_local_path", { path });
}

/** Native picker for a file or folder; resolves to null if cancelled. */
export async function pickLocal(kind: "file" | "folder"): Promise<string | null> {
  if (!isTauri()) return null;
  const { open } = await import("@tauri-apps/plugin-dialog");
  const r = await open({ directory: kind === "folder", multiple: false, title: kind === "folder" ? "Choose a folder" : "Choose a file" });
  return typeof r === "string" ? r : null;
}

export type ParsedTarget = { kind: "web"; value: string } | { kind: "local"; value: string };

/**
 * Accepts web links ("github.com/x/y", full URLs) and local paths
 * ("C:\\Users\\me\\notes.ipynb", "\\\\server\\share", file:/// URLs, Explorer's quoted "Copy as path").
 */
export function parseTarget(raw: string): ParsedTarget | null {
  let s = raw.trim().replace(/^"(.*)"$/, "$1").trim();
  if (!s) return null;
  if (/^file:\/\//i.test(s)) {
    try {
      s = decodeURIComponent(new URL(s).pathname).replace(/^\/([a-zA-Z]:)/, "$1").replace(/\//g, "\\");
    } catch {
      return null;
    }
  }
  if (/^[a-zA-Z]:[\\/]/.test(s)) {
    let v = s.replace(/\//g, "\\");
    if (v.length > 3) v = v.replace(/\\+$/, ""); // keep "C:\" but drop a trailing slash elsewhere
    return { kind: "local", value: v };
  }
  const url = normalizeUrl(s);
  return url ? { kind: "web", value: url } : null;
}

/** Accept "github.com/x/y" as well as full URLs; only http(s) links are allowed. */
export function normalizeUrl(raw: string): string | null {
  let s = raw.trim();
  if (!s) return null;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = `https://${s}`;
  try {
    const u = new URL(s);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    if (!u.hostname.includes(".") && u.hostname !== "localhost") return null;
    return u.toString();
  } catch {
    return null;
  }
}

const baseName = (p: string) => p.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || p;

/** Best guess at what a link points to. Local paths: a file if the last part has an extension. */
export function guessKind(target: string): ResourceKind {
  if (parseTarget(target)?.kind === "local") return /\.[a-z0-9]{1,8}$/i.test(baseName(target)) ? "file" : "folder";
  const u = new URL(target);
  const host = u.hostname.replace(/^www\./, "");
  const path = u.pathname.toLowerCase();
  if (/(^|\.)(youtube\.com|youtu\.be|vimeo\.com)$/.test(host)) return "video";
  if (host === "colab.research.google.com" || host.endsWith("kaggle.com") || path.endsWith(".ipynb")) return "notebook";
  if (host === "arxiv.org" || host.endsWith("openreview.net") || path.endsWith(".pdf")) return "paper";
  if (host === "github.com" || host === "gitlab.com" || host === "huggingface.co") return "repo";
  if (/(d2l\.ai|statlearning\.com|mml-book|deeplearningbook|oreilly\.com|books\.google)/.test(host)) return "book";
  return "link";
}

/** Readable fallback title. Local paths use the file or folder name. */
export function defaultTitle(target: string): string {
  if (parseTarget(target)?.kind === "local") return baseName(target);
  const u = new URL(target);
  const host = u.hostname.replace(/^www\./, "");
  const parts = u.pathname.split("/").filter((p) => p && !/^index(\.html?)?$/i.test(p));
  if (host === "github.com" && parts.length >= 2) return `${parts[0]}/${parts[1]}`;
  if (host === "youtube.com" || host === "youtu.be") return "YouTube video";
  if (host === "colab.research.google.com") return "Colab notebook";
  if (host === "arxiv.org" && parts.length >= 2) return `arXiv ${parts[parts.length - 1].replace(/\.pdf$/i, "")}`;
  const last = decodeURIComponent(parts[parts.length - 1] ?? "").replace(/\.(html?|pdf|ipynb)$/i, "").replace(/[-_]+/g, " ");
  return last ? `${host} · ${last}` : host;
}

/** Second line under a resource title: the host for links, the containing folder for local items. */
export function subtitle(target: string, kind: ResourceKind): string {
  if (isLocal(kind)) {
    const trimmed = target.replace(/[\\/]+$/, "");
    const i = Math.max(trimmed.lastIndexOf("\\"), trimmed.lastIndexOf("/"));
    return i > 0 ? trimmed.slice(0, i + 1) : trimmed;
  }
  try {
    return new URL(target).hostname.replace(/^www\./, "");
  } catch {
    return target;
  }
}
