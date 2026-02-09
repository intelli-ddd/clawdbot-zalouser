import type { ZcaUserInfo } from "./types.js";
import { ensureApi } from "./zca.js";

export interface ZalouserProbeResult {
  ok: boolean;
  user?: ZcaUserInfo;
  error?: string;
}

export async function probeZalouser(
  profile: string,
  timeoutMs?: number,
): Promise<ZalouserProbeResult> {
  try {
    const api = await ensureApi(profile);
    const timeoutPromise = timeoutMs
      ? new Promise<never>((_, rej) =>
          setTimeout(() => rej(new Error("Probe timeout")), timeoutMs),
        )
      : null;

    const infoPromise = api.fetchAccountInfo();
    const info = timeoutPromise
      ? await Promise.race([infoPromise, timeoutPromise])
      : await infoPromise;

    if (!info) {
      return { ok: false, error: "Failed to fetch account info" };
    }

    const user: ZcaUserInfo = {
      userId: String((info as any).id ?? api.getOwnId()),
      displayName: (info as any).name ?? (info as any).displayName ?? "",
      avatar: (info as any).avatar ?? undefined,
    };

    return { ok: true, user };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
