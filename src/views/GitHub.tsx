import { useEffect, useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Heatmap } from "../components/Heatmap";
import { useDialogs } from "../components/dialogs";
import { Empty, Kpi } from "../components/ui";
import { isTauri } from "../db/driver";
import { REPO_NAME, addRepo, getSetting, linkCommit, listCommits, listContributions, listRepos, removeRepo } from "../db/repo";
import { activityKey } from "../db/types";
import { fmtShort } from "../lib/dates";
import { LEVEL_BANDS, TOKEN_KEY, contributionStats, fetchViewer, levelFor, syncGithub, type GithubSummary } from "../lib/github";
import { deleteSecret, getSecret, setSecret } from "../lib/secrets";
import { useData } from "../lib/useData";
import { useWorkspace } from "../lib/workspace";
import { CHART_THEME } from "./ActivityDetail";
import { openExternal, safeWebUrl } from "../lib/links";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export default function GitHub() {
  const ws = useWorkspace();
  const { toast } = useDialogs();
  const [hasToken, setHasToken] = useState<boolean | null>(null);
  const [tokenInput, setTokenInput] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [repoInput, setRepoInput] = useState("");
  const [repoProject, setRepoProject] = useState(0);

  const { data: summaryJson } = useData(() => getSetting("github_summary"));
  const { data: contributions } = useData(listContributions);
  const { data: repos } = useData(listRepos);
  const { data: commits } = useData(() => listCommits({ limit: 40 }));
  const summary: GithubSummary | null = summaryJson ? JSON.parse(summaryJson) : null;
  const stats = useMemo(() => (contributions?.length ? contributionStats(contributions) : null), [contributions]);

  const loggedByDay = useMemo(() => {
    const m = new Map<string, number>();
    for (const l of ws?.logs ?? []) m.set(l.date, (m.get(l.date) ?? 0) + l.hours);
    return m;
  }, [ws]);

  useEffect(() => {
    getSecret(TOKEN_KEY).then((t) => setHasToken(!!t), () => setHasToken(false));
  }, []);

  const connect = async () => {
    setErr(null);
    const token = tokenInput.trim();
    if (!token) return;
    setBusy("Verifying token…");
    try {
      const v = await fetchViewer(token);
      await setSecret(TOKEN_KEY, token);
      setHasToken(true);
      setTokenInput("");
      toast(`Connected as ${v.login}`);
      await runSync(token);
    } catch (e) {
      setErr(String((e as Error).message ?? e));
    } finally {
      setBusy(null);
    }
  };

  const runSync = async (tokenArg?: string) => {
    setErr(null);
    try {
      const token = tokenArg ?? (await getSecret(TOKEN_KEY));
      if (!token) throw new Error("No token saved.");
      await syncGithub(token, setBusy);
      toast("GitHub synced");
    } catch (e) {
      setErr(String((e as Error).message ?? e));
    } finally {
      setBusy(null);
    }
  };

  const disconnect = async () => {
    await deleteSecret(TOKEN_KEY);
    setHasToken(false);
    toast("Token removed");
  };

  if (!ws || hasToken === null) return null;
  const level = stats ? levelFor(stats.consistency) : null;
  const trend = stats && stats.prev30 > 0 ? (stats.last30 - stats.prev30) / stats.prev30 : null;
  const tracked = new Set((repos ?? []).map((r) => r.full_name));

  return (
    <>
      <div className="page-head">
        <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
          {summary && <img src={summary.viewer.avatarUrl} alt="" width={40} height={40} style={{ borderRadius: 20 }} />}
          <div>
            <h1>GitHub</h1>
            <p>
              {summary
                ? `@${summary.viewer.login} · last synced ${new Date(summary.syncedAt).toLocaleString()}`
                : "Connect your account to track contributions and link commits to activities."}
            </p>
          </div>
        </div>
        <div className="actions">
          {hasToken && (
            <>
              <button className="btn ghost" onClick={disconnect}>
                Disconnect
              </button>
              <button className="btn primary" disabled={!!busy} onClick={() => runSync()}>
                {busy ?? "Sync now"}
              </button>
            </>
          )}
        </div>
      </div>

      {err && (
        <div className="panel" style={{ borderColor: "var(--bad)", padding: 12, marginBottom: 18, color: "var(--bad)" }}>
          {err}
        </div>
      )}

      {!hasToken && (
        <div className="panel" style={{ marginBottom: 18 }}>
          <div className="panel-head">
            <h3>Connect GitHub</h3>
          </div>
          <div className="panel-body form" style={{ maxWidth: 640 }}>
            <p className="dim" style={{ margin: 0 }}>
              Create a token at <span className="mono">github.com/settings/tokens</span>. A classic token with the{" "}
              <span className="mono">read:user</span> and <span className="mono">repo</span> scopes (repo only if you want private
              repositories' commits) is enough. The token is stored in{" "}
              {isTauri() ? "your OS credential manager" : "this tab's session storage only (browser dev mode)"} and is only ever sent to
              api.github.com.
            </p>
            <div style={{ display: "flex", gap: 8 }}>
              <input
                className="input mono"
                type="password"
                placeholder="ghp_… or github_pat_…"
                value={tokenInput}
                onChange={(e) => setTokenInput(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && connect()}
              />
              <button className="btn primary" disabled={!!busy || !tokenInput.trim()} onClick={connect}>
                {busy ?? "Connect"}
              </button>
            </div>
          </div>
        </div>
      )}

      {stats && summary && (
        <>
          <div className="grid kpis" style={{ marginBottom: 18 }}>
            <Kpi label="Contributions · 12 mo" value={stats.total.toLocaleString()} sub={`${summary.commits} commits · ${summary.pullRequests} PRs · ${summary.reviews} reviews`} />
            <Kpi label="Active days" value={stats.activeDays} sub={`${Math.round(stats.consistency * 100)}% of days`} />
            <Kpi label="Current streak" value={`${stats.currentStreak}d`} sub={`longest ${stats.longestStreak}d`} />
            <Kpi
              label="Last 30 days"
              value={stats.last30}
              sub={trend == null ? "no prior data" : `${trend >= 0 ? "▲" : "▼"} ${Math.abs(Math.round(trend * 100))}% vs previous 30`}
              tone={trend == null ? undefined : trend >= 0 ? "var(--ok)" : "var(--warn)"}
            />
            <Kpi label="Per active day" value={stats.perActiveDay.toFixed(1)} sub={stats.busiestDay ? `peak ${stats.busiestDay.count} on ${fmtShort(stats.busiestDay.date)}` : ""} />
          </div>

          <div className="panel" style={{ marginBottom: 18 }}>
            <div className="panel-head">
              <h3>Contribution calendar</h3>
              <div className="right faint">{summary.restricted > 0 && `${summary.restricted} private contributions included as counts`}</div>
            </div>
            <div className="panel-body">
              <Heatmap days={contributions ?? []} overlay={loggedByDay} />
            </div>
          </div>

          <div className="grid halves" style={{ marginBottom: 18 }}>
            <div className="panel">
              <div className="panel-head">
                <h3>Consistency level</h3>
                <div className="right faint" style={{ fontSize: 12.5 }}>
                  heuristic, not a global ranking
                </div>
              </div>
              <div className="panel-body">
                <div style={{ fontSize: 20, fontWeight: 600 }}>{level!.label}</div>
                <div className="dim" style={{ marginBottom: 18 }}>
                  {level!.desc}
                </div>
                <div style={{ display: "flex", gap: 3 }}>
                  {LEVEL_BANDS.map((b) => (
                    <div
                      key={b.label}
                      title={`${b.label}: ≥ ${Math.round(b.min * 100)}% active days`}
                      style={{
                        flex: 1,
                        height: 8,
                        borderRadius: 2,
                        background: stats.consistency >= b.min ? "var(--heat-3)" : "var(--bg)",
                        border: "1px solid var(--border)",
                      }}
                    />
                  ))}
                </div>
                <div className="faint" style={{ fontSize: 12.5, marginTop: 10 }}>
                  GitHub publishes no worldwide percentile data, and raw commit counts say little about skill. Orbit benchmarks
                  you against your own history: consistency, streaks, PR and review activity, and how much of your logged work
                  shows up as code. For a public leaderboard by country, see committers.top.
                </div>
              </div>
            </div>
            <div className="panel">
              <div className="panel-head">
                <h3>Weekly rhythm</h3>
              </div>
              <div className="panel-body" style={{ height: 200 }}>
                <ResponsiveContainer>
                  <BarChart data={stats.weekday.map((v, i) => ({ day: WEEKDAYS[i], contributions: v }))}>
                    <CartesianGrid stroke={CHART_THEME.grid} vertical={false} />
                    <XAxis dataKey="day" stroke={CHART_THEME.axis} fontSize={12} />
                    <YAxis stroke={CHART_THEME.axis} fontSize={12} width={30} />
                    <Tooltip contentStyle={CHART_THEME.tooltip} cursor={{ fill: "var(--hover-veil)" }} />
                    <Bar dataKey="contributions" fill="var(--heat-3)" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        </>
      )}

      {hasToken && (
        <div className="grid two">
          <div className="panel">
            <div className="panel-head">
              <h3>Recent commits</h3>
              <div className="right faint" style={{ fontSize: 12.5 }}>
                mention a key like <span className="mono">ORB-3</span> in a commit to auto-link
              </div>
            </div>
            {!commits?.length ? (
              <Empty title="No commits yet">Track a repository and sync.</Empty>
            ) : (
              <table className="data">
                <tbody>
                  {commits.map((c) => (
                    <tr key={c.sha}>
                      <td className="mono" style={{ width: 70 }}>
                        <a
                          href={safeWebUrl(c.url) ?? undefined}
                          onClick={(e) => {
                            e.preventDefault();
                            void openExternal(c.url).catch(() => undefined);
                          }}
                        >
                          {c.sha.slice(0, 7)}
                        </a>
                      </td>
                      <td>
                        <div style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", maxWidth: 380 }}>{c.message.split("\n")[0]}</div>
                        <div className="faint mono" style={{ fontSize: 12.5 }}>
                          {c.repo} · {c.date}
                        </div>
                      </td>
                      <td style={{ width: 200 }}>
                        <select
                          className="input"
                          value={c.activity_id ?? 0}
                          onChange={(e) => linkCommit(c.sha, Number(e.target.value) || null)}
                        >
                          <option value={0}>— unlinked —</option>
                          {ws.activities.map((a) => (
                            <option key={a.id} value={a.id}>
                              {activityKey(a)} · {a.name}
                            </option>
                          ))}
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          <div className="panel">
            <div className="panel-head">
              <h3>Tracked repositories</h3>
            </div>
            <div className="panel-body form">
              {(repos ?? []).map((r) => (
                <div key={r.id} style={{ display: "flex", gap: 8, alignItems: "center" }}>
                  <span className="mono" style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
                    {r.full_name}
                  </span>
                  <span className="faint" style={{ marginLeft: "auto", fontSize: 12.5 }}>
                    {ws.projects.find((p) => p.id === r.project_id)?.code ?? "—"}
                  </span>
                  <button className="btn ghost sm" onClick={() => removeRepo(r.id)} title="Stop tracking">
                    ✕
                  </button>
                </div>
              ))}
              <div style={{ display: "flex", gap: 6 }}>
                <input className="input mono" placeholder="owner/repo" value={repoInput} onChange={(e) => setRepoInput(e.target.value)} />
                <select className="input" style={{ width: 90 }} value={repoProject} onChange={(e) => setRepoProject(Number(e.target.value))}>
                  <option value={0}>—</option>
                  {ws.projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.code}
                    </option>
                  ))}
                </select>
                <button
                  className="btn"
                  disabled={!REPO_NAME.test(repoInput.trim())}
                  onClick={async () => {
                    await addRepo(repoInput.trim(), repoProject || null);
                    setRepoInput("");
                  }}
                >
                  Track
                </button>
              </div>
              {summary && summary.byRepo.some((r) => !tracked.has(r.repo)) && (
                <>
                  <div className="insp-type">Suggested from your activity</div>
                  {summary.byRepo
                    .filter((r) => !tracked.has(r.repo))
                    .slice(0, 8)
                    .map((r) => (
                      <div key={r.repo} style={{ display: "flex", gap: 8, alignItems: "center" }}>
                        <span className="mono dim">{r.repo}</span>
                        <span className="faint" style={{ marginLeft: "auto", fontSize: 12.5 }}>
                          {r.commits} commits
                        </span>
                        <button className="btn sm" onClick={() => addRepo(r.repo, null)}>
                          Track
                        </button>
                      </div>
                    ))}
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
