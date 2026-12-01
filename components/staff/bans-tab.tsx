"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AlertIcon, ClockIcon, SearchIcon, ShieldIcon } from "@/components/icons";
import { formatApplicationDate } from "@/components/applications/application-status";
import {
  BAN_KIND_META,
  BAN_STATUS_META,
  MC_RCON_CONFIG_HINT,
  type BanKind,
  type BanListPage,
  type BanRecord,
} from "@/lib/ban-types";
import {
  apiRequest,
  EmptyState,
  ErrorNote,
  errorMessage,
  Field,
  Modal,
  Spinner,
  type Notify,
} from "./ui";

type KindFilter = BanKind | "all";
type Duration = "permanent" | "temporary";

const SYNC_META: Record<BanRecord["syncState"], { label: string; tone: string }> = {
  synced: { label: "Server synced", tone: "border-emerald-200 bg-emerald-50 text-emerald-700" },
  not_configured: { label: "Server sync off", tone: "border-amber-200 bg-amber-50 text-amber-700" },
  failed: { label: "Sync failed", tone: "border-red-200 bg-red-50 text-red-600" },
  pending: { label: "Sync pending", tone: "border-aqua-200 bg-aqua-50 text-navy-500" },
};

function SyncBadge({ ban }: { ban: BanRecord }) {
  const meta = SYNC_META[ban.syncState];
  return (
    <span className={`badge ${meta.tone}`} title={ban.syncError ?? undefined}>
      <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />
      {meta.label}
    </span>
  );
}

function StatusBadge({ ban }: { ban: BanRecord }) {
  const meta = BAN_STATUS_META[ban.status];
  return (
    <span className={`badge ${meta.tone}`}>
      <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />
      {meta.label}
    </span>
  );
}

function BanTarget({ ban }: { ban: BanRecord }) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <span
        className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg border ${
          ban.kind === "ip"
            ? "border-amber-200 bg-amber-50 text-amber-600"
            : "border-aqua-200 bg-aqua-50 text-aqua-600"
        }`}
      >
        <ShieldIcon width={15} height={15} />
      </span>
      <div className="min-w-0">
        <p className="truncate font-mono text-sm font-bold text-navy-900">{ban.target}</p>
        <p className="mt-0.5 text-[11px] text-navy-400">
          {BAN_KIND_META[ban.kind].label}
          {ban.kind === "ip" ? " · staff only" : ""}
        </p>
      </div>
    </div>
  );
}

function durationLabel(ban: BanRecord): string {
  if (ban.permanent) return "Permanent";
  return `Temporary · until ${formatApplicationDate(ban.expiresAt)}`;
}

export function BansTab({ notify }: { notify: Notify }) {
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [kindFilter, setKindFilter] = useState<KindFilter>("all");
  const [data, setData] = useState<BanListPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const requestId = useRef(0);

  const [kind, setKind] = useState<BanKind>("player");
  const [target, setTarget] = useState("");
  const [reason, setReason] = useState("");
  const [duration, setDuration] = useState<Duration>("permanent");
  const [expiresAt, setExpiresAt] = useState("");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState("");

  const [editing, setEditing] = useState<BanRecord | null>(null);
  const [editReason, setEditReason] = useState("");
  const [editPending, setEditPending] = useState(false);
  const [editError, setEditError] = useState("");

  const [revoking, setRevoking] = useState<BanRecord | null>(null);
  const [revokePending, setRevokePending] = useState(false);
  const [revokeError, setRevokeError] = useState("");

  const load = useCallback(async () => {
    const id = ++requestId.current;
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams();
      if (search) params.set("search", search);
      const query = params.toString();
      const page = await apiRequest<BanListPage>(
        `/api/admin/bans${query ? `?${query}` : ""}`,
      );
      if (id !== requestId.current) return;
      setData(page);
    } catch (err) {
      if (id === requestId.current) setError(errorMessage(err));
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, [search]);

  useEffect(() => {
    void load();
  }, [load]);

  const permissions = data?.permissions;
  const canCreate = Boolean(permissions?.banPlayer || permissions?.banIp);
  const canBanKind = (value: BanKind) =>
    value === "player" ? Boolean(permissions?.banPlayer) : Boolean(permissions?.banIp);

  useEffect(() => {
    if (!permissions) return;
    if (kind === "player" && !permissions.banPlayer && permissions.banIp) setKind("ip");
    if (kind === "ip" && !permissions.banIp && permissions.banPlayer) setKind("player");
  }, [permissions, kind]);

  async function submitBan(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (creating) return;
    setCreateError("");

    const trimmedTarget = target.trim();
    if (!trimmedTarget) {
      setCreateError(kind === "player" ? "Enter the Minecraft username." : "Enter the IP address.");
      return;
    }
    if (reason.trim().length < 3) {
      setCreateError("Give a ban reason of at least 3 characters.");
      return;
    }
    let expiresIso: string | null = null;
    if (duration === "temporary") {
      if (!expiresAt) {
        setCreateError("Choose when the temporary ban should expire.");
        return;
      }
      const parsed = new Date(expiresAt);
      if (Number.isNaN(parsed.getTime()) || parsed.getTime() <= Date.now()) {
        setCreateError("The expiration date must be in the future.");
        return;
      }
      expiresIso = parsed.toISOString();
    }

    setCreating(true);
    try {
      const result = await apiRequest<{ ban: BanRecord; warning: string | null }>(
        "/api/admin/bans",
        {
          method: "POST",
          body: {
            kind,
            target: trimmedTarget,
            reason: reason.trim(),
            permanent: duration === "permanent",
            expiresAt: expiresIso,
          },
        },
      );
      setTarget("");
      setReason("");
      setDuration("permanent");
      setExpiresAt("");
      if (result.warning) notify(result.warning, "error");
      else {
        notify(
          kind === "player"
            ? `${result.ban.target} banned. The player was signed out of the website.`
            : `IP ban saved for ${result.ban.target}.`,
        );
      }
      await load();
    } catch (err) {
      setCreateError(errorMessage(err));
    } finally {
      setCreating(false);
    }
  }

  function openEdit(ban: BanRecord) {
    setEditing(ban);
    setEditReason(ban.reason);
    setEditError("");
  }

  async function submitEdit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing || editPending) return;
    setEditPending(true);
    setEditError("");
    try {
      await apiRequest<{ ban: BanRecord }>(`/api/admin/bans/${editing.id}`, {
        method: "PATCH",
        body: { reason: editReason },
      });
      notify("Ban reason updated.");
      setEditing(null);
      await load();
    } catch (err) {
      setEditError(errorMessage(err));
    } finally {
      setEditPending(false);
    }
  }

  function openRevoke(ban: BanRecord) {
    setRevoking(ban);
    setRevokeError("");
  }

  async function confirmRevoke() {
    if (!revoking || revokePending) return;
    setRevokePending(true);
    setRevokeError("");
    try {
      const result = await apiRequest<{ ban: BanRecord; warning: string | null }>(
        `/api/admin/bans/${revoking.id}/unban`,
        { method: "POST" },
      );
      const label = revoking.kind === "player" ? "Player unbanned." : "IP ban removed.";
      setRevoking(null);
      if (result.warning) notify(`${label} ${result.warning}`, "error");
      else notify(`${label} Access is restored when no other active restriction applies.`);
      await load();
    } catch (err) {
      setRevokeError(errorMessage(err));
    } finally {
      setRevokePending(false);
    }
  }

  const active = (data?.active ?? []).filter(
    (ban) => kindFilter === "all" || ban.kind === kindFilter,
  );
  const history = (data?.history ?? []).filter(
    (ban) => kindFilter === "all" || ban.kind === kindFilter,
  );

  function canUnban(ban: BanRecord): boolean {
    if (!permissions) return false;
    return ban.kind === "player" ? permissions.unbanPlayer : permissions.removeIpBan;
  }

  return (
    <div className="space-y-5">
      <section className="panel p-5 sm:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-display text-xl font-semibold text-navy-900">Ban Management</h2>
            <p className="mt-1 max-w-2xl text-sm leading-relaxed text-navy-500">
              Ban Minecraft players and IP addresses on the website and the game server, edit
              reasons, unban instantly and review the full moderation history.
            </p>
          </div>
          <div className="flex shrink-0 gap-2 text-center">
            <div className="rounded-xl border border-red-100 bg-red-50 px-4 py-2.5">
              <p className="font-display text-xl font-extrabold text-red-600">
                {data?.active.length ?? 0}
              </p>
              <p className="text-[9px] font-bold uppercase tracking-[0.14em] text-red-500">
                Active
              </p>
            </div>
            <div className="rounded-xl border border-aqua-100 bg-aqua-50 px-4 py-2.5">
              <p className="font-display text-xl font-extrabold text-navy-700">
                {data?.history.length ?? 0}
              </p>
              <p className="text-[9px] font-bold uppercase tracking-[0.14em] text-navy-400">
                History
              </p>
            </div>
          </div>
        </div>

        {data && !data.mcConfigured && (
          <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[11px] leading-relaxed text-amber-800">
            <AlertIcon width={14} height={14} className="mt-0.5 shrink-0 text-amber-600" />
            <span>{MC_RCON_CONFIG_HINT}</span>
          </div>
        )}
      </section>

      {canCreate && (
        <section className="panel p-5 sm:p-6">
          <h3 className="font-display text-base font-bold text-navy-900">Issue a ban</h3>
          <p className="mt-1 text-xs text-navy-400">
            Player bans also sign the account out of the website. Temporary bans expire
            automatically.
          </p>
          <form onSubmit={submitBan} className="mt-4 grid gap-4 md:grid-cols-2">
            <div className="md:col-span-2">
              <span className="label">Ban type</span>
              <div className="grid gap-2 sm:grid-cols-2">
                {(["player", "ip"] as BanKind[]).map((item) => (
                  <button
                    key={item}
                    type="button"
                    disabled={!canBanKind(item)}
                    onClick={() => setKind(item)}
                    aria-pressed={kind === item}
                    className={`flex items-center gap-2.5 rounded-xl border px-4 py-3 text-left text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                      kind === item
                        ? "border-aqua-400 bg-aqua-100 text-navy-900"
                        : "border-aqua-200 bg-white/70 text-navy-600 hover:border-aqua-300"
                    }`}
                  >
                    <ShieldIcon width={15} height={15} className="text-aqua-600" />
                    {BAN_KIND_META[item].actionLabel}
                  </button>
                ))}
              </div>
            </div>

            <Field
              label={kind === "player" ? "Minecraft username" : "IP address"}
              htmlFor="ban-target"
              hint={
                kind === "player"
                  ? "3–16 letters, numbers or underscores. Case is preserved."
                  : "IPv4 or IPv6. IP addresses are only shown to authorized staff."
              }
            >
              <input
                id="ban-target"
                className="input font-mono text-[13px]"
                value={target}
                maxLength={45}
                spellCheck={false}
                autoComplete="off"
                onChange={(event) => setTarget(event.target.value)}
                placeholder={kind === "player" ? "e.g. Notch" : "e.g. 203.0.113.7"}
              />
            </Field>

            <Field
              label="Ban reason"
              htmlFor="ban-reason"
              hint="Shown to the banned player on the banned screen. 3–300 characters."
            >
              <input
                id="ban-reason"
                className="input"
                value={reason}
                maxLength={300}
                onChange={(event) => setReason(event.target.value)}
                placeholder="e.g. Cheating with hacked clients"
              />
            </Field>

            <Field label="Duration" htmlFor="ban-duration">
              <select
                id="ban-duration"
                className="input"
                value={duration}
                onChange={(event) => setDuration(event.target.value as Duration)}
              >
                <option value="permanent">Permanent</option>
                <option value="temporary">Temporary</option>
              </select>
            </Field>

            {duration === "temporary" && (
              <Field label="Expiration" htmlFor="ban-expiry" hint="The ban ends automatically at this time.">
                <input
                  id="ban-expiry"
                  type="datetime-local"
                  className="input"
                  value={expiresAt}
                  onChange={(event) => setExpiresAt(event.target.value)}
                />
              </Field>
            )}

            {createError && (
              <div className="md:col-span-2">
                <ErrorNote>{createError}</ErrorNote>
              </div>
            )}

            <div className="md:col-span-2 flex flex-wrap items-center justify-between gap-3">
              <p className="max-w-md text-[11px] leading-relaxed text-navy-400">
                {data?.mcConfigured
                  ? "The ban is pushed to the Minecraft server over RCON immediately."
                  : MC_RCON_CONFIG_HINT}
              </p>
              <button type="submit" disabled={creating} className="btn-primary !py-2.5 text-xs">
                {creating ? "Saving…" : BAN_KIND_META[kind].actionLabel}
              </button>
            </div>
          </form>
        </section>
      )}

      <section className="panel p-4 sm:p-5">
        <form
          onSubmit={(event) => {
            event.preventDefault();
            setSearch(searchInput.trim());
          }}
          className="grid gap-3 sm:grid-cols-[1fr_170px_auto]"
        >
          <Field label="Search bans by username or IP" htmlFor="ban-search">
            <div className="relative">
              <SearchIcon
                width={15}
                height={15}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-navy-400"
              />
              <input
                id="ban-search"
                className="input !pl-9"
                value={searchInput}
                maxLength={100}
                onChange={(event) => setSearchInput(event.target.value)}
                placeholder="e.g. Notch"
              />
            </div>
          </Field>
          <Field label="Type" htmlFor="ban-kind-filter">
            <select
              id="ban-kind-filter"
              className="input"
              value={kindFilter}
              onChange={(event) => setKindFilter(event.target.value as KindFilter)}
            >
              <option value="all">All bans</option>
              <option value="player">Player bans</option>
              <option value="ip">IP bans</option>
            </select>
          </Field>
          <div className="flex items-end gap-2">
            <button type="submit" className="btn-primary !py-2.5 text-xs">
              Search
            </button>
            {search && (
              <button
                type="button"
                className="btn-ghost !px-3 !py-2.5 text-xs"
                onClick={() => {
                  setSearch("");
                  setSearchInput("");
                }}
              >
                Clear
              </button>
            )}
          </div>
        </form>
      </section>

      {error && <ErrorNote>{error}</ErrorNote>}

      <section className="panel overflow-hidden">
        <div className="flex items-center justify-between gap-3 border-b border-aqua-100 bg-aqua-50/60 px-5 py-3">
          <h3 className="font-display text-sm font-bold text-navy-900">Active bans</h3>
          <span className="badge border-red-200 bg-red-50 text-red-600">
            {active.length} active
          </span>
        </div>
        {loading ? (
          <div className="p-10">
            <Spinner label="Loading bans" />
          </div>
        ) : active.length === 0 ? (
          <EmptyState
            icon={<ShieldIcon width={20} height={20} />}
            title="No active bans"
            description={
              search || kindFilter !== "all"
                ? "No active bans match this search or filter."
                : "Bans you create will appear here until they are revoked or expire."
            }
          />
        ) : (
          <div className="divide-y divide-aqua-100">
            {active.map((ban) => (
              <article key={ban.id} className="px-4 py-4 sm:px-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <BanTarget ban={ban} />
                  <div className="flex flex-wrap items-center gap-1.5">
                    <StatusBadge ban={ban} />
                    <SyncBadge ban={ban} />
                  </div>
                </div>
                <p className="mt-3 whitespace-pre-line break-words text-sm leading-relaxed text-navy-700">
                  {ban.reason}
                </p>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                  <p className="text-[11px] leading-relaxed text-navy-400">
                    {durationLabel(ban)} · Issued {formatApplicationDate(ban.createdAt)} by{" "}
                    <span className="font-semibold text-navy-600">{ban.createdBy}</span>
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {permissions?.editReason && (
                      <button
                        type="button"
                        onClick={() => openEdit(ban)}
                        className="btn-ghost !px-3 !py-1.5 text-[11px]"
                      >
                        Edit reason
                      </button>
                    )}
                    {canUnban(ban) && (
                      <button
                        type="button"
                        onClick={() => openRevoke(ban)}
                        className="btn !px-3 !py-1.5 text-[11px] !bg-red-600 !text-white hover:!bg-red-700"
                      >
                        {ban.kind === "player" ? "Unban" : "Remove IP ban"}
                      </button>
                    )}
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      <section className="panel overflow-hidden">
        <div className="flex items-center justify-between gap-3 border-b border-aqua-100 bg-aqua-50/60 px-5 py-3">
          <h3 className="font-display text-sm font-bold text-navy-900">Ban history</h3>
          <span className="badge border-aqua-200 bg-white text-navy-500">
            {history.length} record{history.length === 1 ? "" : "s"}
          </span>
        </div>
        {!loading && history.length === 0 ? (
          <EmptyState
            icon={<ClockIcon width={20} height={20} />}
            title="No ban history yet"
            description="Revoked and expired bans stay here permanently for the moderation record."
          />
        ) : (
          <div className="divide-y divide-aqua-100">
            {history.map((ban) => (
              <article key={ban.id} className="px-4 py-4 sm:px-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <BanTarget ban={ban} />
                  <StatusBadge ban={ban} />
                </div>
                <p className="mt-3 break-words text-sm leading-relaxed text-navy-700">
                  {ban.reason}
                </p>
                <p className="mt-2 text-[11px] leading-relaxed text-navy-400">
                  {durationLabel(ban)} · Issued {formatApplicationDate(ban.createdAt)} by{" "}
                  <span className="font-semibold text-navy-600">{ban.createdBy}</span>
                  {ban.status === "revoked" && ban.revokedAt && (
                    <>
                      {" "}
                      · Unbanned {formatApplicationDate(ban.revokedAt)} by{" "}
                      <span className="font-semibold text-navy-600">
                        {ban.revokedBy ?? "staff"}
                      </span>
                    </>
                  )}
                  {ban.status === "expired" && ban.expiresAt && (
                    <> · Expired {formatApplicationDate(ban.expiresAt)}</>
                  )}
                </p>
              </article>
            ))}
          </div>
        )}
      </section>

      {editing && (
        <Modal
          title="Edit ban reason"
          description={`${BAN_KIND_META[editing.kind].label} · ${editing.target}`}
          onClose={() => {
            if (!editPending) setEditing(null);
          }}
        >
          <form onSubmit={submitEdit} className="space-y-4">
            <Field label="Reason shown to the player" htmlFor="ban-edit-reason">
              <textarea
                id="ban-edit-reason"
                className="input"
                rows={3}
                maxLength={300}
                value={editReason}
                onChange={(event) => setEditReason(event.target.value)}
              />
            </Field>
            {editError && <ErrorNote>{editError}</ErrorNote>}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                className="btn-ghost !py-2.5 text-xs"
                onClick={() => setEditing(null)}
                disabled={editPending}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="btn-primary !py-2.5 text-xs"
                disabled={editPending || editReason.trim().length < 3}
              >
                {editPending ? "Saving…" : "Save reason"}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {revoking && (
        <Modal
          title={revoking.kind === "player" ? "Unban player" : "Remove IP ban"}
          onClose={() => {
            if (!revokePending) setRevoking(null);
          }}
        >
          <p className="text-sm leading-relaxed text-navy-600">
            {revoking.kind === "player" ? (
              <>
                Unban <strong className="font-mono text-navy-900">{revoking.target}</strong>?
                Website access is restored when no other active restriction applies, and the
                Minecraft server restriction is removed.
              </>
            ) : (
              <>
                Remove the IP ban for{" "}
                <strong className="font-mono text-navy-900">{revoking.target}</strong>? Players on
                this address can connect again.
              </>
            )}
          </p>
          <p className="mt-2 text-[11px] leading-relaxed text-navy-400">
            The ban stays in the history record with your account marked as the staff member who
            removed it.
          </p>
          {revokeError && (
            <div className="mt-3">
              <ErrorNote>{revokeError}</ErrorNote>
            </div>
          )}
          <div className="mt-6 flex justify-end gap-2">
            <button
              type="button"
              className="btn-ghost !py-2.5 text-xs"
              onClick={() => setRevoking(null)}
              disabled={revokePending}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn !bg-red-600 !py-2.5 text-xs !text-white hover:!bg-red-700"
              onClick={() => void confirmRevoke()}
              disabled={revokePending}
            >
              {revokePending
                ? "Working…"
                : revoking.kind === "player"
                  ? "Unban player"
                  : "Remove IP ban"}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
