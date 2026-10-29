import { useCallback, useEffect, useRef, useState } from "react";
import { api, type EngineStatus, type Host, type Adapter } from "../lib/ipc";

const POLL_MS = 900;
const OPTIMISTIC_HOLD_MS = 1600;

type OptimisticOverlay = {
  speed?: number;
  cut?: boolean;
  lag_in?: number;
  lag_out?: number;
  until: number;
};

export type EngineState = {
  status: EngineStatus | null;
  devices: Host[];
  adapters: Adapter[];
  loading: boolean;
  busy: boolean;
  error: string | null;
  refresh: (opts?: { silent?: boolean }) => Promise<void>;
  attach: (pcapName: string) => Promise<void>;
  detach: () => Promise<void>;
  setSpeed: (mac: string, speed: number) => Promise<void>;
  setLag: (mac: string, lagIn: number | null, lagOut: number | null) => Promise<void>;
  resetDevice: (mac: string) => Promise<void>;
  resetAll: () => Promise<void>;
  setLockNew: (v: boolean) => Promise<void>;
  setDefend: (v: boolean) => Promise<void>;
  rescan: () => Promise<void>;
  clearError: () => void;
};

/**
 * Single source of truth for the engine. Polls status + devices together and
 * pins per-device optimistic mutations so background polls never fight the pointer.
 */
export function useEngine(): EngineState {
  const [status, setStatus] = useState<EngineStatus | null>(null);
  const [devices, setDevices] = useState<Host[]>([]);
  const [adapters, setAdapters] = useState<Adapter[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const alive = useRef(true);
  const optimistic = useRef<Map<string, OptimisticOverlay>>(new Map());
  const dismissedStError = useRef<string>("");

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const applyOverlays = useCallback((raw: Host[]): Host[] => {
    const now = Date.now();
    const map = optimistic.current;
    if (map.size === 0) return raw;

    for (const [k, v] of map.entries()) {
      if (v.until <= now) map.delete(k);
    }
    if (map.size === 0) return raw;

    return raw.map((h) => {
      const ov = map.get(h.mac);
      if (!ov) return h;
      return {
        ...h,
        speed: ov.speed !== undefined ? ov.speed : h.speed,
        cut: ov.cut !== undefined ? ov.cut : h.cut,
        lag_in: ov.lag_in !== undefined ? ov.lag_in : h.lag_in,
        lag_out: ov.lag_out !== undefined ? ov.lag_out : h.lag_out,
      };
    });
  }, []);

  const refresh = useCallback(
    async (opts?: { silent?: boolean }) => {
      if (!opts?.silent) setLoading(true);
      try {
        const [st, dv] = await Promise.all([api.status(), api.devices()]);
        if (!alive.current) return;
        setStatus(st);
        setDevices(applyOverlays(dv));
        if (!st.error) {
          dismissedStError.current = "";
        }
        setError((prev) =>
          st.error && st.error !== dismissedStError.current
            ? st.error
            : prev === null
              ? null
              : prev,
        );
      } catch (e) {
        if (!alive.current) return;
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        if (alive.current && !opts?.silent) setLoading(false);
      }
    },
    [applyOverlays],
  );

  // Adapters are read once on mount; the OS list rarely changes mid-session.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const list = await api.listAdapters();
        if (!cancelled) setAdapters(list);
      } catch {
        // A missing backend is reported by refresh(); nothing extra to do here.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    void refresh();
    const id = window.setInterval(() => void refresh({ silent: true }), POLL_MS);
    return () => window.clearInterval(id);
  }, [refresh]);

  /** Heavy adapter/session mutation that shows a busy state in the top bar. */
  const mutateSession = useCallback(
    async (fn: () => Promise<void>) => {
      setBusy(true);
      try {
        await fn();
        setError(null);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        if (alive.current) {
          setBusy(false);
          await refresh({ silent: true });
        }
      }
    },
    [refresh],
  );

  /** Fast per-host rule mutation: never disables UI controls or flashes opacity. */
  const mutateRule = useCallback(
    async (fn: () => Promise<void>) => {
      try {
        await fn();
        setError(null);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
        if (alive.current) {
          optimistic.current.clear();
          await refresh({ silent: true });
        }
      }
    },
    [refresh],
  );

  const setSpeed = useCallback(
    async (mac: string, speed: number) => {
      const clamped = Math.max(0, Math.min(100, Math.round(speed)));
      const prev = optimistic.current.get(mac);
      optimistic.current.set(mac, {
        ...prev,
        speed: clamped,
        cut: clamped === 0,
        until: Date.now() + OPTIMISTIC_HOLD_MS,
      });
      setDevices((ds) =>
        ds.map((d) =>
          d.mac === mac ? { ...d, speed: clamped, cut: clamped === 0 } : d,
        ),
      );
      await mutateRule(() => api.setSpeed(mac, clamped));
    },
    [mutateRule],
  );

  const setLag = useCallback(
    async (mac: string, lagIn: number | null, lagOut: number | null) => {
      const prev = optimistic.current.get(mac);
      optimistic.current.set(mac, {
        ...prev,
        ...(lagIn !== null ? { lag_in: lagIn } : {}),
        ...(lagOut !== null ? { lag_out: lagOut } : {}),
        until: Date.now() + OPTIMISTIC_HOLD_MS,
      });
      setDevices((ds) =>
        ds.map((d) =>
          d.mac === mac
            ? {
                ...d,
                lag_in: lagIn !== null ? lagIn : d.lag_in,
                lag_out: lagOut !== null ? lagOut : d.lag_out,
              }
            : d,
        ),
      );
      await mutateRule(() => api.setLag(mac, lagIn, lagOut));
    },
    [mutateRule],
  );

  const resetDevice = useCallback(
    async (mac: string) => {
      optimistic.current.set(mac, {
        speed: 100,
        cut: false,
        lag_in: 0,
        lag_out: 0,
        until: Date.now() + OPTIMISTIC_HOLD_MS,
      });
      setDevices((ds) =>
        ds.map((d) =>
          d.mac === mac ? { ...d, speed: 100, cut: false, lag_in: 0, lag_out: 0 } : d,
        ),
      );
      await mutateRule(() => api.resetDevice(mac));
    },
    [mutateRule],
  );

  const resetAll = useCallback(async () => {
    optimistic.current.clear();
    setDevices((ds) =>
      ds.map((d) => ({ ...d, speed: 100, cut: false, lag_in: 0, lag_out: 0 })),
    );
    await mutateRule(() => api.resetAll());
  }, [mutateRule]);

  return {
    status,
    devices,
    adapters,
    loading,
    busy,
    error,
    refresh,
    attach: (pcapName) => mutateSession(() => api.attach(pcapName)),
    detach: () => mutateSession(() => api.detach()),
    setSpeed,
    setLag,
    resetDevice,
    resetAll,
    setLockNew: (v) => mutateRule(() => api.setLockNew(v)),
    setDefend: (v) => mutateRule(() => api.setDefend(v)),
    rescan: () =>
      mutateSession(async () => {
        await api.rescan();
        const list = await api.listAdapters();
        setAdapters(list);
      }),
    clearError: () => {
      if (status?.error) {
        dismissedStError.current = status.error;
      }
      setError(null);
    },
  };
}
