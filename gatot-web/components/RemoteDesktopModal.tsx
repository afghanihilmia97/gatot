"use client";

import { useCallback, useEffect, useRef, useState } from "react";

interface ScreenFrame {
  mime: string;
  width: number;
  height: number;
  captured_at: string;
  image_base64: string;
}

type MouseMode = "left" | "right" | "double" | "drag";

export function RemoteDesktopModal({
  open,
  onClose,
  deviceId,
  deviceName,
  monitorIdx,
  isViewer,
  onUnauthorized,
}: {
  open: boolean;
  onClose: () => void;
  deviceId: string;
  deviceName: string;
  monitorIdx: number;
  isViewer: boolean;
  onUnauthorized: () => void;
}) {
  const [frame, setFrame] = useState<ScreenFrame | null>(null);
  const [streaming, setStreaming] = useState(true);
  const [quality, setQuality] = useState(55);
  const [mouseMode, setMouseMode] = useState<MouseMode>("left");
  const [dragStart, setDragStart] = useState<{ x: number; y: number } | null>(null);
  const [statusMsg, setStatusMsg] = useState("Menghubungkan ke layar PC...");
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [typeText, setTypeText] = useState("");
  const [busyAction, setBusyAction] = useState(false);

  const fetchingRef = useRef(false);
  const mountedRef = useRef(false);

  const fetchFrame = useCallback(async () => {
    if (fetchingRef.current) return;
    fetchingRef.current = true;
    const t0 = performance.now();
    try {
      const params = new URLSearchParams();
      if (deviceId) params.set("deviceId", deviceId);
      params.set("monitor", String(monitorIdx));
      params.set("quality", String(quality));
      params.set("maxWidth", quality <= 50 ? "1024" : "1280");
      const res = await fetch(`/api/screen?${params.toString()}`, { cache: "no-store" });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = await res.json();
      if (res.ok && data?.image_base64 && mountedRef.current) {
        setFrame(data);
        setLatencyMs(Math.round(performance.now() - t0));
        setStatusMsg("Terhubung");
      } else if (mountedRef.current) {
        setStatusMsg(data?.error || "Gagal mengambil frame layar.");
      }
    } catch {
      if (mountedRef.current) setStatusMsg("Koneksi terputus sementara.");
    } finally {
      fetchingRef.current = false;
    }
  }, [deviceId, monitorIdx, quality, onUnauthorized]);

  useEffect(() => {
    mountedRef.current = open;
    if (!open) return;
    fetchFrame();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && (document.activeElement as HTMLElement)?.tagName !== "INPUT") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      mountedRef.current = false;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, fetchFrame, onClose]);

  useEffect(() => {
    if (!open || !streaming) return;
    const timer = setInterval(() => {
      fetchFrame();
    }, 900);
    return () => clearInterval(timer);
  }, [open, streaming, fetchFrame]);

  async function sendDeviceAction(kind: string, payload: Record<string, unknown>, label: string) {
    if (isViewer) {
      setStatusMsg("Mode Viewer hanya bisa melihat layar (Read-Only).");
      return;
    }
    setBusyAction(true);
    setStatusMsg(label);
    try {
      const res = await fetch("/api/device-action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deviceId: deviceId || undefined, kind, payload }),
      });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = await res.json();
      setStatusMsg(res.ok ? data.message || "Terkirim" : data.error || "Aksi gagal");
      setTimeout(() => fetchFrame(), 320);
    } catch {
      setStatusMsg("Gagal mengirim input ke PC.");
    } finally {
      setBusyAction(false);
    }
  }

  function getRatios(e: React.MouseEvent<HTMLImageElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(rect.width, 1)));
    const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(rect.height, 1)));
    return { x, y };
  }

  function handleCanvasClick(e: React.MouseEvent<HTMLImageElement>) {
    const { x, y } = getRatios(e);
    if (mouseMode === "drag") {
      if (!dragStart) {
        setDragStart({ x, y });
        setStatusMsg("Titik awal drag dipilih. Klik titik tujuan untuk melepas.");
        return;
      }
      const start = dragStart;
      setDragStart(null);
      sendDeviceAction(
        "remote_drag",
        {
          start_x_ratio: start.x,
          start_y_ratio: start.y,
          end_x_ratio: x,
          end_y_ratio: y,
          monitor_idx: monitorIdx,
        },
        "Mengirim drag..."
      );
      return;
    }

    sendDeviceAction(
      "remote_click",
      {
        x_ratio: x,
        y_ratio: y,
        button: mouseMode === "right" ? "right" : "left",
        double: mouseMode === "double",
        monitor_idx: monitorIdx,
      },
      mouseMode === "right"
        ? "Klik kanan..."
        : mouseMode === "double"
        ? "Double-click..."
        : "Klik kiri..."
    );
  }

  function handleRightClick(e: React.MouseEvent<HTMLImageElement>) {
    e.preventDefault();
    const { x, y } = getRatios(e);
    sendDeviceAction(
      "remote_click",
      { x_ratio: x, y_ratio: y, button: "right", double: false, monitor_idx: monitorIdx },
      "Klik kanan..."
    );
  }

  function handleDoubleClick(e: React.MouseEvent<HTMLImageElement>) {
    const { x, y } = getRatios(e);
    sendDeviceAction(
      "remote_click",
      { x_ratio: x, y_ratio: y, button: "left", double: true, monitor_idx: monitorIdx },
      "Double-click..."
    );
  }

  function handleWheel(e: React.WheelEvent<HTMLImageElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(rect.width, 1)));
    const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(rect.height, 1)));
    const delta = e.deltaY > 0 ? -360 : 360;
    sendDeviceAction(
      "remote_scroll",
      { x_ratio: x, y_ratio: y, delta, monitor_idx: monitorIdx },
      delta > 0 ? "Scroll atas..." : "Scroll bawah..."
    );
  }

  if (!open) return null;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={`Remote Desktop Fullscreen ${deviceName}`}
      style={{ padding: 10, zIndex: 70 }}
    >
      <div
        className="modal-box"
        style={{
          maxWidth: "98vw",
          width: "98vw",
          height: "95dvh",
          maxHeight: "95dvh",
          padding: 12,
          gap: 8,
        }}
      >
        <div className="side-header" style={{ flexWrap: "wrap" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <h2 className="side-title">Remote Desktop: {deviceName || "PC"}</h2>
            <span className="brand-sub mono">
              {statusMsg}
              {latencyMs !== null ? ` (${latencyMs} ms)` : ""}
            </span>
          </div>
          <div className="screen-actions">
            <select
              aria-label="Kualitas stream layar"
              className="device-select"
              value={quality}
              onChange={(e) => setQuality(Number(e.target.value))}
            >
              <option value={45}>Cepat (45%)</option>
              <option value={55}>Seimbang (55%)</option>
              <option value={80}>Tajam (80%)</option>
            </select>
            <button
              type="button"
              className="btn-secondary"
              aria-pressed={streaming}
              onClick={() => setStreaming((s) => !s)}
            >
              {streaming ? "Pause Stream" : "Lanjut Stream"}
            </button>
            <button type="button" className="btn-secondary" onClick={fetchFrame}>
              Refresh
            </button>
            <button type="button" className="btn-danger" onClick={onClose}>
              Tutup Remote
            </button>
          </div>
        </div>

        <div className="screen-actions" style={{ alignItems: "center" }}>
          <div className="mode-group" role="group" aria-label="Mode klik mouse">
            <button
              type="button"
              className="mode-btn"
              aria-pressed={mouseMode === "left"}
              onClick={() => {
                setMouseMode("left");
                setDragStart(null);
              }}
            >
              Klik Kiri
            </button>
            <button
              type="button"
              className="mode-btn"
              aria-pressed={mouseMode === "right"}
              onClick={() => {
                setMouseMode("right");
                setDragStart(null);
              }}
            >
              Klik Kanan
            </button>
            <button
              type="button"
              className="mode-btn"
              aria-pressed={mouseMode === "double"}
              onClick={() => {
                setMouseMode("double");
                setDragStart(null);
              }}
            >
              Double-Click
            </button>
            <button
              type="button"
              className="mode-btn"
              aria-pressed={mouseMode === "drag"}
              onClick={() => {
                setMouseMode("drag");
                setDragStart(null);
              }}
            >
              {dragStart ? "Klik Tujuan Drag" : "Drag"}
            </button>
          </div>

          <button
            type="button"
            className="btn-secondary"
            disabled={isViewer || busyAction}
            onClick={() =>
              sendDeviceAction(
                "remote_scroll",
                { x_ratio: 0.5, y_ratio: 0.5, delta: 420, monitor_idx: monitorIdx },
                "Scroll atas..."
              )
            }
          >
            Scroll Atas
          </button>
          <button
            type="button"
            className="btn-secondary"
            disabled={isViewer || busyAction}
            onClick={() =>
              sendDeviceAction(
                "remote_scroll",
                { x_ratio: 0.5, y_ratio: 0.5, delta: -420, monitor_idx: monitorIdx },
                "Scroll bawah..."
              )
            }
          >
            Scroll Bawah
          </button>

          {["enter", "backspace", "esc", "alt+tab", "win", "ctrl+c", "ctrl+v"].map((hk) => (
            <button
              key={hk}
              type="button"
              className="btn-secondary mono"
              disabled={isViewer || busyAction}
              onClick={() =>
                sendDeviceAction("remote_keys", { hotkey: hk }, `Tombol ${hk}...`)
              }
            >
              {hk}
            </button>
          ))}
        </div>

        <form
          className="inline-row"
          onSubmit={(e) => {
            e.preventDefault();
            if (!typeText.trim()) return;
            sendDeviceAction(
              "remote_keys",
              { text: typeText, press_enter: true },
              "Mengetik ke PC..."
            );
            setTypeText("");
          }}
        >
          <label htmlFor="rd-type-input" hidden>
            Ketik teks langsung ke layar PC
          </label>
          <input
            id="rd-type-input"
            type="text"
            className="composer-input"
            placeholder="Ketik teks di sini lalu tekan Enter untuk mengetik langsung ke PC..."
            value={typeText}
            onChange={(e) => setTypeText(e.target.value)}
            disabled={isViewer || busyAction}
          />
          <button
            type="submit"
            className="btn-primary"
            disabled={isViewer || busyAction || !typeText.trim()}
          >
            Ketik + Enter
          </button>
        </form>

        <div
          className="modal-img-wrap"
          style={{
            flex: 1,
            display: "grid",
            placeItems: "center",
            overflow: "auto",
            background: "#05090d",
          }}
        >
          {frame ? (
            <img
              src={`data:${frame.mime};base64,${frame.image_base64}`}
              alt={`Layar remote ${deviceName}`}
              width={frame.width}
              height={frame.height}
              className="clickable-screen"
              style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain" }}
              onClick={handleCanvasClick}
              onContextMenu={handleRightClick}
              onDoubleClick={handleDoubleClick}
              onWheel={handleWheel}
            />
          ) : (
            <span className="brand-sub">{statusMsg}</span>
          )}
        </div>
      </div>
    </div>
  );
}
