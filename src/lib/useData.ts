import { useCallback, useEffect, useRef, useState } from "react";
import { onDataChange } from "../db";

/**
 * Runs an async loader and re-runs it whenever the database changes
 * (any write through src/db/repo.ts) or a dependency changes.
 */
export function useData<T>(loader: () => Promise<T>, deps: unknown[] = []): { data: T | undefined; error: unknown; reload: () => void } {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<unknown>();
  const seq = useRef(0);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const load = useCallback(loader, deps);

  const reload = useCallback(() => {
    const n = ++seq.current;
    load().then(
      (d) => n === seq.current && setData(d),
      (e) => {
        console.error(e);
        if (n === seq.current) setError(e);
      },
    );
  }, [load]);

  useEffect(() => {
    reload();
    return onDataChange(reload);
  }, [reload]);

  return { data, error, reload };
}
