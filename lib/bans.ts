import { isIP } from "node:net";
import {
  BAN_REASON_MAX,
  BAN_REASON_MIN,
  type BanKind,
  type BanRecord,
  type BanStatus,
  type BanSyncState,
} from "./ban-types";
import { isUniqueViolation, query } from "./db";
import { isMcBanSyncConfigured, syncBanToServer, syncUnbanToServer } from "./minecraft-ban-sync";
import { recordAudit } from "./rank-admin";
import type { SessionUser } from "./types";

const USERNAME_RE = /^[A-Za-z0-9_]{3,16}$/;
const MAX_TEMP_BAN_MS = 10 * 365 * 24 * 60 * 60 * 1000;
const LIST_LIMIT = 200;

export class BanError extends Error {
  status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

interface BanRow {
  id: number;
  kind: BanKind;
  target: string;
  display_target: string;
  reason: string;
  permanent: boolean;
  expires_at: string | null;
  status: BanStatus;
  created_by_name: string;
  created_at: string;
  revoked_by_name: string | null;
  revoked_at: string | null;
  revoke_reason: string | null;
  mc_sync: BanSyncState;
  mc_sync_error: string | null;
  mc_synced_at: string | null;
}

const SELECT_BAN = `SELECT id, kind, target, display_target, reason, permanent, expires_at, status,
       created_by_name, created_at, revoked_by_name, revoked_at, revoke_reason,
       mc_sync, mc_sync_error, mc_synced_at
  FROM bans`;

function mapBan(row: BanRow): BanRecord {
  return {
    id: row.id,
    kind: row.kind,
    target: row.display_target,
    reason: row.reason,
    permanent: row.permanent,
    expiresAt: row.expires_at,
    status: row.status,
    createdAt: row.created_at,
    createdBy: row.created_by_name,
    revokedAt: row.revoked_at,
    revokedBy: row.revoked_by_name,
    revokeReason: row.revoke_reason,
    syncState: row.mc_sync,
    syncError: row.mc_sync_error,
    syncAt: row.mc_synced_at,
  };
}

function cleanReason(value: unknown): string {
  const reason = typeof value === "string" ? value.trim() : "";
  if (reason.length < BAN_REASON_MIN || reason.length > BAN_REASON_MAX) {
    throw new BanError(
      `Give a ban reason between ${BAN_REASON_MIN} and ${BAN_REASON_MAX} characters.`,
      422,
    );
  }
  return reason;
}

function likePattern(term: string): string {
  const escaped = term
    .replace(/\\/g, "\\\\")
    .replace(/%/g, "\\%")
    .replace(/_/g, "\\_");
  return `%${escaped}%`;
}

/** Marks temporary bans whose expiry time has passed as expired. */
export async function expireOverdueBans(): Promise<void> {
  await query(
    `UPDATE bans SET status = 'expired'
      WHERE status = 'active' AND expires_at IS NOT NULL AND expires_at <= $1`,
    [new Date().toISOString()],
  );
}

export interface BanList {
  active: BanRecord[];
  history: BanRecord[];
}

export async function listBans(search = ""): Promise<BanList> {
  await expireOverdueBans();
  const term = search.trim().slice(0, 100);

  const filter = term
    ? "AND (display_target ILIKE $1 ESCAPE '\\' OR reason ILIKE $1 ESCAPE '\\')"
    : "";
  const params = term ? [likePattern(term)] : [];

  const [active, history] = await Promise.all([
    query<BanRow>(
      `${SELECT_BAN} WHERE status = 'active' ${filter}
       ORDER BY created_at DESC, id DESC LIMIT ${LIST_LIMIT}`,
      params,
    ),
    query<BanRow>(
      `${SELECT_BAN} WHERE status <> 'active' ${filter}
       ORDER BY COALESCE(revoked_at, expires_at, created_at) DESC, id DESC LIMIT ${LIST_LIMIT}`,
      params,
    ),
  ]);

  return {
    active: active.rows.map(mapBan),
    history: history.rows.map(mapBan),
  };
}

export interface CreateBanInput {
  kind: BanKind;
  target: string;
  reason: string;
  permanent: boolean;
  expiresAt: string | null;
}

export interface CreateBanResult {
  ban: BanRecord;
  warning: string | null;
}

function parseExpiry(value: string | null): string | null {
  if (!value) throw new BanError("Choose an expiration date for the temporary ban.", 422);
  const date = new Date(value);
  const time = date.getTime();
  if (Number.isNaN(time)) throw new BanError("Enter a valid expiration date.", 422);
  const now = Date.now();
  if (time <= now) throw new BanError("The expiration date must be in the future.", 422);
  if (time - now > MAX_TEMP_BAN_MS) {
    throw new BanError("Temporary bans can be at most 10 years long.", 422);
  }
  return date.toISOString();
}

export async function createBan(
  actor: SessionUser,
  input: CreateBanInput,
): Promise<CreateBanResult> {
  const target = input.target.trim();
  const reason = cleanReason(input.reason);

  let normalizedTarget: string;
  let displayTarget: string;
  if (input.kind === "player") {
    if (!USERNAME_RE.test(target)) {
      throw new BanError(
        "Enter a valid Minecraft username (3–16 letters, numbers or underscores).",
        422,
      );
    }
    normalizedTarget = target.toLowerCase();
    displayTarget = target;
  } else {
    if (isIP(target) === 0) throw new BanError("Enter a valid IP address.", 422);
    normalizedTarget = target;
    displayTarget = target;
  }

  const permanent = input.permanent;
  const expiresAt = permanent ? null : parseExpiry(input.expiresAt);
  const now = new Date().toISOString();

  await expireOverdueBans();

  const existing = await query<{ id: number }>(
    "SELECT id FROM bans WHERE kind = $1 AND target = $2 AND status = 'active' LIMIT 1",
    [input.kind, normalizedTarget],
  );
  if (existing.rows.length > 0) {
    throw new BanError(
      input.kind === "player"
        ? "This player already has an active ban. Revoke it first."
        : "This IP address already has an active ban. Remove it first.",
      409,
    );
  }

  let created: BanRow;
  try {
    const { rows } = await query<BanRow>(
      `INSERT INTO bans (kind, target, display_target, reason, permanent, expires_at,
                         status, created_by, created_by_name, created_at, mc_sync)
       VALUES ($1, $2, $3, $4, $5, $6, 'active', $7, $8, $9, 'pending')
       RETURNING id, kind, target, display_target, reason, permanent, expires_at, status,
                 created_by_name, created_at, revoked_by_name, revoked_at, revoke_reason,
                 mc_sync, mc_sync_error, mc_synced_at`,
      [
        input.kind,
        normalizedTarget,
        displayTarget,
        reason,
        permanent,
        expiresAt,
        actor.id,
        actor.username,
        now,
      ],
    );
    created = rows[0];
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new BanError("An active ban for this target already exists.", 409);
    }
    throw error;
  }

  let targetUser: { id: number; username: string } | null = null;
  if (input.kind === "player") {
    const { rows } = await query<{ id: number; username: string }>(
      `SELECT id, username FROM users
        WHERE lower(username) = $1 OR lower(minecraft_username) = $1
        LIMIT 1`,
      [normalizedTarget],
    );
    targetUser = rows[0] ?? null;

    // Sign the player out everywhere so the ban applies to the website at once.
    await query(
      `DELETE FROM sessions WHERE user_id IN (
         SELECT id FROM users WHERE lower(username) = $1 OR lower(minecraft_username) = $1
       )`,
      [normalizedTarget],
    );
  }

  const sync = await syncBanToServer(input.kind, displayTarget, reason);
  const { rows: syncedRows } = await query<BanRow>(
    `UPDATE bans SET mc_sync = $2, mc_sync_error = $3, mc_synced_at = $4
      WHERE id = $1
      RETURNING id, kind, target, display_target, reason, permanent, expires_at, status,
                created_by_name, created_at, revoked_by_name, revoked_at, revoke_reason,
                mc_sync, mc_sync_error, mc_synced_at`,
    [created.id, sync.state, sync.error, sync.state === "synced" ? new Date().toISOString() : null],
  );

  const permanentLabel = permanent ? "permanent" : `until ${expiresAt}`;
  await recordAudit(
    actor,
    "ban.create",
    `Banned ${input.kind === "player" ? "player" : "IP address"} ${displayTarget} (${permanentLabel}): ${reason}`,
    targetUser,
  );

  return {
    ban: mapBan(syncedRows[0] ?? created),
    warning:
      sync.state === "synced"
        ? null
        : sync.state === "not_configured"
          ? "Saved on the website. Minecraft server sync is not configured yet — set MC_RCON_HOST, MC_RCON_PORT and MC_RCON_PASSWORD so the game server enforces it automatically."
          : `The website ban was saved, but the Minecraft server sync failed${sync.error ? `: ${sync.error}` : "."}`,
  };
}

export async function editBanReason(
  actor: SessionUser,
  banId: number,
  value: unknown,
): Promise<BanRecord> {
  const reason = cleanReason(value);
  const { rows } = await query<BanRow>(
    `UPDATE bans SET reason = $2
      WHERE id = $1 AND status = 'active'
      RETURNING id, kind, target, display_target, reason, permanent, expires_at, status,
                created_by_name, created_at, revoked_by_name, revoked_at, revoke_reason,
                mc_sync, mc_sync_error, mc_synced_at`,
    [banId, reason],
  );
  if (rows.length === 0) {
    throw new BanError("This ban is not active. History records cannot be edited.", 404);
  }

  await recordAudit(
    actor,
    "ban.reason_edit",
    `Changed the ban reason for ${rows[0].display_target} to: ${reason}`,
  );
  return mapBan(rows[0]);
}

export async function revokeBan(
  actor: SessionUser,
  banId: number,
): Promise<{ ban: BanRecord; warning: string | null }> {
  const { rows } = await query<BanRow>(
    `UPDATE bans
        SET status = 'revoked', revoked_by = $2, revoked_by_name = $3, revoked_at = $4
      WHERE id = $1 AND status = 'active'
      RETURNING id, kind, target, display_target, reason, permanent, expires_at, status,
                created_by_name, created_at, revoked_by_name, revoked_at, revoke_reason,
                mc_sync, mc_sync_error, mc_synced_at`,
    [banId, actor.id, actor.username, new Date().toISOString()],
  );
  if (rows.length === 0) {
    throw new BanError("This ban is already revoked or expired.", 404);
  }

  const ban = rows[0];
  const sync = await syncUnbanToServer(ban.kind, ban.display_target);
  const { rows: updated } = await query<BanRow>(
    `UPDATE bans SET mc_sync = $2, mc_sync_error = $3, mc_synced_at = $4
      WHERE id = $1
      RETURNING id, kind, target, display_target, reason, permanent, expires_at, status,
                created_by_name, created_at, revoked_by_name, revoked_at, revoke_reason,
                mc_sync, mc_sync_error, mc_synced_at`,
    [ban.id, sync.state, sync.error, sync.state === "synced" ? new Date().toISOString() : null],
  );

  await recordAudit(
    actor,
    "ban.revoke",
    `Revoked ${ban.kind === "player" ? "player ban" : "IP ban"} for ${ban.display_target}.`,
  );

  return {
    ban: mapBan(updated[0] ?? ban),
    warning:
      sync.state === "synced"
        ? null
        : sync.state === "not_configured"
          ? "Removed from the website. Minecraft server sync is not configured, so no game server command was sent."
          : `The website record was revoked, but removing the Minecraft server restriction failed${sync.error ? `: ${sync.error}` : "."}`,
  };
}

export async function getBanById(banId: number): Promise<BanRecord | null> {
  const { rows } = await query<BanRow>(`${SELECT_BAN} WHERE id = $1`, [banId]);
  return rows.length > 0 ? mapBan(rows[0]) : null;
}

export interface ActiveBanSummary {
  id: number;
  kind: BanKind;
  reason: string;
  expiresAt: string | null;
}

/** Active player ban matching any of the supplied account identities. */
export async function findActivePlayerBan(
  identities: readonly string[],
): Promise<ActiveBanSummary | null> {
  const targets = [...new Set(identities.map((value) => value.trim().toLowerCase()).filter(Boolean))];
  if (targets.length === 0) return null;

  await expireOverdueBans();
  const { rows } = await query<{ id: number; reason: string; expires_at: string | null }>(
    `SELECT id, reason, expires_at FROM bans
      WHERE kind = 'player' AND status = 'active' AND target = ANY($1::text[])
      ORDER BY created_at DESC LIMIT 1`,
    [targets],
  );
  if (rows.length === 0) return null;
  return { id: rows[0].id, kind: "player", reason: rows[0].reason, expiresAt: rows[0].expires_at };
}

export async function hasActivePlayerBan(
  identities: readonly string[],
): Promise<boolean> {
  return (await findActivePlayerBan(identities)) !== null;
}

/** Active IP ban for the given client address, if any. */
export async function findActiveIpBan(ip: string | null): Promise<ActiveBanSummary | null> {
  if (!ip || isIP(ip) === 0) return null;
  await expireOverdueBans();
  const { rows } = await query<{ id: number; reason: string; expires_at: string | null }>(
    `SELECT id, reason, expires_at FROM bans
      WHERE kind = 'ip' AND status = 'active' AND target = $1
      ORDER BY created_at DESC LIMIT 1`,
    [ip],
  );
  if (rows.length === 0) return null;
  return { id: rows[0].id, kind: "ip", reason: rows[0].reason, expiresAt: rows[0].expires_at };
}

export async function findActiveBanForLogin(
  user: { username: string; minecraftUsername: string | null },
  ip: string | null,
): Promise<ActiveBanSummary | null> {
  const identities = [user.username, user.minecraftUsername ?? ""];
  const playerBan = await findActivePlayerBan(identities);
  if (playerBan) return playerBan;
  return findActiveIpBan(ip);
}

export function isMcSyncConfigured(): boolean {
  return isMcBanSyncConfigured();
}
