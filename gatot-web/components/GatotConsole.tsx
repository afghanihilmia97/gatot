"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  type ActivityItem,
  type AuditLogEntry,
  type BatteryInfo,
  FileManagerTab,
  FleetAndAlertsTab,
  type FleetDeviceItem,
  type ProcessItem,
  ProcessesAndActivityTab,
  QuickControlsCard,
  type SystemInfo,
} from "./FleetPanels";
import { ToolsPanel } from "./ToolsPanel";
import { ProAiPanel } from "./ProAiPanel";
import { RemoteDesktopModal } from "./RemoteDesktopModal";
import { CommandPalette, type PaletteAction } from "./CommandPalette";

type TargetMode = "auto" | "pc" | "cloud";
type RailTab = "monitor" | "tools" | "ai" | "processes" | "files" | "fleet";

interface Metrics {
  cpu: number;
  mem: number;
  net: number;
  gpu: number;
  tmp: number;
}

interface LogEntry {
  ts: string;
  source: string;
  text: string;
}

interface StatusPayload {
  fleetMode?: boolean;
  devices?: FleetDeviceItem[];
  selectedDeviceId?: string | null;
  online: boolean;
  bridgeConfigured: boolean;
  geminiFallbackReady: boolean;
  model: string;
  pcName: string | null;
  os: string | null;
  gatotUiOpen?: boolean;
  paused?: boolean;
  metrics: Metrics | null;
  battery?: BatteryInfo | null;
  systemInfo?: SystemInfo | null;
  processes?: ProcessItem[];
  activity?: ActivityItem[];
  clipboardHistory?: Array<{ text: string; ts: string }>;
  logs: LogEntry[];
  auditLogs?: AuditLogEntry[];
  checkedAt: string;
  error?: string;
}

interface ToolUsage {
  name: string;
  args: Record<string, unknown>;
  result: string;
}

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  source?: "pc-bridge" | "vercel-cloud";
  model?: string;
  toolsUsed?: ToolUsage[];
  fallbackReason?: string;
  timestamp: string;
}

interface ScreenShot {
  mime: string;
  width: number;
  height: number;
  captured_at: string;
  image_base64: string;
  kind?: string;
  duration_sec?: number;
  fps?: number;
  size_kb?: number;
}

interface LaptopLocation {
  source: "google-wifi-geolocation" | "windows-location" | "ip-geolocation";
  latitude: number;
  longitude: number;
  accuracy_m: number | null;
  city: string;
  region: string;
  country: string;
  isp: string;
  ip: string;
  wifi_ssid?: string;
  wifi_ap_count?: number;
  hint?: string;
  maps_url: string;
  captured_at: string;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<ArrayLike<{ transcript: string }>>;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

const QUICK_COMMANDS = [
  "Buka Google Chrome di PC",
  "Cek cuaca Jakarta hari ini",
  "Buka MARK Virtual Office",
  "Kecilkan volume PC",
];

function formatClock(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString("id-ID", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  } catch {
    return "";
  }
}

export default function GatotConsole() {
  const [authLoading, setAuthLoading] = useState(true);
  const [authenticated, setAuthenticated] = useState(false);
  const [sessionRole, setSessionRole] = useState<"admin" | "viewer">("admin");
  const [saasUser, setSaasUser] = useState<{
    id: string;
    email: string;
    fullName: string;
    plan: string;
    deviceLimit: number;
    agentSecret: string;
  } | null>(null);
  const [passcodeRequired, setPasscodeRequired] = useState(true);
  const [authTab, setAuthTab] = useState<"saas_login" | "saas_signup" | "passcode">("saas_login");
  const [authEmail, setAuthEmail] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [authFullName, setAuthFullName] = useState("");
  const [authPlan, setAuthPlan] = useState("personal");
  const [passcode, setPasscode] = useState("");
  const [authError, setAuthError] = useState("");
  const [authSubmitting, setAuthSubmitting] = useState(false);

  const [mobileTab, setMobileTab] = useState<"chat" | "monitor">("chat");
  const [railTab, setRailTab] = useState<RailTab>("monitor");
  const [targetMode, setTargetMode] = useState<TargetMode>("auto");

  const [status, setStatus] = useState<StatusPayload | null>(null);
  const [statusLoading, setStatusLoading] = useState(false);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>("");

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [commandError, setCommandError] = useState("");

  const [speechSupported, setSpeechSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const [voiceReply, setVoiceReply] = useState(false);
  const [handsFreeCall, setHandsFreeCall] = useState(false);
  const handsFreeRef = useRef(false);
  const [voiceError, setVoiceError] = useState("");
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const [analyzingScreen, setAnalyzingScreen] = useState(false);

  const [screen, setScreen] = useState<ScreenShot | null>(null);
  const [screenLoading, setScreenLoading] = useState(false);
  const [screenRecording, setScreenRecording] = useState(false);
  const [recordDuration, setRecordDuration] = useState<number>(10);
  const [monitorIdx, setMonitorIdx] = useState<number>(1);
  const [liveScreen, setLiveScreen] = useState(false);
  const [remoteClickEnabled, setRemoteClickEnabled] = useState(false);
  const [remoteDesktopOpen, setRemoteDesktopOpen] = useState(false);
  const [clickNotice, setClickNotice] = useState("");
  const [screenError, setScreenError] = useState("");
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [metricHistory, setMetricHistory] = useState<
    Array<{ cpu: number; mem: number }>
  >([]);

  const [camera, setCamera] = useState<ScreenShot | null>(null);
  const [cameraLoading, setCameraLoading] = useState(false);
  const [cameraError, setCameraError] = useState("");

  const [location, setLocation] = useState<LaptopLocation | null>(null);
  const [locationLoading, setLocationLoading] = useState(false);
  const [locationError, setLocationError] = useState("");

  const [modalMedia, setModalMedia] = useState<{
    title: string;
    shot: ScreenShot;
  } | null>(null);

  const [waking, setWaking] = useState(false);
  const [wakeNotice, setWakeNotice] = useState("");

  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const fetchStatus = useCallback(async (overrideDeviceId?: string) => {
    setStatusLoading(true);
    try {
      const targetId =
        overrideDeviceId !== undefined ? overrideDeviceId : selectedDeviceId;
      const qs = targetId ? `?deviceId=${encodeURIComponent(targetId)}` : "";
      const res = await fetch(`/api/status${qs}`, { cache: "no-store" });
      if (res.status === 401) {
        setAuthenticated(false);
        return;
      }
      const data: StatusPayload = await res.json();
      setStatus(data);
      if (data.online && data.metrics) {
        setMetricHistory((prev) =>
          [...prev, { cpu: data.metrics!.cpu, mem: data.metrics!.mem }].slice(-25)
        );
      }
      if (!targetId && data.selectedDeviceId) {
        setSelectedDeviceId(data.selectedDeviceId);
      }
    } catch {
      setStatus({
        online: false,
        bridgeConfigured: false,
        geminiFallbackReady: false,
        model: "gemini-4-carbon",
        pcName: null,
        os: null,
        metrics: null,
        logs: [],
        checkedAt: new Date().toISOString(),
        error: "Gagal memeriksa status server.",
      });
    } finally {
      setStatusLoading(false);
    }
  }, [selectedDeviceId]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch("/api/auth/session", { cache: "no-store" });
        const data = await res.json();
        if (!active) return;
        setAuthenticated(Boolean(data.authenticated));
        setSessionRole(data.role === "viewer" ? "viewer" : "admin");
        setSaasUser(data.user || null);
        setPasscodeRequired(Boolean(data.passcodeRequired));
      } catch {
        if (!active) return;
        setAuthenticated(false);
      } finally {
        if (active) setAuthLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    setSpeechSupported(Boolean(win.SpeechRecognition || win.webkitSpeechRecognition));
  }, []);

  useEffect(() => {
    if (!authenticated) return;
    fetchStatus();
    fetch("/api/chat", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (Array.isArray(d?.messages) && d.messages.length > 0) {
          setMessages(
            d.messages.map(
              (m: {
                id: string;
                role: "user" | "assistant";
                content: string;
                source?: "pc-bridge" | "vercel-cloud";
                model?: string;
                tools_used?: ToolUsage[];
                created_at: string;
              }) => ({
                id: m.id,
                role: m.role,
                content: m.content,
                source: m.source || undefined,
                model: m.model || undefined,
                toolsUsed: Array.isArray(m.tools_used) ? m.tools_used : [],
                timestamp: m.created_at,
              })
            )
          );
        }
      })
      .catch(() => {});
    const timer = setInterval(fetchStatus, 10000);
    return () => clearInterval(timer);
  }, [authenticated, fetchStatus]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, sending]);

  useEffect(() => {
    const onGlobalKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onGlobalKey);
    return () => window.removeEventListener("keydown", onGlobalKey);
  }, []);

  useEffect(() => {
    if (!modalMedia) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setModalMedia(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [modalMedia]);

  useEffect(() => {
    if (!liveScreen || !authenticated) return;
    const timer = setInterval(() => {
      captureScreen();
    }, 2500);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveScreen, authenticated, selectedDeviceId]);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setAuthError("");
    setAuthSubmitting(true);
    try {
      let res: Response;
      if (authTab === "saas_signup") {
        res = await fetch("/api/auth/signup", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            fullName: authFullName,
            email: authEmail,
            password: authPassword,
            plan: authPlan,
          }),
        });
      } else if (authTab === "saas_login") {
        res = await fetch("/api/auth/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email: authEmail, password: authPassword }),
        });
      } else {
        if (!passcode.trim()) {
          setAuthError("Masukkan passcode terlebih dahulu.");
          setAuthSubmitting(false);
          return;
        }
        res = await fetch("/api/auth/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ passcode }),
        });
      }
      const data = await res.json();
      if (!res.ok) {
        setAuthError(data.error || "Autentikasi gagal.");
        return;
      }
      setPasscode("");
      setAuthPassword("");
      setSessionRole(data.role === "viewer" ? "viewer" : "admin");
      setSaasUser(data.user || null);
      setAuthenticated(true);
    } catch {
      setAuthError("Tidak bisa menghubungi server autentikasi.");
    } finally {
      setAuthSubmitting(false);
    }
  }

  function downloadAgentConfig() {
    if (!saasUser?.agentSecret) return;
    const cfg = {
      server_url: typeof window !== "undefined" ? window.location.origin : "https://gatot-web.vercel.app",
      fleet_secret: saasUser.agentSecret,
      device_name: "LAPTOP-SAYA",
    };
    const blob = new Blob([JSON.stringify(cfg, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "gatot_agent.json";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    setAuthenticated(false);
    setMessages([]);
    setScreen(null);
    setCamera(null);
    setLocation(null);
  }

  async function sendCommand(rawText: string) {
    const text = rawText.trim();
    if (!text || sending) return;
    setCommandError("");
    setVoiceError("");

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: "user",
      content: text,
      timestamp: new Date().toISOString(),
    };
    const nextHistory = [...messages, userMsg].slice(-8).map((m) => ({
      role: m.role,
      content: m.content,
    }));

    setMessages((prev) => [...prev, userMsg]);
    setInput("");
    setSending(true);

    try {
      const res = await fetch("/api/command", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text,
          target: targetMode,
          deviceId: selectedDeviceId || undefined,
          history: nextHistory.slice(0, -1),
        }),
      });
      if (res.status === 401) {
        setAuthenticated(false);
        return;
      }
      const data = await res.json();
      if (!res.ok) {
        setCommandError(data.error || "Perintah gagal dijalankan.");
        return;
      }

      const replyMsg: ChatMessage = {
        id: `a-${Date.now()}`,
        role: "assistant",
        content: data.reply || "Selesai.",
        source: data.source,
        model: data.model,
        toolsUsed: Array.isArray(data.toolsUsed) ? data.toolsUsed : [],
        fallbackReason: data.fallbackReason,
        timestamp: data.timestamp || new Date().toISOString(),
      };
      setMessages((prev) => [...prev, replyMsg]);
      const shouldSpeak = voiceReply || handsFreeRef.current;
      if (shouldSpeak && typeof window !== "undefined" && "speechSynthesis" in window) {
        try {
          window.speechSynthesis.cancel();
          const utter = new SpeechSynthesisUtterance(replyMsg.content);
          utter.lang = "id-ID";
          utter.onend = () => {
            if (handsFreeRef.current) {
              setTimeout(() => startVoiceListening(true), 350);
            }
          };
          window.speechSynthesis.speak(utter);
        } catch {
          if (handsFreeRef.current) {
            setTimeout(() => startVoiceListening(true), 500);
          }
        }
      } else if (handsFreeRef.current) {
        setTimeout(() => startVoiceListening(true), 500);
      }
      fetchStatus();
    } catch {
      setCommandError("Koneksi ke server terputus saat mengirim perintah.");
    } finally {
      setSending(false);
    }
  }

  function handleFormSubmit(e: React.FormEvent) {
    e.preventDefault();
    sendCommand(input);
  }

  function startVoiceListening(autoSend: boolean) {
    setVoiceError("");
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const Ctor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!Ctor) {
      setVoiceError("Browser ini belum mendukung input suara Web Speech API.");
      handsFreeRef.current = false;
      setHandsFreeCall(false);
      return;
    }

    const rec = new Ctor();
    rec.lang = "id-ID";
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript?.trim() ?? "";
      if (!transcript) return;
      if (autoSend || handsFreeRef.current) {
        sendCommand(transcript);
      } else {
        setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
      }
    };
    rec.onerror = (event) => {
      if (event.error !== "no-speech") {
        setVoiceError(`Input suara terhenti (${event.error || "izin mikrofon ditolak"}).`);
        handsFreeRef.current = false;
        setHandsFreeCall(false);
      }
      setListening(false);
    };
    rec.onend = () => {
      setListening(false);
    };

    recognitionRef.current = rec;
    setListening(true);
    try {
      rec.start();
    } catch {
      setListening(false);
    }
  }

  function toggleVoice() {
    setVoiceError("");
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }
    startVoiceListening(false);
  }

  function toggleHandsFreeCall() {
    const next = !handsFreeCall;
    handsFreeRef.current = next;
    setHandsFreeCall(next);
    if (next) {
      setVoiceReply(true);
      startVoiceListening(true);
    } else {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {
          // ignore
        }
      }
      setListening(false);
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    }
  }

  async function wakeGatot() {
    setWaking(true);
    setWakeNotice("");
    try {
      const res = await fetch("/api/wake", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deviceId: selectedDeviceId || undefined }),
      });
      if (res.status === 401) {
        setAuthenticated(false);
        return;
      }
      const data = await res.json();
      if (!res.ok) {
        setWakeNotice(data.error || "Gagal membuka Gatot di PC.");
        return;
      }
      setWakeNotice(
        data.status === "focused"
          ? "Jendela Gatot sudah aktif dan ditampilkan ke depan."
          : "Gatot sedang dibuka di layar laptop kamu."
      );
      setTimeout(() => fetchStatus(), 2500);
    } catch {
      setWakeNotice("Tidak bisa menghubungi server wake.");
    } finally {
      setWaking(false);
    }
  }

  async function detectLocation() {
    setLocationLoading(true);
    setLocationError("");
    try {
      const qs = selectedDeviceId
        ? `?deviceId=${encodeURIComponent(selectedDeviceId)}`
        : "";
      const res = await fetch(`/api/location${qs}`, { cache: "no-store" });
      if (res.status === 401) {
        setAuthenticated(false);
        return;
      }
      const data = await res.json();
      if (!res.ok) {
        setLocationError(data.error || "Gagal mendeteksi lokasi laptop.");
        return;
      }
      setLocation(data);
    } catch {
      setLocationError("Gagal menghubungi endpoint lokasi.");
    } finally {
      setLocationLoading(false);
    }
  }

  async function captureCamera() {
    setCameraLoading(true);
    setCameraError("");
    try {
      const qs = selectedDeviceId
        ? `?deviceId=${encodeURIComponent(selectedDeviceId)}`
        : "";
      const res = await fetch(`/api/camera${qs}`, { cache: "no-store" });
      if (res.status === 401) {
        setAuthenticated(false);
        return;
      }
      const data = await res.json();
      if (!res.ok) {
        setCameraError(data.error || "Gagal mengambil foto kamera laptop.");
        return;
      }
      setCamera(data);
    } catch {
      setCameraError("Gagal menghubungi endpoint kamera.");
    } finally {
      setCameraLoading(false);
    }
  }

  async function handleRemoteScreenClick(e: React.MouseEvent<HTMLImageElement>) {
    if (!remoteClickEnabled || !pcOnline) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const xRatio = (e.clientX - rect.left) / Math.max(rect.width, 1);
    const yRatio = (e.clientY - rect.top) / Math.max(rect.height, 1);
    setClickNotice("Mengirim klik ke laptop...");
    try {
      const res = await fetch("/api/device-action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          deviceId: selectedDeviceId || undefined,
          kind: "remote_click",
          payload: {
            x_ratio: xRatio,
            y_ratio: yRatio,
            button: "left",
            monitor_idx: monitorIdx,
          },
        }),
      });
      if (res.status === 401) {
        setAuthenticated(false);
        return;
      }
      const data = await res.json();
      if (!res.ok) {
        setClickNotice(data.error || "Remote click gagal.");
        return;
      }
      setClickNotice(`Klik terkirim ke (${data.x}, ${data.y}).`);
      setTimeout(() => captureScreen(), 500);
    } catch {
      setClickNotice("Gagal mengirim klik ke laptop.");
    }
  }

  async function analyzeScreenWithAi() {
    setAnalyzingScreen(true);
    setScreenError("");
    try {
      const res = await fetch("/api/vision", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          deviceId: selectedDeviceId || undefined,
          image_base64:
            screen && screen.kind !== "screen_record"
              ? screen.image_base64
              : undefined,
          mime: screen?.mime || "image/jpeg",
        }),
      });
      if (res.status === 401) {
        setAuthenticated(false);
        return;
      }
      const data = await res.json();
      if (!res.ok) {
        setScreenError(data.error || "Gagal menganalisis layar.");
        return;
      }
      const visionMsg: ChatMessage = {
        id: `v-${Date.now()}`,
        role: "assistant",
        content: `[Analisis Layar AI]\n${data.reply}`,
        source: "vercel-cloud",
        model: data.model,
        timestamp: data.timestamp || new Date().toISOString(),
      };
      setMessages((prev) => [...prev, visionMsg]);
      setMobileTab("chat");
      if (voiceReply && typeof window !== "undefined" && "speechSynthesis" in window) {
        try {
          window.speechSynthesis.cancel();
          const utter = new SpeechSynthesisUtterance(data.reply);
          utter.lang = "id-ID";
          window.speechSynthesis.speak(utter);
        } catch {
          // ignore
        }
      }
    } catch {
      setScreenError("Gagal menghubungi endpoint AI Vision.");
    } finally {
      setAnalyzingScreen(false);
    }
  }

  async function recordScreen() {
    setScreenRecording(true);
    setScreenError("");
    try {
      const res = await fetch("/api/screen-record", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          deviceId: selectedDeviceId || undefined,
          duration: recordDuration,
          monitor_idx: monitorIdx,
        }),
      });
      if (res.status === 401) {
        setAuthenticated(false);
        return;
      }
      const data = await res.json();
      if (!res.ok) {
        setScreenError(data.error || "Gagal merekam layar PC.");
        return;
      }
      setScreen(data);
    } catch {
      setScreenError("Gagal menghubungi endpoint rekaman layar.");
    } finally {
      setScreenRecording(false);
    }
  }

  async function captureScreen() {
    setScreenLoading(true);
    setScreenError("");
    try {
      const params = new URLSearchParams();
      if (selectedDeviceId) params.set("deviceId", selectedDeviceId);
      params.set("monitor", String(monitorIdx));
      const res = await fetch(`/api/screen?${params.toString()}`, {
        cache: "no-store",
      });
      if (res.status === 401) {
        setAuthenticated(false);
        return;
      }
      const data = await res.json();
      if (!res.ok) {
        setScreenError(data.error || "Gagal mengambil screenshot PC.");
        return;
      }
      setScreen(data);
    } catch {
      setScreenError("Gagal menghubungi endpoint screenshot.");
    } finally {
      setScreenLoading(false);
    }
  }

  if (authLoading) {
    return (
      <main className="gate-shell">
        <section className="gate-card" aria-busy="true">
          <div className="gate-brand">Gatot MARK XXXIX</div>
          <h1 className="gate-title">Memeriksa sesi</h1>
          <p className="gate-desc">Menghubungkan ke server konsol...</p>
        </section>
      </main>
    );
  }

  if (!authenticated) {
    return (
      <main className="gate-shell">
        <form className="gate-card" onSubmit={handleLogin}>
          <div className="gate-brand">Gatot Remote Fleet SaaS</div>
          <h1 className="gate-title">
            {authTab === "saas_signup"
              ? "Daftar Akun SaaS"
              : authTab === "saas_login"
              ? "Masuk ke Konsol Gatot"
              : "Akses Passcode Cepat"}
          </h1>
          <div className="rail-tabs" role="tablist" aria-label="Metode masuk">
            <button
              type="button"
              role="tab"
              className="rail-tab"
              aria-selected={authTab === "saas_login"}
              onClick={() => {
                setAuthTab("saas_login");
                setAuthError("");
              }}
            >
              Email SaaS
            </button>
            <button
              type="button"
              role="tab"
              className="rail-tab"
              aria-selected={authTab === "saas_signup"}
              onClick={() => {
                setAuthTab("saas_signup");
                setAuthError("");
              }}
            >
              Daftar Baru
            </button>
            <button
              type="button"
              role="tab"
              className="rail-tab"
              aria-selected={authTab === "passcode"}
              onClick={() => {
                setAuthTab("passcode");
                setAuthError("");
              }}
            >
              Passcode
            </button>
          </div>

          {authTab === "passcode" ? (
            <div className="field-group">
              <label htmlFor="passcode-input" className="field-label">
                Passcode Owner / Viewer
              </label>
              <input
                id="passcode-input"
                type="password"
                className="text-input"
                placeholder="Masukkan passcode"
                autoComplete="current-password"
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                disabled={authSubmitting}
              />
            </div>
          ) : (
            <>
              {authTab === "saas_signup" && (
                <div className="field-group">
                  <label htmlFor="saas-name" className="field-label">
                    Nama Lengkap
                  </label>
                  <input
                    id="saas-name"
                    type="text"
                    required
                    className="text-input"
                    placeholder="Nama kamu"
                    value={authFullName}
                    onChange={(e) => setAuthFullName(e.target.value)}
                    disabled={authSubmitting}
                  />
                </div>
              )}
              <div className="field-group">
                <label htmlFor="saas-email" className="field-label">
                  Email Akun
                </label>
                <input
                  id="saas-email"
                  type="email"
                  required
                  className="text-input"
                  placeholder="nama@email.com"
                  autoComplete="email"
                  value={authEmail}
                  onChange={(e) => setAuthEmail(e.target.value)}
                  disabled={authSubmitting}
                />
              </div>
              <div className="field-group">
                <label htmlFor="saas-pass" className="field-label">
                  Password
                </label>
                <input
                  id="saas-pass"
                  type="password"
                  required
                  minLength={8}
                  className="text-input"
                  placeholder="Minimal 8 karakter"
                  autoComplete={authTab === "saas_signup" ? "new-password" : "current-password"}
                  value={authPassword}
                  onChange={(e) => setAuthPassword(e.target.value)}
                  disabled={authSubmitting}
                />
              </div>
              {authTab === "saas_signup" && (
                <div className="field-group">
                  <label htmlFor="saas-plan" className="field-label">
                    Paket SaaS
                  </label>
                  <select
                    id="saas-plan"
                    className="device-select"
                    value={authPlan}
                    onChange={(e) => setAuthPlan(e.target.value)}
                    disabled={authSubmitting}
                  >
                    <option value="personal">Personal (2 Laptop)</option>
                    <option value="power">Power User (5 Laptop)</option>
                    <option value="team">Team / Office (25 Laptop)</option>
                  </select>
                </div>
              )}
            </>
          )}

          {authError && (
            <div className="error-banner" role="alert">
              {authError}
            </div>
          )}
          <button
            type="submit"
            className="btn-primary"
            disabled={authSubmitting}
          >
            {authSubmitting
              ? "Memverifikasi..."
              : authTab === "saas_signup"
              ? "Buat Akun & Masuk"
              : "Buka Konsol Gatot"}
          </button>
        </form>
      </main>
    );
  }

  const metrics = status?.metrics;
  const pcOnline = Boolean(status?.online);
  const monitorCount = Math.max(1, status?.systemInfo?.monitor_count ?? 1);

  const paletteActions: PaletteAction[] = [
    {
      id: "remote-desktop",
      label: "Buka Fullscreen Remote Desktop (Ala TeamViewer)",
      category: "Remote",
      keywords: "teamviewer anydesk remote desktop fullscreen kontrol layar",
      disabled: !pcOnline,
      run: () => setRemoteDesktopOpen(true),
    },
    {
      id: "screen",
      label: "Ambil Screenshot Layar PC",
      category: "Monitor",
      keywords: "layar screenshot foto monitor",
      disabled: !pcOnline,
      run: () => {
        setMobileTab("monitor");
        setRailTab("monitor");
        captureScreen();
      },
    },
    {
      id: "record",
      label: `Rekam Layar PC (${recordDuration} detik)`,
      category: "Monitor",
      keywords: "rekam video aktivitas layar",
      disabled: !pcOnline,
      run: () => {
        setMobileTab("monitor");
        setRailTab("monitor");
        recordScreen();
      },
    },
    {
      id: "vision",
      label: "Tanya AI Analisis Layar Ini",
      category: "AI Vision",
      keywords: "ai vision baca layar error",
      disabled: !pcOnline && !screen,
      run: () => analyzeScreenWithAi(),
    },
    {
      id: "camera",
      label: "Buka Kamera Laptop",
      category: "Monitor",
      keywords: "kamera webcam foto",
      disabled: !pcOnline,
      run: () => {
        setMobileTab("monitor");
        setRailTab("monitor");
        captureCamera();
      },
    },
    {
      id: "location",
      label: "Deteksi Lokasi Laptop",
      category: "Monitor",
      keywords: "lokasi gps maps peta wifi",
      disabled: !pcOnline,
      run: () => {
        setMobileTab("monitor");
        setRailTab("monitor");
        detectLocation();
      },
    },
    {
      id: "wake",
      label: "Buka Gatot Desktop di PC",
      category: "Monitor",
      keywords: "buka gatot wake desktop",
      disabled: !pcOnline,
      run: () => wakeGatot(),
    },
    {
      id: "tab-ai",
      label: "Buka Tab AI Pro (Computer-Use, Second Brain, Rules, Winget)",
      category: "Navigasi",
      keywords: "ai pro computer use second brain rag rules watchdog winget queue briefing transfer",
      run: () => {
        setMobileTab("monitor");
        setRailTab("ai");
      },
    },
    {
      id: "tab-tools",
      label: "Buka Tab Tools (Keyboard, Media, Fokus, Shell)",
      category: "Navigasi",
      keywords: "tools keyboard media fokus cleanup powershell makro",
      run: () => {
        setMobileTab("monitor");
        setRailTab("tools");
      },
    },
    {
      id: "tab-proc",
      label: "Buka Tab Proses & Aktivitas Aplikasi",
      category: "Navigasi",
      keywords: "proses ram kill aktivitas",
      run: () => {
        setMobileTab("monitor");
        setRailTab("processes");
      },
    },
    {
      id: "tab-file",
      label: "Buka Tab File Manager, Clipboard & Backup",
      category: "Navigasi",
      keywords: "file folder clipboard backup zip cari",
      run: () => {
        setMobileTab("monitor");
        setRailTab("files");
      },
    },
    {
      id: "tab-fleet",
      label: "Buka Tab Fleet, Jadwal, Broadcast & OTA Update",
      category: "Navigasi",
      keywords: "fleet jadwal broadcast wol update alert telegram",
      run: () => {
        setMobileTab("monitor");
        setRailTab("fleet");
      },
    },
  ];

  function buildSparklinePoints(values: number[]): string {
    if (values.length < 2) return "";
    const w = 260;
    const h = 48;
    return values
      .map((v, i) => {
        const x = (i / (values.length - 1)) * w;
        const clamped = Math.max(0, Math.min(100, v));
        const y = h - (clamped / 100) * (h - 6) - 3;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(" ");
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand-block">
            <div className="brand-mark" aria-hidden="true">
              GT
            </div>
            <div>
              <h1 className="brand-title">Gatot Remote Console</h1>
              <div className="brand-sub">
                {status?.pcName
                  ? `${status.pcName} (${status.os || "Windows"})`
                  : "Mode Hybrid Vercel + Local Bridge"}
              </div>
            </div>
          </div>

          <div className="topbar-actions">
            {status?.devices && status.devices.length > 0 && (
              <>
                <label htmlFor="device-select" hidden>
                  Pilih laptop target
                </label>
                <select
                  id="device-select"
                  className="device-select"
                  value={selectedDeviceId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setSelectedDeviceId(nextId);
                    setScreen(null);
                    setCamera(null);
                    setLocation(null);
                    fetchStatus(nextId);
                  }}
                >
                  {status.devices.map((dev) => (
                    <option key={dev.id} value={dev.id}>
                      {dev.name} ({dev.online ? "Online" : "Offline"})
                    </option>
                  ))}
                </select>
              </>
            )}
            {saasUser && (
              <button
                type="button"
                className="btn-secondary"
                onClick={downloadAgentConfig}
                title={`Paket ${saasUser.plan} (maks ${saasUser.deviceLimit} laptop)`}
              >
                Unduh Config Agent ({saasUser.plan})
              </button>
            )}
            {sessionRole === "viewer" && (
              <div className="status-pill" aria-live="polite">
                <span>Mode Viewer (Read-Only)</span>
              </div>
            )}
            <div className="status-pill" aria-live="polite">
              <span
                className={`status-dot ${pcOnline ? "online" : "offline"}`}
                aria-hidden="true"
              />
              <span>
                {statusLoading && !status
                  ? "Memeriksa PC..."
                  : pcOnline
                  ? "PC Online"
                  : "PC Offline (Cloud Siaga)"}
              </span>
            </div>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => setPaletteOpen(true)}
            >
              Cari Aksi (Ctrl+K)
            </button>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => fetchStatus()}
              disabled={statusLoading}
            >
              {statusLoading ? "Menyegarkan..." : "Segarkan"}
            </button>
            {passcodeRequired && (
              <button
                type="button"
                className="btn-secondary"
                onClick={handleLogout}
              >
                Keluar
              </button>
            )}
          </div>
        </div>
      </header>

      <nav className="mobile-tabs" aria-label="Pilih tampilan">
        <button
          type="button"
          className="tab-btn"
          aria-selected={mobileTab === "chat"}
          onClick={() => setMobileTab("chat")}
        >
          Perintah Gatot
        </button>
        <button
          type="button"
          className="tab-btn"
          aria-selected={mobileTab === "monitor"}
          onClick={() => setMobileTab("monitor")}
        >
          Status PC &amp; Layar
        </button>
      </nav>

      <main className="workspace">
        <section
          className={`command-panel ${
            mobileTab !== "chat" ? "panel-hidden-mobile" : ""
          }`}
          aria-label="Percakapan dan perintah Gatot"
        >
          <div className="command-toolbar">
            <div className="mode-group" role="group" aria-label="Target eksekusi">
              <button
                type="button"
                className="mode-btn"
                aria-pressed={targetMode === "auto"}
                onClick={() => setTargetMode("auto")}
              >
                Auto (PC lalu Cloud)
              </button>
              <button
                type="button"
                className="mode-btn"
                aria-pressed={targetMode === "pc"}
                onClick={() => setTargetMode("pc")}
              >
                Khusus PC Lokal
              </button>
              <button
                type="button"
                className="mode-btn"
                aria-pressed={targetMode === "cloud"}
                onClick={() => setTargetMode("cloud")}
              >
                Gemini Cloud
              </button>
              <button
                type="button"
                className="mode-btn"
                aria-pressed={voiceReply}
                onClick={() => {
                  const next = !voiceReply;
                  setVoiceReply(next);
                  if (!next && typeof window !== "undefined" && "speechSynthesis" in window) {
                    window.speechSynthesis.cancel();
                  }
                }}
              >
                {voiceReply ? "Suara Balasan: Aktif" : "Suara Balasan"}
              </button>
              {speechSupported && (
                <button
                  type="button"
                  className={handsFreeCall ? "btn-danger" : "mode-btn"}
                  aria-pressed={handsFreeCall}
                  onClick={toggleHandsFreeCall}
                >
                  {handsFreeCall ? "Akhiri Telepon" : "Mode Telepon"}
                </button>
              )}
              {messages.length > 0 && (
                <button
                  type="button"
                  className="mode-btn"
                  onClick={async () => {
                    await fetch("/api/chat", { method: "DELETE" }).catch(() => {});
                    setMessages([]);
                  }}
                >
                  Hapus Chat
                </button>
              )}
            </div>
            <div className="brand-sub mono">
              Model: {status?.model || "gemini-4-carbon"}
            </div>
          </div>

          <div className="messages-scroll">
            {!pcOnline && status?.error && (
              <div className="info-banner" role="status">
                {status.error}
                {status.geminiFallbackReady
                  ? " Mode Auto akan otomatis memakai Gemini Cloud."
                  : " Isi GEMINI_API_KEY di Vercel agar fallback cloud aktif."}
              </div>
            )}

            {messages.length === 0 ? (
              <div className="empty-state">
                <h2 className="empty-title">Kirim perintah pertama ke Gatot</h2>
                <p className="empty-desc">
                  Saat PC lokal online, Gatot bisa membuka aplikasi, mengatur
                  volume, membaca file, dan menjalankan tool Windows. Saat PC
                  offline, mode Auto otomatis beralih ke Gemini Cloud.
                </p>
                <div className="quick-grid">
                  {QUICK_COMMANDS.map((cmd) => (
                    <button
                      key={cmd}
                      type="button"
                      className="quick-chip"
                      onClick={() => sendCommand(cmd)}
                      disabled={sending}
                    >
                      {cmd}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((msg) => (
                <article key={msg.id} className={`msg-row ${msg.role}`}>
                  <div className="msg-meta">
                    <span>{msg.role === "user" ? "Kamu" : "Gatot"}</span>
                    {msg.source && (
                      <span className="mono">
                        {msg.source === "pc-bridge" ? "PC Bridge" : "Cloud Fallback"}
                      </span>
                    )}
                    {msg.model && <span className="mono">{msg.model}</span>}
                    <span className="mono">{formatClock(msg.timestamp)}</span>
                  </div>
                  <div className="msg-bubble">{msg.content}</div>
                  {msg.fallbackReason && (
                    <div className="brand-sub">Catatan: {msg.fallbackReason}</div>
                  )}
                  {msg.toolsUsed && msg.toolsUsed.length > 0 && (
                    <div className="tools-list">
                      {msg.toolsUsed.map((tool, idx) => (
                        <div key={`${msg.id}-t-${idx}`} className="tool-item mono">
                          <strong>{tool.name}</strong>: {tool.result}
                        </div>
                      ))}
                    </div>
                  )}
                </article>
              ))
            )}

            {sending && (
              <div className="info-banner" role="status">
                Mengirim perintah ke{" "}
                {targetMode === "cloud"
                  ? "Gemini Cloud"
                  : pcOnline
                  ? "PC Bridge"
                  : "server"}
                ...
              </div>
            )}

            {commandError && (
              <div className="error-banner" role="alert">
                {commandError}
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          <form className="composer" onSubmit={handleFormSubmit}>
            {voiceError && (
              <div className="error-banner" role="alert">
                {voiceError}
              </div>
            )}
            <div className="composer-row">
              <label htmlFor="command-input" className="field-label" hidden>
                Perintah untuk Gatot
              </label>
              <input
                id="command-input"
                type="text"
                className="composer-input"
                placeholder="Ketik perintah, misalnya: Buka Notepad atau cek cuaca..."
                value={input}
                onChange={(e) => setInput(e.target.value)}
                disabled={sending}
              />
              <button
                type="button"
                className={listening ? "btn-danger" : "btn-secondary"}
                onClick={toggleVoice}
                disabled={!speechSupported || sending}
                aria-pressed={listening}
                aria-label={
                  listening ? "Hentikan input suara" : "Mulai input suara"
                }
              >
                {listening ? "Stop Mic" : "Mic"}
              </button>
              <button
                type="submit"
                className="btn-primary"
                disabled={sending || !input.trim()}
              >
                {sending ? "Proses..." : "Kirim"}
              </button>
            </div>
            <div className="composer-hint">
              {speechSupported
                ? "Tekan Mic untuk dikte suara bahasa Indonesia, lalu tekan Kirim."
                : "Input suara hanya tersedia di browser yang mendukung Web Speech API (Chrome/Edge/Safari)."}
            </div>
          </form>
        </section>

        <aside
          className={`monitor-panel ${
            mobileTab !== "monitor" ? "panel-hidden-mobile" : ""
          }`}
          aria-label="Monitor PC, proses, file, dan manajemen fleet"
        >
          <div className="rail-tabs" role="tablist" aria-label="Panel kontrol PC">
            <button
              type="button"
              role="tab"
              className="rail-tab"
              aria-selected={railTab === "monitor"}
              onClick={() => setRailTab("monitor")}
            >
              Monitor
            </button>
            <button
              type="button"
              role="tab"
              className="rail-tab"
              aria-selected={railTab === "tools"}
              onClick={() => setRailTab("tools")}
            >
              Tools
            </button>
            <button
              type="button"
              role="tab"
              className="rail-tab"
              aria-selected={railTab === "ai"}
              onClick={() => setRailTab("ai")}
            >
              AI Pro
            </button>
            <button
              type="button"
              role="tab"
              className="rail-tab"
              aria-selected={railTab === "processes"}
              onClick={() => setRailTab("processes")}
            >
              Proses
            </button>
            <button
              type="button"
              role="tab"
              className="rail-tab"
              aria-selected={railTab === "files"}
              onClick={() => setRailTab("files")}
            >
              File
            </button>
            <button
              type="button"
              role="tab"
              className="rail-tab"
              aria-selected={railTab === "fleet"}
              onClick={() => setRailTab("fleet")}
            >
              Fleet
            </button>
          </div>

          {railTab === "ai" && (
            <ProAiPanel
              deviceId={selectedDeviceId}
              pcOnline={pcOnline}
              devices={status?.devices ?? []}
              clipboardHistory={status?.clipboardHistory ?? []}
              isViewer={sessionRole === "viewer"}
              onUnauthorized={() => setAuthenticated(false)}
            />
          )}

          {railTab === "tools" && (
            <ToolsPanel
              deviceId={selectedDeviceId}
              pcOnline={pcOnline}
              onRunChatCommand={(cmd) => {
                setMobileTab("chat");
                sendCommand(cmd);
              }}
              onUnauthorized={() => setAuthenticated(false)}
            />
          )}

          {railTab === "processes" && (
            <ProcessesAndActivityTab
              deviceId={selectedDeviceId}
              pcOnline={pcOnline}
              processes={status?.processes ?? []}
              activity={status?.activity ?? []}
              onAskAiSummary={(prompt) => {
                setMobileTab("chat");
                sendCommand(prompt);
              }}
              onRefresh={() => fetchStatus()}
              onUnauthorized={() => setAuthenticated(false)}
            />
          )}

          {railTab === "files" && (
            <FileManagerTab
              deviceId={selectedDeviceId}
              pcOnline={pcOnline}
              onUnauthorized={() => setAuthenticated(false)}
            />
          )}

          {railTab === "fleet" && (
            <FleetAndAlertsTab
              devices={status?.devices ?? []}
              selectedDeviceId={selectedDeviceId}
              auditLogs={status?.auditLogs ?? []}
              onSelectDevice={(id) => {
                setSelectedDeviceId(id);
                setRailTab("monitor");
                fetchStatus(id);
              }}
              onRefresh={() => fetchStatus()}
              onUnauthorized={() => setAuthenticated(false)}
            />
          )}

          {railTab === "monitor" && (
            <>
          <section className="side-card">
            <div className="side-header">
              <h2 className="side-title">Telemetri PC Lokal</h2>
              <span className="brand-sub mono">
                {status?.checkedAt ? formatClock(status.checkedAt) : "--"}
              </span>
            </div>
            <div className="screen-actions">
              <button
                type="button"
                className="btn-primary"
                onClick={wakeGatot}
                disabled={waking || !pcOnline}
              >
                {waking
                  ? "Membuka Gatot..."
                  : status?.gatotUiOpen
                  ? "Tampilkan Gatot di PC"
                  : "Buka Gatot di PC"}
              </button>
            </div>
            {status?.paused && (
              <div className="error-banner" role="status">
                Mode Privasi aktif di System Tray laptop: perintah remote sedang dijeda sementara.
              </div>
            )}
            {wakeNotice && (
              <div className="info-banner" role="status">
                {wakeNotice}
              </div>
            )}
            <div className="metrics-grid">
              <div className="metric-box">
                <span className="metric-label">CPU</span>
                <span className="metric-val mono">
                  {metrics ? `${metrics.cpu}%` : "--"}
                </span>
              </div>
              <div className="metric-box">
                <span className="metric-label">RAM</span>
                <span className="metric-val mono">
                  {metrics ? `${metrics.mem}%` : "--"}
                </span>
              </div>
              <div className="metric-box">
                <span className="metric-label">GPU</span>
                <span className="metric-val mono">
                  {metrics && metrics.gpu >= 0 ? `${metrics.gpu}%` : "--"}
                </span>
              </div>
              <div className="metric-box">
                <span className="metric-label">Baterai</span>
                <span className="metric-val mono">
                  {status?.battery?.present && status.battery.percent !== null
                    ? `${status.battery.percent}%${
                        status.battery.plugged ? " (Cas)" : ""
                      }`
                    : metrics
                    ? `${metrics.net} MB/s`
                    : "--"}
                </span>
              </div>
            </div>
            {metricHistory.length >= 2 && (
              <div className="metric-box">
                <div className="side-header">
                  <span className="metric-label">
                    Tren CPU (Cyan) &amp; RAM (Amber) sesi ini
                  </span>
                  <span className="metric-label mono">
                    {metricHistory.length} titik
                  </span>
                </div>
                <svg
                  viewBox="0 0 260 48"
                  width="260"
                  height="48"
                  style={{ width: "100%", height: "48px" }}
                  role="img"
                  aria-label="Grafik tren penggunaan CPU dan RAM sesi ini"
                >
                  <polyline
                    fill="none"
                    stroke="#22c1dc"
                    strokeWidth="2"
                    points={buildSparklinePoints(metricHistory.map((m) => m.cpu))}
                  />
                  <polyline
                    fill="none"
                    stroke="#f2a65a"
                    strokeWidth="2"
                    points={buildSparklinePoints(metricHistory.map((m) => m.mem))}
                  />
                </svg>
              </div>
            )}
            {status?.systemInfo && (
              <div className="loc-details">
                <div>
                  <strong>Hardware:</strong> {status.systemInfo.ram_total_gb ?? "--"} GB RAM
                  {status.systemInfo.monitor_count
                    ? ` | ${status.systemInfo.monitor_count} monitor`
                    : ""}
                  {status.systemInfo.uptime_hours !== undefined
                    ? ` | Uptime ${status.systemInfo.uptime_hours} jam`
                    : ""}
                </div>
                <div className="mono">
                  <strong>Jaringan:</strong> IP {status.systemInfo.local_ip || "--"} | MAC{" "}
                  {status.systemInfo.mac_address || "--"}
                  {status.systemInfo.wifi_ssid ? ` | Wi-Fi ${status.systemInfo.wifi_ssid}` : ""}
                </div>
                {status.systemInfo.focus_active && (
                  <div className="info-banner" role="status">
                    Mode Fokus sedang aktif (sisa {status.systemInfo.focus_remaining_min} menit).
                  </div>
                )}
                {status.systemInfo.disks && status.systemInfo.disks.length > 0 && (
                  <div className="mono">
                    <strong>Disk:</strong>{" "}
                    {status.systemInfo.disks
                      .map((d) => `${d.mount} ${d.used_pct}% (sisa ${d.free_gb}/${d.total_gb} GB)`)
                      .join(" | ")}
                  </div>
                )}
              </div>
            )}
          </section>

          <QuickControlsCard
            deviceId={selectedDeviceId}
            pcOnline={pcOnline}
            onUnauthorized={() => setAuthenticated(false)}
          />

          <section className="side-card">
            <div className="side-header">
              <h2 className="side-title">Layar PC (Foto, Rekam &amp; Live)</h2>
              <span className="brand-sub mono">
                {screen ? formatClock(screen.captured_at) : "Belum diambil"}
              </span>
            </div>

            <div className={`screen-frame ${screen ? "has-image" : ""}`}>
              {screen ? (
                <img
                  src={`data:${screen.mime};base64,${screen.image_base64}`}
                  alt={
                    screen.kind === "screen_record"
                      ? `Rekaman layar PC ${screen.duration_sec} detik pada ${formatClock(screen.captured_at)}`
                      : `Tangkapan layar PC pada ${formatClock(screen.captured_at)}`
                  }
                  width={screen.width}
                  height={screen.height}
                  className={remoteClickEnabled ? "clickable-screen" : undefined}
                  onClick={handleRemoteScreenClick}
                />
              ) : (
                <span>
                  {pcOnline
                    ? "Klik Ambil Layar untuk foto, Rekam Layar untuk klip, atau Live untuk pantau otomatis."
                    : "Screenshot dan rekaman layar hanya tersedia saat PC lokal sedang online."}
                </span>
              )}
            </div>

            {clickNotice && (
              <div className="info-banner" role="status">
                {clickNotice}
              </div>
            )}

            {screen?.kind === "screen_record" && (
              <div className="brand-sub mono">
                Rekaman layar saja (tanpa kamera): {screen.duration_sec} dtk,{" "}
                {screen.fps} fps, {screen.size_kb} KB
              </div>
            )}

            {screenError && (
              <div className="error-banner" role="alert">
                {screenError}
              </div>
            )}

            <div className="screen-actions">
              <button
                type="button"
                className="btn-primary"
                onClick={() => setRemoteDesktopOpen(true)}
                disabled={!pcOnline}
              >
                Remote Desktop (Fullscreen)
              </button>
              <button
                type="button"
                className="btn-secondary"
                onClick={captureScreen}
                disabled={screenLoading || screenRecording || !pcOnline}
              >
                {screenLoading ? "Mengambil..." : "Ambil Layar"}
              </button>
              <label htmlFor="monitor-select" hidden>
                Pilih monitor PC
              </label>
              <select
                id="monitor-select"
                className="device-select"
                value={monitorIdx}
                onChange={(e) => setMonitorIdx(Number(e.target.value))}
                disabled={!pcOnline}
              >
                {Array.from({ length: monitorCount }, (_, idx) => (
                  <option key={idx + 1} value={idx + 1}>
                    Monitor {idx + 1}
                  </option>
                ))}
                {monitorCount > 1 && <option value={0}>Semua Monitor</option>}
              </select>
              <button
                type="button"
                className="btn-secondary"
                aria-pressed={liveScreen}
                disabled={!pcOnline || screenRecording}
                onClick={() => {
                  const next = !liveScreen;
                  setLiveScreen(next);
                  if (next) captureScreen();
                }}
              >
                {liveScreen ? "Stop Live" : "Mode Live"}
              </button>
              <button
                type="button"
                className="btn-secondary"
                aria-pressed={remoteClickEnabled}
                disabled={!pcOnline || !screen}
                onClick={() => {
                  setRemoteClickEnabled((v) => !v);
                  setClickNotice("");
                }}
              >
                {remoteClickEnabled ? "Remote Click: Aktif" : "Remote Click"}
              </button>
              <label htmlFor="record-duration" hidden>
                Durasi rekam layar
              </label>
              <select
                id="record-duration"
                className="device-select"
                value={recordDuration}
                onChange={(e) => setRecordDuration(Number(e.target.value))}
                disabled={screenRecording || !pcOnline}
              >
                <option value={5}>5 detik</option>
                <option value={10}>10 detik</option>
                <option value={15}>15 detik</option>
              </select>
              <button
                type="button"
                className="btn-secondary"
                onClick={analyzeScreenWithAi}
                disabled={analyzingScreen || (!pcOnline && !screen)}
              >
                {analyzingScreen ? "Menganalisis..." : "Tanya AI Layar Ini"}
              </button>
              <button
                type="button"
                className="btn-secondary"
                onClick={recordScreen}
                disabled={screenLoading || screenRecording || !pcOnline}
              >
                {screenRecording
                  ? `Merekam (${recordDuration} dtk)...`
                  : "Rekam Layar"}
              </button>
              {screen && (
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() =>
                    setModalMedia({
                      title:
                        screen.kind === "screen_record"
                          ? `Rekaman Layar PC (${screen.duration_sec} dtk, ${screen.width}x${screen.height})`
                          : `Layar PC (${screen.width}x${screen.height})`,
                      shot: screen,
                    })
                  }
                >
                  Perbesar
                </button>
              )}
              {screen?.kind === "screen_record" && (
                <a
                  href={`data:${screen.mime};base64,${screen.image_base64}`}
                  download={`gatot-screen-${Date.now()}.webp`}
                  className="btn-secondary"
                >
                  Unduh
                </a>
              )}
            </div>
          </section>

          <section className="side-card">
            <div className="side-header">
              <h2 className="side-title">Kamera Laptop (On-Demand)</h2>
              <span className="brand-sub mono">
                {camera ? formatClock(camera.captured_at) : "Belum diambil"}
              </span>
            </div>

            <div className={`screen-frame ${camera ? "has-image" : ""}`}>
              {camera ? (
                <img
                  src={`data:${camera.mime};base64,${camera.image_base64}`}
                  alt={`Foto kamera laptop pada ${formatClock(camera.captured_at)}`}
                  width={camera.width}
                  height={camera.height}
                />
              ) : (
                <span>
                  {pcOnline
                    ? "Klik Buka Kamera untuk memotret pengguna di depan laptop."
                    : "Kamera hanya tersedia saat PC lokal sedang online."}
                </span>
              )}
            </div>

            {cameraError && (
              <div className="error-banner" role="alert">
                {cameraError}
              </div>
            )}

            <div className="screen-actions">
              <button
                type="button"
                className="btn-primary"
                onClick={captureCamera}
                disabled={cameraLoading || !pcOnline}
              >
                {cameraLoading ? "Mengambil foto..." : "Buka Kamera"}
              </button>
              {camera && (
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() =>
                    setModalMedia({
                      title: `Kamera Laptop (${camera.width}x${camera.height})`,
                      shot: camera,
                    })
                  }
                >
                  Perbesar
                </button>
              )}
            </div>
          </section>

          <section className="side-card">
            <div className="side-header">
              <h2 className="side-title">Lokasi Laptop</h2>
              <span className="brand-sub mono">
                {location ? formatClock(location.captured_at) : "Belum dicek"}
              </span>
            </div>

            <div className={`screen-frame ${location ? "has-image" : ""}`}>
              {location ? (
                <iframe
                  title="Peta lokasi laptop"
                  width={640}
                  height={360}
                  loading="lazy"
                  src={`https://www.openstreetmap.org/export/embed.html?bbox=${
                    location.longitude - 0.015
                  },${location.latitude - 0.01},${
                    location.longitude + 0.015
                  },${location.latitude + 0.01}&layer=mapnik&marker=${
                    location.latitude
                  },${location.longitude}`}
                />
              ) : (
                <span>
                  {pcOnline
                    ? "Klik Deteksi Lokasi untuk melihat posisi laptop di peta."
                    : "Deteksi lokasi hanya tersedia saat PC lokal sedang online."}
                </span>
              )}
            </div>

            {location && (
              <div className="loc-details">
                <div>
                  <strong>Area:</strong>{" "}
                  {[location.city, location.region, location.country]
                    .filter(Boolean)
                    .join(", ") || "Tidak diketahui"}
                </div>
                <div className="mono">
                  <strong>Koordinat:</strong> {location.latitude},{" "}
                  {location.longitude}
                  {location.accuracy_m ? ` (±${location.accuracy_m}m)` : ""}
                </div>
                <div>
                  <strong>Wi-Fi:</strong>{" "}
                  {location.wifi_ssid || "Tidak terhubung Wi-Fi"}
                  {typeof location.wifi_ap_count === "number" &&
                  location.wifi_ap_count > 0
                    ? ` (${location.wifi_ap_count} router terdeteksi)`
                    : ""}
                </div>
                <div>
                  <strong>Sumber:</strong>{" "}
                  {location.source === "google-wifi-geolocation"
                    ? "Google Wi-Fi Geolocation (Presisi Tinggi)"
                    : location.source === "windows-location"
                    ? "Windows 11 Location Service (GPS/Wi-Fi)"
                    : "IP Geolocation (perkiraan area ISP)"}
                  {location.isp ? ` - ${location.isp}` : ""}
                </div>
                {location.hint && (
                  <div className="info-banner" role="status">
                    {location.hint}
                  </div>
                )}
              </div>
            )}

            {locationError && (
              <div className="error-banner" role="alert">
                {locationError}
              </div>
            )}

            <div className="screen-actions">
              <button
                type="button"
                className="btn-primary"
                onClick={detectLocation}
                disabled={locationLoading || !pcOnline}
              >
                {locationLoading ? "Mendeteksi..." : "Deteksi Lokasi"}
              </button>
              {location && (
                <a
                  href={location.maps_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-secondary"
                >
                  Buka Google Maps
                </a>
              )}
            </div>
          </section>

          <section className="side-card">
            <div className="side-header">
              <h2 className="side-title">Log Bridge Terbaru</h2>
              <span className="brand-sub mono">
                {status?.logs?.length ?? 0} entri
              </span>
            </div>
            {status?.logs && status.logs.length > 0 ? (
              <div className="log-list">
                {[...status.logs].reverse().slice(0, 15).map((item, idx) => (
                  <div key={`${item.ts}-${idx}`} className="log-row mono">
                    <strong>[{item.source}]</strong> {item.text}
                  </div>
                ))}
              </div>
            ) : (
              <div className="brand-sub">
                Belum ada log dari PC bridge. Kirim perintah atau nyalakan
                gatot_bridge.py di PC.
              </div>
            )}
          </section>
            </>
          )}
        </aside>
      </main>

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        actions={paletteActions}
      />

      <RemoteDesktopModal
        open={remoteDesktopOpen}
        onClose={() => setRemoteDesktopOpen(false)}
        deviceId={selectedDeviceId}
        deviceName={status?.pcName || "PC"}
        monitorIdx={monitorIdx}
        isViewer={sessionRole === "viewer"}
        onUnauthorized={() => setAuthenticated(false)}
      />

      {modalMedia && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={`Pratinjau ${modalMedia.title}`}
          onClick={() => setModalMedia(null)}
        >
          <div className="modal-box" onClick={(e) => e.stopPropagation()}>
            <div className="side-header">
              <h2 className="side-title">{modalMedia.title}</h2>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setModalMedia(null)}
              >
                Tutup (Esc)
              </button>
            </div>
            <div className="modal-img-wrap">
              <img
                src={`data:${modalMedia.shot.mime};base64,${modalMedia.shot.image_base64}`}
                alt={modalMedia.title}
                width={modalMedia.shot.width}
                height={modalMedia.shot.height}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
