import { NextResponse } from "next/server";
import { getSessionContext } from "@/lib/auth";
import {
  dispatchFleetCommand,
  type FleetCommandKind,
  getAlertSettings,
  isFleetConfigured,
  listFleetDevices,
  sendExternalAlert,
} from "@/lib/fleet";

const ALLOWED_KINDS = new Set<FleetCommandKind>([
  "kill_process",
  "remote_click",
  "remote_scroll",
  "remote_drag",
  "lost_mode",
  "remote_keys",
  "power_action",
  "notify_popup",
  "fs_list",
  "fs_download",
  "fs_upload",
  "fs_search",
  "fs_backup_zip",
  "clipboard_get",
  "clipboard_set",
  "run_shell",
  "media_control",
  "smart_cleanup",
  "wol_wake",
  "open_url",
  "focus_mode",
  "self_update",
  "rag_search",
  "watchdog",
  "winget_list",
  "winget_action",
]);

export async function POST(req: Request) {
  const ctx = await getSessionContext();
  if (!ctx.authenticated) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  if (ctx.role !== "admin") {
    return NextResponse.json(
      { ok: false, error: "Mode Viewer hanya bisa melihat status (tidak bisa menjalankan aksi kontrol)." },
      { status: 403 }
    );
  }
  if (!isFleetConfigured()) {
    return NextResponse.json(
      { ok: false, error: "Mode Fleet Supabase belum aktif." },
      { status: 503 }
    );
  }

  const body = await req.json().catch(() => ({}));
  const kind = String(body?.kind ?? "").trim() as FleetCommandKind;
  if (!ALLOWED_KINDS.has(kind)) {
    return NextResponse.json(
      { ok: false, error: `Aksi tidak valid: ${kind}` },
      { status: 400 }
    );
  }

  const payload =
    body?.payload && typeof body.payload === "object" ? body.payload : {};

  try {
    const devices = await listFleetDevices(ctx.userId);
    const requestedId =
      typeof body?.deviceId === "string" ? body.deviceId.trim() : "";
    const target =
      devices.find((d) => d.id === requestedId) ||
      devices.find((d) => d.online) ||
      null;

    if (!target || !target.online) {
      return NextResponse.json(
        { ok: false, error: "Laptop target sedang offline." },
        { status: 503 }
      );
    }

    const result = await dispatchFleetCommand(
      target.id,
      kind,
      payload,
      kind === "lost_mode" ? 35_000 : 25_000,
      target.display_name || target.name
    );
    if (kind === "lost_mode") {
      try {
        const settings = await getAlertSettings();
        const loc = result.location as { maps_url?: string; city?: string; wifi_ssid?: string } | null;
        const alertLines = [
          `[GATOT LOST MODE AKTIF] Laptop: ${target.display_name || target.name}`,
          `Layar sudah dikunci & alarm dibunyikan.`,
          loc?.maps_url ? `Lokasi: ${loc.city || "-"} (${loc.wifi_ssid || "tanpa Wi-Fi"})\n${loc.maps_url}` : "Lokasi tidak tersedia.",
        ];
        await sendExternalAlert(settings, alertLines.join("\n"));
      } catch {
        // non-fatal
      }
    }
    return NextResponse.json(result);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Aksi gagal dijalankan.";
    return NextResponse.json({ ok: false, error: msg }, { status: 503 });
  }
}
