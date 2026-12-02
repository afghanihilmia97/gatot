export interface BridgeMetrics {
  cpu: number;
  mem: number;
  net: number;
  gpu: number;
  tmp: number;
}

export interface BridgeLogEntry {
  ts: string;
  source: string;
  text: string;
}

export interface ChatHistoryItem {
  role: "user" | "assistant";
  content: string;
}

export function getBridgeConfig() {
  const url = (process.env.GATOT_BRIDGE_URL ?? "").trim().replace(/\/+$/, "");
  const secret = (process.env.GATOT_BRIDGE_SECRET ?? "").trim();
  const geminiKey = (process.env.GEMINI_API_KEY ?? "").trim();
  const geminiModel = (process.env.GEMINI_MODEL ?? "gemini-4-carbon").trim();
  return {
    bridgeUrl: url,
    bridgeSecret: secret,
    bridgeConfigured: Boolean(url && secret),
    geminiKey,
    geminiModel,
    geminiFallbackReady: Boolean(geminiKey),
  };
}

export async function fetchBridge(
  path: string,
  options: { method?: "GET" | "POST"; body?: unknown; timeoutMs?: number } = {}
) {
  const { bridgeUrl, bridgeSecret, bridgeConfigured } = getBridgeConfig();
  if (!bridgeConfigured) {
    throw new Error("GATOT_BRIDGE_URL atau GATOT_BRIDGE_SECRET belum diatur di Vercel.");
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 8000);

  try {
    const res = await fetch(`${bridgeUrl}${path}`, {
      method: options.method ?? "GET",
      headers: {
        Authorization: `Bearer ${bridgeSecret}`,
        "Content-Type": "application/json",
      },
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: controller.signal,
      cache: "no-store",
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.error || `Bridge HTTP ${res.status}`);
    }
    return data;
  } finally {
    clearTimeout(timer);
  }
}

const CLOUD_MODEL_FALLBACKS = [
  "gemini-4-carbon",
  "gemini-4-neon",
  "gemini-4-hydrogen",
  "gemini-3.5-flash-lite",
  "gemini-2.5-flash",
  "gemini-2.5-flash-lite",
];

function isFallbackStatus(status: number, message: string): boolean {
  if (status === 429 || status === 404 || status === 403 || status === 503) {
    return true;
  }
  const lower = message.toLowerCase();
  return (
    lower.includes("quota") ||
    lower.includes("resource_exhausted") ||
    lower.includes("not found") ||
    lower.includes("limit: 0")
  );
}

export async function callGeminiCloudFallback(
  text: string,
  history: ChatHistoryItem[]
): Promise<{ reply: string; model: string }> {
  const { geminiKey, geminiModel } = getBridgeConfig();
  if (!geminiKey) {
    throw new Error("GEMINI_API_KEY belum diatur di Vercel untuk mode fallback cloud.");
  }

  const contents = [
    ...history.slice(-8).map((item) => ({
      role: item.role === "assistant" ? "model" : "user",
      parts: [{ text: item.content }],
    })),
    { role: "user", parts: [{ text }] },
  ];

  const modelsToTry = Array.from(new Set([geminiModel, ...CLOUD_MODEL_FALLBACKS]));
  let lastError = "Gagal menghubungi Gemini.";

  for (const model of modelsToTry) {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model
    )}:generateContent?key=${encodeURIComponent(geminiKey)}`;

    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: {
          parts: [
            {
              text:
                "Kamu adalah Gatot (mode Cloud Fallback di Vercel karena PC lokal user sedang offline). " +
                "Jawab dengan ringkas, jelas, dan jujur. Jika user meminta aksi yang butuh akses PC lokal " +
                "(membuka aplikasi Windows, kontrol layar, file lokal), jelaskan bahwa PC sedang offline.",
            },
          ],
        },
        contents,
      }),
      cache: "no-store",
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = data?.error?.message || `Gemini API HTTP ${res.status}`;
      lastError = `${model}: ${msg}`;
      if (isFallbackStatus(res.status, msg)) {
        continue;
      }
      throw new Error(msg);
    }

    const parts = data?.candidates?.[0]?.content?.parts ?? [];
    const reply = parts
      .map((p: { text?: string }) => p.text ?? "")
      .join("")
      .trim();

    return {
      reply: reply || "Tidak ada respons teks dari Gemini.",
      model,
    };
  }

  throw new Error(`Semua model Gemini terkena limit atau tidak tersedia (${lastError}).`);
}
