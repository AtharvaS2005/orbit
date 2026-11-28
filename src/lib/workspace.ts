import { useMemo } from "react";
import { listActivities, listAllocations, listDependencies, listLogs, listProjects } from "../db/repo";
import type { ActivityRow, Allocation, Dependency, Project, WorkLogRow } from "../db/types";
import { activityMetrics, projectRollup, type ActivityMetrics, type ProjectRollup } from "./metrics";
import { useData } from "./useData";

export interface Workspace {
  projects: Project[];
  activities: ActivityRow[];
  allocations: Allocation[];
  logs: WorkLogRow[];
  dependencies: Dependency[];
  metrics: Map<number, ActivityMetrics>;
  rollups: Map<number, ProjectRollup>;
}

async function loadWorkspace() {
  const [projects, activities, allocations, logs, dependencies] = await Promise.all([
    listProjects(),
    listActivities(),
    listAllocations(),
    listLogs(),
    listDependencies(),
  ]);
  return { projects, activities, allocations, logs, dependencies };
}

/** Whole-workspace snapshot with computed metrics. Data volumes for a personal tool are small. */
export function useWorkspace(): Workspace | undefined {
  const { data } = useData(loadWorkspace);
  return useMemo(() => {
    if (!data) return undefined;
    const metrics = new Map<number, ActivityMetrics>();
    for (const a of data.activities) metrics.set(a.id, activityMetrics(a, data.allocations, data.logs));
    const rollups = new Map<number, ProjectRollup>();
    for (const p of data.projects) {
      rollups.set(
        p.id,
        projectRollup(
          data.activities.filter((a) => a.project_id === p.id),
          data.allocations,
          data.logs,
        ),
      );
    }
    return { ...data, metrics, rollups };
  }, [data]);
}
