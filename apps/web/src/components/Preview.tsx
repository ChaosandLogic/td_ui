import { useEffect, useRef, useState } from "react";
import { Badge, Center, Text } from "@mantine/core";
import { useLive } from "../store/LiveStore";

export type PreviewStream = "animation" | "visualisation";

function previewWsUrl(stream: PreviewStream) {
  const proto = location.protocol === "https:" ? "wss:" : "ws:";
  return `${proto}//${location.host}/ws?role=preview&stream=${stream}`;
}

export function Preview({
  stream = "animation",
  label,
}: {
  stream?: PreviewStream;
  label?: string;
}) {
  const imgRef = useRef<HTMLImageElement>(null);
  const { health } = useLive();
  const [hasFrame, setHasFrame] = useState(false);
  const urlRef = useRef<string | null>(null);

  useEffect(() => {
    let closed = false;
    let retry: number | undefined;
    let ws: WebSocket | null = null;

    const connect = () => {
      ws = new WebSocket(previewWsUrl(stream));
      ws.binaryType = "arraybuffer";
      ws.onmessage = (ev) => {
        if (!(ev.data instanceof ArrayBuffer)) return;
        const blob = new Blob([ev.data], { type: "image/jpeg" });
        const url = URL.createObjectURL(blob);
        if (urlRef.current) URL.revokeObjectURL(urlRef.current);
        urlRef.current = url;
        if (imgRef.current) imgRef.current.src = url;
        setHasFrame(true);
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
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    };
  }, [stream]);

  const fps =
    stream === "visualisation"
      ? (health.visualisationFps ?? 0)
      : (health.animationFps ?? health.previewFps ?? 0);

  return (
    <div className="preview-wrap">
      <img ref={imgRef} alt={label ?? `${stream} preview`} />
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
