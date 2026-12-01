import { NextResponse } from "next/server";
import { jsonError, mutationGuard, readJson, requireAnyPermission } from "@/lib/api";
import {
  BanError,
  createBan,
  isMcSyncConfigured,
  listBans,
} from "@/lib/bans";
import {
  BAN_PERMISSION_KEYS,
  BAN_PERMISSION_LIST,
  type BanKind,
  type BanPermissions,
} from "@/lib/ban-types";
import { userCan } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function permissionsFor(user: Parameters<typeof userCan>[0]): BanPermissions {
  return {
    view: userCan(user, BAN_PERMISSION_KEYS.view),
    history: userCan(user, BAN_PERMISSION_KEYS.history),
    banPlayer: userCan(user, BAN_PERMISSION_KEYS.banPlayer),
    banIp: userCan(user, BAN_PERMISSION_KEYS.banIp),
    editReason: userCan(user, BAN_PERMISSION_KEYS.editReason),
    unbanPlayer: userCan(user, BAN_PERMISSION_KEYS.unbanPlayer),
    removeIpBan: userCan(user, BAN_PERMISSION_KEYS.removeIpBan),
  };
}

export async function GET(req: Request) {
  const auth = await requireAnyPermission([
    ...BAN_PERMISSION_LIST,
    "moderation.bans.view",
  ]);
  if (auth.response) return auth.response;

  const search = new URL(req.url).searchParams.get("search")?.trim() ?? "";
  const permissions = permissionsFor(auth.user);
  const includeHistory = permissions.view || permissions.history;

  try {
    const { active, history } = await listBans(search);
    return NextResponse.json(
      {
        active,
        history: includeHistory ? history : [],
        permissions,
        mcConfigured: isMcSyncConfigured(),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error("Failed to load bans:", error);
    return jsonError("Could not load bans. The moderation database is unavailable.", 503);
  }
}

export async function POST(req: Request) {
  const auth = await requireAnyPermission(BAN_PERMISSION_LIST);
  if (auth.response) return auth.response;

  const guard = mutationGuard(req);
  if (guard) return guard;

  const body = await readJson(req);
  if (!body) return jsonError("Invalid request body.");

  const kind = body.kind === "ip" ? "ip" : body.kind === "player" ? "player" : null;
  if (!kind) return jsonError("Choose whether to ban a player or an IP address.", 422);

  const required = kind === "player" ? BAN_PERMISSION_KEYS.banPlayer : BAN_PERMISSION_KEYS.banIp;
  if (!userCan(auth.user, required)) {
    return jsonError("You do not have permission to perform this action.", 403);
  }

  const target = typeof body.target === "string" ? body.target : "";
  const reason = typeof body.reason === "string" ? body.reason : "";
  const permanent = body.permanent !== false;
  const expiresAt =
    typeof body.expiresAt === "string" && body.expiresAt.trim() !== ""
      ? body.expiresAt.trim()
      : null;

  try {
    const { ban, warning } = await createBan(auth.user, {
      kind: kind as BanKind,
      target,
      reason,
      permanent,
      expiresAt,
    });
    return NextResponse.json(
      { ban, warning },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    if (error instanceof BanError) return jsonError(error.message, error.status);
    console.error("Failed to create ban:", error);
    return jsonError(
      "Could not save the ban. The moderation database is unavailable — nothing was changed.",
      503,
    );
  }
}
