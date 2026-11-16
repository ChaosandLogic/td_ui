import { useEffect, useRef, useState } from "react";
import { useLive } from "../store/LiveStore";

function previewWsUrl() {
  const proto = location.protocol === "https:" ? "wss:" : "ws:";
  return `${proto}//${location.host}/ws?role=preview`;
}

export function Preview() {
  const imgRef = useRef<HTMLImageElement>(null);
  const { health } = useLive();
  const [hasFrame, setHasFrame] = useState(false);
  const urlRef = useRef<string | null>(null);

  useEffect(() => {
    let closed = false;
    let retry: number | undefined;
    let ws: WebSocket | null = null;

    const connect = () => {
      ws = new WebSocket(previewWsUrl());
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
  }, []);

  return (
    <div className="preview-wrap">
      <img ref={imgRef} alt="Live preview" />
      {!hasFrame && (
        <div
          style={{
            position: "absolute",
            inset: 0,
            display: "grid",
            placeItems: "center",
            color: "#8aa0b4",
            fontSize: "0.9rem",
          }}
        >
          Waiting for TouchDesigner preview…
        </div>
      )}
      <div className="preview-badge">
        {health.previewFps > 0 ? `${health.previewFps} fps` : "— fps"}
      </div>
    </div>
  );
}
