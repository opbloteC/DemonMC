import type { BanKind, BanSyncState } from "./ban-types";
import { getRconConfig, runRconCommand } from "./minecraft-rcon";

export interface McSyncResult {
  state: Exclude<BanSyncState, "pending">;
  error: string | null;
}

export function isMcBanSyncConfigured(): boolean {
  return getRconConfig() !== null;
}

function sanitizeReason(reason: string): string {
  const cleaned = reason
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 200);
  return cleaned || "Banned by DemonMC staff";
}

function banCommand(kind: BanKind, target: string, reason: string): string {
  return kind === "player"
    ? `ban ${target} ${sanitizeReason(reason)}`
    : `ban-ip ${target} ${sanitizeReason(reason)}`;
}

function unbanCommand(kind: BanKind, target: string): string {
  return kind === "player" ? `pardon ${target}` : `pardon-ip ${target}`;
}

async function run(command: string): Promise<McSyncResult> {
  const config = getRconConfig();
  if (!config) return { state: "not_configured", error: null };
  try {
    await runRconCommand(command, config);
    return { state: "synced", error: null };
  } catch (error) {
    return {
      state: "failed",
      error: error instanceof Error ? error.message : "Unknown RCON error.",
    };
  }
}

export function syncBanToServer(kind: BanKind, target: string, reason: string): Promise<McSyncResult> {
  return run(banCommand(kind, target, reason));
}

export function syncUnbanToServer(kind: BanKind, target: string): Promise<McSyncResult> {
  return run(unbanCommand(kind, target));
}
