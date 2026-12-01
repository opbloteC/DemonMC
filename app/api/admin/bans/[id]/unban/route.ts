import { NextResponse } from "next/server";
import { jsonError, mutationGuard, requireAnyPermission } from "@/lib/api";
import { BanError, getBanById, revokeBan } from "@/lib/bans";
import { BAN_PERMISSION_KEYS } from "@/lib/ban-types";
import { userCan } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function parseBanId(value: string): number | null {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

export async function POST(req: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requireAnyPermission([
    BAN_PERMISSION_KEYS.unbanPlayer,
    BAN_PERMISSION_KEYS.removeIpBan,
  ]);
  if (auth.response) return auth.response;

  const guard = mutationGuard(req);
  if (guard) return guard;

  const id = parseBanId((await context.params).id);
  if (id === null) return jsonError("Invalid ban ID.", 422);

  try {
    const existing = await getBanById(id);
    if (!existing) return jsonError("Ban not found.", 404);

    const required =
      existing.kind === "player"
        ? BAN_PERMISSION_KEYS.unbanPlayer
        : BAN_PERMISSION_KEYS.removeIpBan;
    if (!userCan(auth.user, required)) {
      return jsonError("You do not have permission to perform this action.", 403);
    }

    const { ban, warning } = await revokeBan(auth.user, id);
    return NextResponse.json(
      { ban, warning },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    if (error instanceof BanError) return jsonError(error.message, error.status);
    console.error("Failed to revoke ban:", error);
    return jsonError(
      "Could not remove the ban. The moderation database is unavailable — nothing was changed.",
      503,
    );
  }
}
