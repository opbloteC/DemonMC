import { NextResponse } from "next/server";
import { jsonError, mutationGuard, readJson, requirePermission } from "@/lib/api";
import { BanError, editBanReason } from "@/lib/bans";
import { BAN_PERMISSION_KEYS } from "@/lib/ban-types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function parseBanId(value: string): number | null {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

export async function PATCH(req: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requirePermission(BAN_PERMISSION_KEYS.editReason);
  if (auth.response) return auth.response;

  const guard = mutationGuard(req);
  if (guard) return guard;

  const id = parseBanId((await context.params).id);
  if (id === null) return jsonError("Invalid ban ID.", 422);

  const body = await readJson(req);
  if (!body) return jsonError("Invalid request body.");

  try {
    const ban = await editBanReason(auth.user, id, body.reason);
    return NextResponse.json({ ban }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof BanError) return jsonError(error.message, error.status);
    console.error("Failed to edit ban reason:", error);
    return jsonError(
      "Could not update the ban reason. The moderation database is unavailable — nothing was changed.",
      503,
    );
  }
}
