import { NextResponse } from "next/server";
import { isAuthenticated } from "@/lib/auth";

const GITHUB_REPO = "afghanihilmia97/gatot";
const CURRENT_EXPECTED_VERSION = "5.0.0";

export async function GET() {
  if (!(await isAuthenticated())) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  try {
    const res = await fetch(
      `https://api.github.com/repos/${GITHUB_REPO}/releases/latest`,
      {
        headers: {
          Accept: "application/vnd.github+json",
          "User-Agent": "GatotConsole/2.1",
        },
        cache: "no-store",
      }
    );
    if (!res.ok) {
      return NextResponse.json({
        ok: true,
        latestVersion: CURRENT_EXPECTED_VERSION,
        releaseUrl: `https://github.com/${GITHUB_REPO}/releases`,
        hasRelease: false,
      });
    }
    const data = await res.json();
    const tag = String(data?.tag_name ?? "").replace(/^v/i, "") || CURRENT_EXPECTED_VERSION;
    return NextResponse.json({
      ok: true,
      latestVersion: tag,
      releaseUrl: String(data?.html_url ?? `https://github.com/${GITHUB_REPO}/releases`),
      hasRelease: true,
      publishedAt: data?.published_at ?? null,
    });
  } catch {
    return NextResponse.json({
      ok: true,
      latestVersion: CURRENT_EXPECTED_VERSION,
      releaseUrl: `https://github.com/${GITHUB_REPO}/releases`,
      hasRelease: false,
    });
  }
}
