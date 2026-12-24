import { useCallback, useEffect, useRef, useState } from "react";

export default function useAsync(load, deps) {
  const [tick, setTick] = useState(0);
  const key = JSON.stringify([...deps, tick]);
  const [result, setResult] = useState({ key: null, data: null, error: null });
  const loadRef = useRef(load);

  useEffect(() => {
    loadRef.current = load;
  });

  useEffect(() => {
    const controller = new AbortController();

    loadRef
      .current(controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        setResult({ key, data, error: null });
      })
      .catch((error) => {
        if (error.name === "AbortError" || controller.signal.aborted) return;
        setResult({ key, data: null, error });
      });

    return () => controller.abort();
  }, [key]);

  const reload = useCallback(() => setTick((n) => n + 1), []);

  const current = result.key === key;
  const status = !current ? "loading" : result.error ? "error" : "ready";

  return { status, data: result.data, error: current ? result.error : null, reload };
}
