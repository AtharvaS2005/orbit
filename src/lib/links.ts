import { isTauri } from "../db/driver";
import type { ResourceKind } from "../db/types";

/** Open a web link in the user's default browser (the desktop webview cannot follow target=_blank). */
export async function openExternal(url: string): Promise<void> {
  if (isTauri()) {
    const { openUrl } = await import("@tauri-apps/plugin-opener");
    await openUrl(url);
  } else {
    window.open(url, "_blank", "noopener,noreferrer");
  }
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

/** Best guess at what a link points to, from its host and path. */
export function guessKind(url: string): ResourceKind {
  const u = new URL(url);
  const host = u.hostname.replace(/^www\./, "");
  const path = u.pathname.toLowerCase();
  if (/(^|\.)(youtube\.com|youtu\.be|vimeo\.com)$/.test(host)) return "video";
  if (host === "colab.research.google.com" || host.endsWith("kaggle.com") || path.endsWith(".ipynb")) return "notebook";
  if (host === "arxiv.org" || host.endsWith("openreview.net") || path.endsWith(".pdf")) return "paper";
  if (host === "github.com" || host === "gitlab.com" || host === "huggingface.co") return "repo";
  if (/(d2l\.ai|statlearning\.com|mml-book|deeplearningbook|oreilly\.com|books\.google)/.test(host)) return "book";
  return "link";
}

/** Readable fallback title: host plus the last meaningful path segment. */
export function defaultTitle(url: string): string {
  const u = new URL(url);
  const host = u.hostname.replace(/^www\./, "");
  const parts = u.pathname.split("/").filter((p) => p && !/^index(\.html?)?$/i.test(p));
  if (host === "github.com" && parts.length >= 2) return `${parts[0]}/${parts[1]}`;
  if (host === "youtube.com" || host === "youtu.be") return "YouTube video";
  if (host === "colab.research.google.com") return "Colab notebook";
  if (host === "arxiv.org" && parts.length >= 2) return `arXiv ${parts[parts.length - 1].replace(/\.pdf$/i, "")}`;
  const last = decodeURIComponent(parts[parts.length - 1] ?? "").replace(/\.(html?|pdf|ipynb)$/i, "").replace(/[-_]+/g, " ");
  return last ? `${host} · ${last}` : host;
}
