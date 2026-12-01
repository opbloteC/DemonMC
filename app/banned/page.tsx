import type { Metadata } from "next";
import { cookies } from "next/headers";
import { DiscordIcon, ShieldIcon } from "@/components/icons";
import { BrandLogo } from "@/components/logo";
import { getBranding } from "@/lib/branding";
import { getContent } from "@/lib/content";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const branding = await getBranding();
  return {
    title: "Account restricted",
    description: `${branding.name} account restriction.`,
    robots: { index: false, follow: false },
  };
}

function readReason(raw: string | undefined): string | null {
  if (!raw) return null;
  try {
    const decoded = Buffer.from(raw, "base64url").toString("utf8");
    const cleaned = decoded.replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, 300);
    return cleaned.length > 0 ? cleaned : null;
  } catch {
    return null;
  }
}

export default async function BannedPage() {
  const store = await cookies();
  const reason = readReason(store.get("demonmc_ban_reason")?.value);
  const [copy, settings] = await Promise.all([getContent(), getSettings()]);

  return (
    <div className="hero-shell relative flex min-h-screen flex-col">
      <div className="hero-grid" aria-hidden="true" />
      <div className="hero-glow" aria-hidden="true" />

      <main className="relative z-10 flex flex-1 items-center justify-center px-5 py-14">
        <div className="w-full max-w-[480px] animate-fade-up text-center">
          <BrandLogo
            name={copy["brand.login"]}
            variant="hero"
            className="mx-auto h-auto w-[min(70vw,310px)] max-w-full object-contain drop-shadow-[0_28px_46px_rgba(12,110,160,0.28)]"
          />

          <div className="panel relative mt-8 overflow-hidden p-7 text-center sm:p-9">
            <span
              className="absolute inset-x-10 top-0 h-1 rounded-full bg-gradient-to-r from-transparent via-red-500 to-transparent"
              aria-hidden="true"
            />
            <span className="inline-flex items-center gap-2 rounded-full border border-red-200 bg-red-50 px-4 py-1.5 text-[10px] font-bold uppercase tracking-[0.22em] text-red-600">
              <ShieldIcon width={13} height={13} />
              Access restricted
            </span>

            <h1 className="mt-4 font-display text-3xl font-extrabold tracking-tight text-navy-900 sm:text-4xl">
              YOU ARE BANNED
            </h1>

            <div className="mt-6 rounded-xl border border-red-100 bg-red-50/70 px-4 py-4 text-left">
              <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-red-500">
                Reason
              </p>
              <p className="mt-1.5 whitespace-pre-line break-words text-sm font-medium leading-relaxed text-navy-800">
                {reason ?? "Your access to this server has been restricted by staff."}
              </p>
            </div>

            <div className="mt-6">
              <p className="font-display text-sm font-bold text-navy-900">
                Think this ban is unfair?
              </p>
              <p className="mt-1.5 text-sm leading-relaxed text-navy-500">
                If you believe this ban was a mistake, contact the DemonMC staff team through
                Discord. Our staff will review your case and reply there.
              </p>
            </div>

            <a
              href={settings.discord}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-primary mt-6 w-full !py-3"
            >
              <DiscordIcon width={18} height={18} />
              Continue to Discord
            </a>
          </div>
        </div>
      </main>
    </div>
  );
}
