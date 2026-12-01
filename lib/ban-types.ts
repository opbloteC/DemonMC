export type BanKind = "player" | "ip";
export type BanStatus = "active" | "revoked" | "expired";
export type BanSyncState = "pending" | "synced" | "not_configured" | "failed";

export interface BanRecord {
  id: number;
  kind: BanKind;
  target: string;
  reason: string;
  permanent: boolean;
  expiresAt: string | null;
  status: BanStatus;
  createdAt: string;
  createdBy: string;
  revokedAt: string | null;
  revokedBy: string | null;
  revokeReason: string | null;
  syncState: BanSyncState;
  syncError: string | null;
  syncAt: string | null;
}

export interface BanPermissions {
  view: boolean;
  history: boolean;
  banPlayer: boolean;
  banIp: boolean;
  editReason: boolean;
  unbanPlayer: boolean;
  removeIpBan: boolean;
}

export interface BanListPage {
  active: BanRecord[];
  history: BanRecord[];
  permissions: BanPermissions;
  mcConfigured: boolean;
}

export const BAN_PERMISSION_KEYS = {
  view: "moderation.bans.view",
  history: "moderation.bans.history",
  banPlayer: "moderation.bans.ban_player",
  banIp: "moderation.bans.ban_ip",
  editReason: "moderation.bans.edit_reason",
  unbanPlayer: "moderation.bans.unban_player",
  removeIpBan: "moderation.bans.remove_ip_ban",
} as const;

export const BAN_PERMISSION_LIST = Object.values(BAN_PERMISSION_KEYS);

export const BAN_STATUS_META: Record<BanStatus, { label: string; tone: string }> = {
  active: { label: "Active", tone: "border-red-200 bg-red-50 text-red-700" },
  revoked: { label: "Revoked", tone: "border-emerald-200 bg-emerald-50 text-emerald-700" },
  expired: { label: "Expired", tone: "border-aqua-200 bg-aqua-50 text-navy-500" },
};

export const BAN_KIND_META: Record<BanKind, { label: string; actionLabel: string }> = {
  player: { label: "Player ban", actionLabel: "Ban player" },
  ip: { label: "IP ban", actionLabel: "Ban IP address" },
};

export const BAN_REASON_MIN = 3;
export const BAN_REASON_MAX = 300;

export const MC_RCON_CONFIG_HINT =
  "Minecraft server sync is not configured yet. Set MC_RCON_HOST, MC_RCON_PORT and MC_RCON_PASSWORD so the game server enforces the same bans automatically.";

export function mcSyncWarning(state: BanSyncState, error: string | null): string | null {
  if (state === "synced") return null;
  if (state === "not_configured") {
    return `Saved on the website. ${MC_RCON_CONFIG_HINT}`;
  }
  if (state === "failed") {
    return `The website was updated, but the Minecraft server sync failed${error ? `: ${error}` : "."}`;
  }
  return null;
}
