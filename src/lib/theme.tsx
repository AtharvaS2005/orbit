import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";

/**
 * Two interchangeable UI versions. Each one is a full design: tokens, fonts and
 * shell layout. The choice is a per-device preference kept in localStorage.
 */
export type UiVersion = "nebula" | "atlas";

export const UI_VERSIONS: { id: UiVersion; tag: string; name: string; blurb: string }[] = [
  {
    id: "nebula",
    tag: "A",
    name: "Nebula",
    blurb: "Floating glass sidebar, deep indigo with electric blue and cyan glow. Space Grotesk + Plus Jakarta Sans.",
  },
  {
    id: "atlas",
    tag: "B",
    name: "Atlas",
    blurb: "Command-center top navigation with a project strip, navy and sky blue with amber signals. Sora + Manrope.",
  },
];

const KEY = "orbit.ui";

function read(): UiVersion {
  try {
    const v = localStorage.getItem(KEY);
    if (v === "nebula" || v === "atlas") return v;
  } catch {
    /* storage unavailable */
  }
  return "nebula";
}

const Ctx = createContext<{ ui: UiVersion; setUi: (v: UiVersion) => void }>({ ui: "nebula", setUi: () => {} });

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [ui, setUiState] = useState<UiVersion>(read);
  useEffect(() => {
    document.documentElement.dataset.ui = ui;
  }, [ui]);
  const setUi = useCallback((v: UiVersion) => {
    setUiState(v);
    try {
      localStorage.setItem(KEY, v);
    } catch {
      /* ignore */
    }
  }, []);
  return <Ctx.Provider value={{ ui, setUi }}>{children}</Ctx.Provider>;
}

export const useTheme = () => useContext(Ctx);

/** Compact A/B switcher used in both shells. */
export function UiSwitch({ compact }: { compact?: boolean }) {
  const { ui, setUi } = useTheme();
  return (
    <div className="ui-switch" role="radiogroup" aria-label="UI version">
      {UI_VERSIONS.map((v) => (
        <button
          key={v.id}
          role="radio"
          aria-checked={ui === v.id}
          className={ui === v.id ? "on" : ""}
          onClick={() => setUi(v.id)}
          title={`Version ${v.tag}: ${v.name}`}
        >
          {compact ? v.tag : `${v.tag} · ${v.name}`}
        </button>
      ))}
    </div>
  );
}
