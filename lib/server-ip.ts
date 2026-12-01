import { invalidateSiteData } from "./cache";
import { withTransaction } from "./db";

const IP_KEY = "site.ip";
const DISPLAY_KEY = "site.ip.display";

/**
 * Persists the single public server address. The optional display override is
 * cleared in the same transaction so the homepage card derives from the address
 * that was just saved instead of showing a previous one.
 */
export async function saveServerAddress(ip: string): Promise<void> {
  await withTransaction(async (client) => {
    await client.query(
      "INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = excluded.value",
      [IP_KEY, ip],
    );
    await client.query(
      "INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = excluded.value",
      [DISPLAY_KEY, ""],
    );
  });
  invalidateSiteData();
}
