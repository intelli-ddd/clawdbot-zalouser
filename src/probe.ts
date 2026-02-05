/**
 * Probe (health check) for a Zalouser account.
 */

import { ensureApi } from "./zca.js";
import type { ZcaUserInfo } from "./types.js";

export interface ZalouserProbeResult {
  ok: boolean;
  user?: ZcaUserInfo;
  error?: string;
}

export async function probeZalouser(
  profile: string,
  _timeoutMs?: number,
): Promise<ZalouserProbeResult> {
  try {
    const api = await ensureApi(profile);
    const info = await api.fetchAccountInfo();
    if (!info?.userId) {
      return { ok: false, error: "Failed to fetch account info" };
    }
    return {
      ok: true,
      user: {
        userId: String(info.userId),
        displayName: info.displayName ?? info.zaloName ?? "",
        avatar: info.avatar ?? undefined,
      },
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
