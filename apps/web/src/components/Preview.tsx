import { useEffect, useRef, useState } from "react";
import { Badge, Center, Text } from "@mantine/core";
import { useLive } from "../store/LiveStore";

export type PreviewStream = "animation" | "visualisation";

function previewWsUrl(stream: PreviewStream) {
  const proto = location.protocol === "https:" ? "wss:" : "ws:";
  return `${proto}//${location.host}/ws?role=preview&stream=${stream}`;
}

export function Preview({
  stream = "visualisation",
  label,
}: {
  stream?: PreviewStream;
  label?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const { health } = useLive();
  const [hasFrame, setHasFrame] = useState(false);

  useEffect(() => {
    let closed = false;
    let retry: number | undefined;
    let ws: WebSocket | null = null;
    let latest: ArrayBuffer | null = null;
    let decoding = false;
    let shown = false;

    const paint = async () => {
      if (decoding) return;
      decoding = true;
      try {
        while (latest && !closed) {
          const data = latest;
          latest = null;
          const bitmap = await createImageBitmap(
            new Blob([data], { type: "image/jpeg" }),
          );
          if (closed) {
            bitmap.close();
            break;
          }
          const canvas = canvasRef.current;
          if (canvas) {
            if (canvas.width !== bitmap.width || canvas.height !== bitmap.height) {
              canvas.width = bitmap.width;
              canvas.height = bitmap.height;
            }
            canvas.getContext("2d")?.drawImage(bitmap, 0, 0);
          }
          bitmap.close();
          if (!shown) {
            shown = true;
            setHasFrame(true);
          }
        }
      } catch {
        /* skip a corrupt frame and keep the last good one */
      } finally {
        decoding = false;
      }
      if (latest && !closed) void paint();
    };

    const connect = () => {
      ws = new WebSocket(previewWsUrl(stream));
      ws.binaryType = "arraybuffer";
      ws.onmessage = (ev) => {
        if (!(ev.data instanceof ArrayBuffer)) return;
        latest = ev.data;
        void paint();
      };
      ws.onclose = () => {
        if (!closed) retry = window.setTimeout(connect, 1500);
      };
    };

    connect();
    return () => {
      closed = true;
      if (retry) clearTimeout(retry);
      ws?.close();
    };
  }, [stream]);

  const fps =
    stream === "visualisation"
      ? (health.visualisationFps ?? 0)
      : (health.animationFps ?? health.previewFps ?? 0);

  return (
    <div className="preview-wrap">
      <canvas ref={canvasRef} aria-label={label ?? `${stream} preview`} />
      {!hasFrame && (
        <Center style={{ position: "absolute", inset: 0 }}>
          <Text c="dimmed" size="sm">
            Waiting for {label ?? stream}…
          </Text>
        </Center>
      )}
      <Badge
        size="sm"
        variant="filled"
        color="dark"
        style={{ position: "absolute", left: 12, bottom: 12, opacity: 0.85 }}
      >
        {fps > 0 ? `${fps} fps` : "— fps"}
      </Badge>
    </div>
  );
}
