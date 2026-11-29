import { REPO_NAME, listActivities, listRepos, markRepoSynced, replaceContributions, setSetting, upsertCommits } from "../db/repo";
import { activityKey, type Commit, type Contribution } from "../db/types";
import { addDays, today } from "./dates";

const API = "https://api.github.com";
export const TOKEN_KEY = "github_token";

export interface Viewer {
  login: string;
  name: string | null;
  avatarUrl: string;
  createdAt: string;
}

export interface GithubSummary {
  viewer: Viewer;
  from: string;
  to: string;
  totalContributions: number;
  commits: number;
  pullRequests: number;
  reviews: number;
  issues: number;
  restricted: number;
  byRepo: { repo: string; commits: number }[];
  syncedAt: string;
}

class GithubError extends Error {}

async function gql<T>(token: string, query: string, variables: Record<string, unknown>): Promise<T> {
  const res = await fetch(`${API}/graphql`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ query, variables }),
  });
  if (res.status === 401) throw new GithubError("GitHub rejected the token (401). Check that it is valid and not expired.");
  const json = await res.json();
  if (json.errors?.length) throw new GithubError(json.errors.map((e: { message: string }) => e.message).join("; "));
  return json.data as T;
}

async function rest<T>(token: string, path: string): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" },
  });
  if (res.status === 409) return [] as T; // empty repository
  if (!res.ok) throw new GithubError(`GitHub ${res.status} for ${path}`);
  return res.json();
}

const CONTRIB_QUERY = `
query($from: DateTime!, $to: DateTime!) {
  viewer {
    login name avatarUrl createdAt
    contributionsCollection(from: $from, to: $to) {
      totalCommitContributions
      totalPullRequestContributions
      totalPullRequestReviewContributions
      totalIssueContributions
      restrictedContributionsCount
      contributionCalendar {
        totalContributions
        weeks { contributionDays { date contributionCount } }
      }
      commitContributionsByRepository(maxRepositories: 25) {
        repository { nameWithOwner }
        contributions { totalCount }
      }
    }
  }
}`;

interface ContribResponse {
  viewer: Viewer & {
    contributionsCollection: {
      totalCommitContributions: number;
      totalPullRequestContributions: number;
      totalPullRequestReviewContributions: number;
      totalIssueContributions: number;
      restrictedContributionsCount: number;
      contributionCalendar: { totalContributions: number; weeks: { contributionDays: { date: string; contributionCount: number }[] }[] };
      commitContributionsByRepository: { repository: { nameWithOwner: string }; contributions: { totalCount: number } }[];
    };
  };
}

export async function fetchViewer(token: string): Promise<Viewer> {
  const d = await gql<{ viewer: Viewer }>(token, "query { viewer { login name avatarUrl createdAt } }", {});
  return d.viewer;
}

interface RestCommit {
  sha: string;
  author: { login: string } | null;
  html_url: string;
  commit: { message: string; author: { date: string } | null; committer: { date: string } | null };
}

const KEY_RE = /\b([A-Z][A-Z0-9]{1,5})-(\d+)\b/g;

/**
 * Full sync: last 365 days of the contribution calendar plus recent commits of
 * tracked repos. Commits whose message mentions an activity key (e.g. ORB-3)
 * are linked to that activity.
 */
export async function syncGithub(token: string, onProgress?: (msg: string) => void): Promise<GithubSummary> {
  const to = today();
  const from = addDays(to, -364);
  onProgress?.("Fetching contribution calendar…");
  const d = await gql<ContribResponse>(token, CONTRIB_QUERY, { from: `${from}T00:00:00Z`, to: `${to}T23:59:59Z` });
  const c = d.viewer.contributionsCollection;
  const days: Contribution[] = c.contributionCalendar.weeks.flatMap((w) => w.contributionDays.map((x) => ({ date: x.date, count: x.contributionCount })));
  await replaceContributions(days);

  const summary: GithubSummary = {
    viewer: { login: d.viewer.login, name: d.viewer.name, avatarUrl: d.viewer.avatarUrl, createdAt: d.viewer.createdAt },
    from,
    to,
    totalContributions: c.contributionCalendar.totalContributions,
    commits: c.totalCommitContributions,
    pullRequests: c.totalPullRequestContributions,
    reviews: c.totalPullRequestReviewContributions,
    issues: c.totalIssueContributions,
    restricted: c.restrictedContributionsCount,
    byRepo: c.commitContributionsByRepository.map((r) => ({ repo: r.repository.nameWithOwner, commits: r.contributions.totalCount })),
    syncedAt: new Date().toISOString(),
  };

  const activities = await listActivities();
  const byKey = new Map(activities.map((a) => [activityKey(a), a.id]));
  const repos = await listRepos();
  const since = `${addDays(to, -180)}T00:00:00Z`;
  for (const r of repos) {
    if (!REPO_NAME.test(r.full_name)) continue; // never put an unexpected name into an authenticated request
    onProgress?.(`Fetching commits for ${r.full_name}…`);
    const commits: Commit[] = [];
    for (let page = 1; page <= 3; page++) {
      const batch = await rest<RestCommit[]>(
        token,
        `/repos/${r.full_name.split("/").map(encodeURIComponent).join("/")}/commits?since=${encodeURIComponent(since)}&per_page=100&page=${page}`,
      );
      // Filter client-side: the API's author= filter lags behind for recent commits.
      for (const x of batch.filter((b) => b.author?.login?.toLowerCase() === d.viewer.login.toLowerCase())) {
        let activityId: number | null = null;
        for (const m of x.commit.message.matchAll(KEY_RE)) {
          const id = byKey.get(`${m[1]}-${m[2]}`);
          if (id) {
            activityId = id;
            break;
          }
        }
        commits.push({
          sha: x.sha,
          repo: r.full_name,
          date: (x.commit.author?.date ?? x.commit.committer?.date ?? "").slice(0, 10),
          message: x.commit.message,
          url: x.html_url,
          activity_id: activityId,
        });
      }
      if (batch.length < 100) break;
    }
    await upsertCommits(commits);
    await markRepoSynced(r.full_name, new Date().toISOString());
  }

  await setSetting("github_summary", JSON.stringify(summary));
  onProgress?.("Done");
  return summary;
}

// ---------- Derived stats ----------

export interface ContributionStats {
  total: number;
  activeDays: number;
  consistency: number; // active days / days in range
  currentStreak: number;
  longestStreak: number;
  perActiveDay: number;
  busiestDay: Contribution | null;
  weekday: number[]; // Mon..Sun totals
  last30: number;
  prev30: number;
}

export function contributionStats(days: Contribution[]): ContributionStats {
  const sorted = [...days].sort((a, b) => a.date.localeCompare(b.date));
  const total = sorted.reduce((s, d) => s + d.count, 0);
  const active = sorted.filter((d) => d.count > 0);
  let longest = 0,
    run = 0;
  for (const d of sorted) {
    run = d.count > 0 ? run + 1 : 0;
    longest = Math.max(longest, run);
  }
  let current = 0;
  for (let i = sorted.length - 1; i >= 0; i--) {
    if (sorted[i].count > 0) current++;
    else if (i === sorted.length - 1) continue; // today not yet active doesn't break the streak
    else break;
  }
  const weekday = [0, 0, 0, 0, 0, 0, 0];
  for (const d of sorted) {
    const [y, m, dd] = d.date.split("-").map(Number);
    weekday[(new Date(y, m - 1, dd).getDay() + 6) % 7] += d.count;
  }
  const t = today();
  const sum = (from: string, to: string) => sorted.filter((d) => d.date > from && d.date <= to).reduce((s, d) => s + d.count, 0);
  return {
    total,
    activeDays: active.length,
    consistency: sorted.length ? active.length / sorted.length : 0,
    currentStreak: current,
    longestStreak: longest,
    perActiveDay: active.length ? total / active.length : 0,
    busiestDay: active.reduce<Contribution | null>((m, d) => (!m || d.count > m.count ? d : m), null),
    weekday,
    last30: sum(addDays(t, -30), t),
    prev30: sum(addDays(t, -60), addDays(t, -30)),
  };
}

/**
 * Self-assessment bands. These are rough heuristics, not a ranking against real
 * global data — GitHub publishes no percentile distribution.
 */
export const LEVEL_BANDS = [
  { min: 0, label: "Getting started", desc: "Occasional activity. Aim for a few active days every week." },
  { min: 0.15, label: "Regular", desc: "Active roughly one day in six or more." },
  { min: 0.35, label: "Consistent", desc: "Active on about a third of days — a solid sustained habit." },
  { min: 0.6, label: "Daily driver", desc: "Active most days of the year." },
  { min: 0.85, label: "Relentless", desc: "Nearly every day. Watch for burnout." },
];

export function levelFor(consistency: number) {
  return [...LEVEL_BANDS].reverse().find((b) => consistency >= b.min)!;
}
