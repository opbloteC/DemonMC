"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckIcon, CopyIcon, PencilIcon, ServerIcon } from "@/components/icons";
import { isServerAddress } from "@/lib/validation";
import {
  apiRequest,
  ErrorNote,
  errorMessage,
  Field,
  PageSectionHeader,
  Spinner,
  type Notify,
} from "./ui";

const COPY_RESET_MS = 2000;

export function ServerIpTab({ notify }: { notify: Notify }) {
  const router = useRouter();
  const [ip, setIp] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [editing, setEditing] = useState(false);
  const [copied, setCopied] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = useCallback(async () => {
    try {
      setLoadError("");
      const data = await apiRequest<{ ip: string }>("/api/admin/server-ip");
      setIp(data.ip);
    } catch (err) {
      setLoadError(errorMessage(err));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    return () => {
      if (copyTimer.current) clearTimeout(copyTimer.current);
    };
  }, []);

  async function copy() {
    if (!ip) return;

    const legacyCopy = () => {
      const area = document.createElement("textarea");
      area.value = ip;
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand("copy");
      area.remove();
      if (!ok) throw new Error("copy rejected");
    };

    try {
      if (navigator.clipboard?.writeText) {
        try {
          await navigator.clipboard.writeText(ip);
        } catch {
          legacyCopy();
        }
      } else {
        legacyCopy();
      }
      setCopied(true);
      if (copyTimer.current) clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopied(false), COPY_RESET_MS);
    } catch {
      setCopied(false);
    }
  }

  function startEdit() {
    setDraft(ip ?? "");
    setError("");
    setEditing(true);
  }

  function cancelEdit() {
    setDraft(ip ?? "");
    setError("");
    setEditing(false);
  }

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const value = draft.trim();
    if (!value) {
      setError("Enter the server address.");
      return;
    }
    if (!isServerAddress(value)) {
      setError(
        "That address is not valid. Use letters, numbers, dots, hyphens and underscores, with an optional port — for example my_server.example.net:25005.",
      );
      return;
    }

    setError("");
    setPending(true);
    try {
      const data = await apiRequest<{ ip: string }>("/api/admin/server-ip", {
        method: "PATCH",
        body: { ip: value },
      });
      setIp(data.ip);
      setDraft(data.ip);
      setEditing(false);
      notify("Server address saved. Every page now uses it.");
      router.refresh();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <div>
      <PageSectionHeader
        title="Server IP Settings"
        description="The single Minecraft address for the whole site. Change it here and every page follows automatically."
        action={
          <span className="badge border-aqua-200 bg-aqua-50 text-aqua-700">
            <ServerIcon width={12} height={12} />
            Central setting
          </span>
        }
      />

      {loadError && (
        <div className="mt-5">
          <ErrorNote>{loadError}</ErrorNote>
          <button type="button" onClick={() => void load()} className="btn-subtle mt-3 !py-2 text-xs">
            Try again
          </button>
        </div>
      )}

      {!ip && !loadError && (
        <div className="panel mt-5 px-6 py-16">
          <Spinner label="Loading server address" />
        </div>
      )}

      {ip && (
        <div className="mt-5 grid gap-5 lg:grid-cols-[1.25fr_1fr]">
          <section className="panel p-5">
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-aqua-100 bg-aqua-50 text-aqua-700">
                <ServerIcon width={18} height={18} />
              </span>
              <div className="min-w-0">
                <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-navy-400">
                  Current server address
                </p>
                <p className="mt-0.5 text-[11px] leading-relaxed text-navy-400">
                  Saved in the database and shown across the network.
                </p>
              </div>
            </div>

            <div className="mt-4 rounded-xl border border-aqua-100 bg-aqua-50/40 px-4 py-4">
              <div className="flex flex-wrap items-center gap-3">
                <p className="min-w-0 flex-1 break-all font-mono text-base font-semibold tracking-[0.02em] text-navy-900 sm:text-lg">
                  {ip}
                </p>
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={copy}
                    title={copied ? "Copied!" : "Copy server IP"}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-[11px] font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-aqua-400/70 ${
                      copied
                        ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                        : "border-aqua-200 bg-white text-navy-700 hover:border-aqua-300 hover:text-navy-900"
                    }`}
                  >
                    {copied ? (
                      <CheckIcon width={13} height={13} />
                    ) : (
                      <CopyIcon width={13} height={13} />
                    )}
                    {copied ? "Copied!" : "Copy IP"}
                  </button>
                  {!editing && (
                    <button
                      type="button"
                      onClick={startEdit}
                      className="btn-subtle !py-2 text-[11px]"
                    >
                      <PencilIcon width={13} height={13} />
                      Edit
                    </button>
                  )}
                </div>
              </div>
              <span role="status" aria-live="polite" className="sr-only">
                {copied ? "Server IP copied" : ""}
              </span>
            </div>

            {editing && (
              <form onSubmit={save} className="mt-4 rounded-xl border border-aqua-100 bg-white p-4">
                <Field
                  label="New server address"
                  htmlFor="server-ip-input"
                  hint="Letters, numbers, dots, hyphens and underscores are allowed, plus an optional port. Capital letters and underscores are preserved. The homepage hides the port visually; Copy IP and the rest of the site still use the complete address."
                >
                  <input
                    id="server-ip-input"
                    className="input font-mono text-[13px]"
                    required
                    minLength={3}
                    maxLength={253}
                    spellCheck={false}
                    autoCapitalize="off"
                    autoCorrect="off"
                    disabled={pending}
                    value={draft}
                    onChange={(event) => {
                      setDraft(event.target.value);
                      if (error) setError("");
                    }}
                    placeholder="play.example.net"
                  />
                </Field>

                {error && (
                  <div className="mt-3">
                    <ErrorNote>{error}</ErrorNote>
                  </div>
                )}

                <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                  <p className="text-[11px] leading-relaxed text-navy-400">
                    Saving updates every page that shows the address.
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={cancelEdit}
                      disabled={pending}
                      className="btn-subtle !py-2.5 text-xs"
                    >
                      Cancel
                    </button>
                    <button type="submit" disabled={pending} className="btn-primary !py-2.5 text-xs">
                      {pending ? "Saving…" : "Save Changes"}
                    </button>
                  </div>
                </div>
              </form>
            )}
          </section>

          <aside className="panel h-fit p-5">
            <h3 className="font-display text-sm font-semibold text-navy-900">Where it appears</h3>
            <p className="mt-1 text-[11px] leading-relaxed text-navy-400">
              Every surface reads this one value, so there is nothing else to update.
            </p>
            <ul className="mt-3 space-y-2 text-xs text-navy-600">
              <li className="flex items-center gap-2">
                <CheckIcon width={12} height={12} className="shrink-0 text-emerald-600" />
                Homepage status card and copy button
              </li>
              <li className="flex items-center gap-2">
                <CheckIcon width={12} height={12} className="shrink-0 text-emerald-600" />
                Site footer
              </li>
              <li className="flex items-center gap-2">
                <CheckIcon width={12} height={12} className="shrink-0 text-emerald-600" />
                Login, register and password reset pages
              </li>
              <li className="flex items-center gap-2">
                <CheckIcon width={12} height={12} className="shrink-0 text-emerald-600" />
                Page metadata and live status lookups
              </li>
            </ul>
            <p className="mt-4 rounded-lg border border-aqua-100 bg-aqua-50/50 px-3 py-2 text-[11px] leading-relaxed text-navy-500">
              Copy always copies the exact saved address, including the port, underscores and
              capital letters. The homepage status card shows the hostname only; the public status
              card may render it in the site&apos;s styled font.
            </p>
          </aside>
        </div>
      )}
    </div>
  );
}
