import { NextResponse } from "next/server";
import {
  jsonError,
  mutationGuard,
  readJson,
  requirePermission,
} from "@/lib/api";
import { saveServerAddress } from "@/lib/server-ip";
import { getSettings } from "@/lib/settings";
import { isServerAddress } from "@/lib/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PERMISSION = "website.settings.edit";

export async function GET() {
  const auth = await requirePermission(PERMISSION);
  if (auth.response) return auth.response;

  try {
    const settings = await getSettings();
    return NextResponse.json(
      { ip: settings.ip },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return jsonError(
      "Could not load the server address. The settings database is unavailable — please try again.",
      503,
    );
  }
}

export async function PATCH(req: Request) {
  const auth = await requirePermission(PERMISSION);
  if (auth.response) return auth.response;

  const guard = mutationGuard(req);
  if (guard) return guard;

  const body = await readJson(req);
  if (!body) return jsonError("Invalid request body.");

  const ip = typeof body.ip === "string" ? body.ip.trim() : "";
  if (!isServerAddress(ip)) {
    return jsonError(
      "Enter a valid server address. Letters, numbers, dots, hyphens and underscores are allowed, plus an optional port such as :25005.",
      422,
    );
  }

  try {
    await saveServerAddress(ip);
    return NextResponse.json({ ip }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return jsonError(
      "Could not save the server address. The settings database is unavailable — nothing was changed. Please try again.",
      503,
    );
  }
}
