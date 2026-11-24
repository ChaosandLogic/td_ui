import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import { notifications } from "@mantine/notifications";
import type {
  ConnectionHealth,
  ParamValue,
  Plugin,
  PlaylistPlaybackState,
  ScheduleState,
  ServerToBrowserMessage,
} from "@handoff/shared";
import { useAuth } from "./Auth";

type LiveState = {
  plugins: Plugin[];
  activeSource: string | null;
  health: ConnectionHealth;
  schedule: ScheduleState | null;
  playlist: PlaylistPlaybackState | null;
  connected: boolean;
  setParam: (pluginId: string, name: string, value: ParamValue) => void;
  setActiveSource: (source: string) => void;
  pulse: (pluginId: string, name: string) => void;
};

const defaultHealth: ConnectionHealth = {
  tdConnected: false,
  oscReady: false,
  lastTdHeartbeat: null,
  previewFps: 0,
  previewLastFrameAt: null,
  animationFps: 0,
  visualisationFps: 0,
};

const Ctx = createContext<LiveState | null>(null);

function wsUrl(path: string) {
  const proto = location.protocol === "https:" ? "wss:" : "ws:";
  return `${proto}//${location.host}${path}`;
}

export function LiveStoreProvider({ children }: { children: ReactNode }) {
  const { role, loading: authLoading } = useAuth();
  const qc = useQueryClient();
  const [plugins, setPlugins] = useState<Plugin[]>([]);
  const [activeSource, setActiveSourceState] = useState<string | null>(null);
  const [health, setHealth] = useState<ConnectionHealth>(defaultHealth);
  const [schedule, setSchedule] = useState<ScheduleState | null>(null);
  const [playlist, setPlaylist] = useState<PlaylistPlaybackState | null>(null);
  const [connected, setConnected] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);
  const throttleRef = useRef<Map<string, number>>(new Map());
  const pendingRef = useRef<Map<string, ParamValue>>(new Map());
  const qcRef = useRef(qc);
  qcRef.current = qc;

  const send = useCallback((msg: unknown) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }, []);

  const applyLocalParam = useCallback(
    (pluginId: string, name: string, value: ParamValue) => {
      setPlugins((prev) =>
        prev.map((p) =>
          p.id !== pluginId
            ? p
            : {
                ...p,
                params: p.params.map((par) =>
                  par.name === name ? { ...par, value } : par,
                ),
              },
        ),
      );
    },
    [],
  );

  const flushParam = useCallback(
    (pluginId: string, name: string) => {
      const key = `${pluginId}:${name}`;
      const value = pendingRef.current.get(key);
      if (value === undefined) return;
      pendingRef.current.delete(key);
      send({ type: "setParam", pluginId, name, value });
    },
    [send],
  );

  const setParam = useCallback(
    (pluginId: string, name: string, value: ParamValue) => {
      applyLocalParam(pluginId, name, value);
      const key = `${pluginId}:${name}`;
      pendingRef.current.set(key, value);
      const last = throttleRef.current.get(key) ?? 0;
      const now = Date.now();
      const wait = 33 - (now - last);
      if (wait <= 0) {
        throttleRef.current.set(key, now);
        flushParam(pluginId, name);
      } else {
        window.setTimeout(() => {
          throttleRef.current.set(key, Date.now());
          flushParam(pluginId, name);
        }, wait);
      }
    },
    [applyLocalParam, flushParam],
  );

  const setActiveSource = useCallback(
    (source: string) => {
      setActiveSourceState(source);
      send({ type: "setActiveSource", source });
    },
    [send],
  );

  const pulse = useCallback(
    (pluginId: string, name: string) => {
      send({ type: "pulse", pluginId, name });
    },
    [send],
  );

  useEffect(() => {
    if (authLoading) return;
    let closed = false;
    let retry: number | undefined;

    const connect = () => {
      const ws = new WebSocket(wsUrl("/ws"));
      wsRef.current = ws;
      ws.onopen = () => {
        if (!closed) setConnected(true);
      };
      ws.onclose = () => {
        setConnected(false);
        if (!closed) retry = window.setTimeout(connect, 1500);
      };
      ws.onmessage = (ev) => {
        if (typeof ev.data !== "string") return;
        try {
          const msg = JSON.parse(ev.data) as ServerToBrowserMessage;
          switch (msg.type) {
            case "schema":
              setPlugins(msg.plugins);
              if (msg.activeSource !== undefined) {
                setActiveSourceState(msg.activeSource ?? null);
              }
              break;
            case "paramChanged":
              applyLocalParam(msg.pluginId, msg.name, msg.value);
              break;
            case "status":
              setPlugins((prev) =>
                prev.map((p) => {
                  const st = msg.plugins.find((x) => x.pluginId === p.id);
                  if (!st) return p;
                  return {
                    ...p,
                    params: p.params.map((par) =>
                      st.values[par.name] !== undefined
                        ? { ...par, value: st.values[par.name] }
                        : par,
                    ),
                    ...(st.tables !== undefined ? { tables: st.tables } : {}),
                  };
                }),
              );
              if (msg.activeSource !== undefined) {
                setActiveSourceState(msg.activeSource ?? null);
              }
              break;
            case "health":
              setHealth(msg.health);
              break;
            case "schedule":
              setSchedule(msg.state);
              break;
            case "scheduleArchived": {
              const names = msg.names;
              if (names.length) {
                void qcRef.current.invalidateQueries({ queryKey: ["schedules"] });
                notifications.show({
                  color: "gray",
                  message:
                    names.length === 1
                      ? `Archived “${names[0]}”`
                      : `Archived ${names.length} finished one-offs`,
                });
              }
              break;
            }
            case "playlist":
              setPlaylist(msg.state);
              break;
            case "activeSource":
              setActiveSourceState(msg.source);
              break;
          }
        } catch {
          /* ignore */
        }
      };
    };

    connect();
    return () => {
      closed = true;
      if (retry) clearTimeout(retry);
      wsRef.current?.close();
      setSchedule(null);
      setPlaylist(null);
    };
    // The server picks what this socket may see at connect, so reconnect on role change.
  }, [applyLocalParam, role, authLoading]);

  const value = useMemo(
    () => ({
      plugins,
      activeSource,
      health,
      schedule,
      playlist,
      connected,
      setParam,
      setActiveSource,
      pulse,
    }),
    [
      plugins,
      activeSource,
      health,
      schedule,
      playlist,
      connected,
      setParam,
      setActiveSource,
      pulse,
    ],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useLive() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useLive outside provider");
  return ctx;
}
