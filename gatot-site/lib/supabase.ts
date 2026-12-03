function getConfig() {
  const url = (process.env.SUPABASE_URL ?? "").trim().replace(/\/+$/, "");
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY ?? "").trim();
  return { url, key };
}

export function isSupabaseConfigured(): boolean {
  const { url, key } = getConfig();
  return Boolean(url && key);
}

export async function sbFetch<T = unknown>(
  path: string,
  init: RequestInit = {}
): Promise<T> {
  const { url, key } = getConfig();
  if (!url || !key) {
    throw new Error("Supabase belum dikonfigurasi di environment server.");
  }

  const headers: Record<string, string> = {
    apikey: key,
    "Content-Type": "application/json",
    ...(init.headers as Record<string, string> | undefined),
  };

  if (!key.startsWith("sb_secret_")) {
    headers.Authorization = `Bearer ${key}`;
  }

  const res = await fetch(`${url}/rest/v1/${path}`, {
    ...init,
    headers,
    cache: "no-store",
  });

  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Supabase error (${res.status}): ${text.slice(0, 200)}`);
  }
  return text ? (JSON.parse(text) as T) : (null as T);
}

export async function notifyOwnerTelegram(message: string): Promise<void> {
  if (!isSupabaseConfigured()) return;
  try {
    const rows = await sbFetch<
      Array<{ telegram_bot_token?: string; telegram_chat_id?: string }>
    >("gatot_alert_settings?id=eq.default&select=telegram_bot_token,telegram_chat_id&limit=1");
    const token = (rows?.[0]?.telegram_bot_token ?? "").trim();
    const chatId = (rows?.[0]?.telegram_chat_id ?? "").trim();
    if (!token || !chatId) return;
    await fetch(
      `https://api.telegram.org/bot${encodeURIComponent(token)}/sendMessage`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chat_id: chatId, text: message.slice(0, 3500) }),
      }
    );
  } catch {
    // Non-fatal
  }
}
