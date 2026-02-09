import { ensureApi, ThreadType, downloadMediaToFile, cleanupTempFile } from "./zca.js";

export type ZalouserSendOptions = {
  profile?: string;
  mediaUrl?: string;
  caption?: string;
  isGroup?: boolean;
};

export type ZalouserSendResult = {
  ok: boolean;
  messageId?: string;
  error?: string;
};

export async function sendMessageZalouser(
  threadId: string,
  text: string,
  options: ZalouserSendOptions = {},
): Promise<ZalouserSendResult> {
  const profile = options.profile || process.env.ZCA_PROFILE || "default";

  if (!threadId?.trim()) {
    return { ok: false, error: "No threadId provided" };
  }

  // Handle media sending
  if (options.mediaUrl) {
    return sendMediaZalouser(threadId, options.mediaUrl, {
      ...options,
      caption: text || options.caption,
    });
  }

  // Send text message via zca-js API
  try {
    const api = await ensureApi(profile);
    const type = options.isGroup ? ThreadType.Group : ThreadType.User;
    const msg = { body: text.slice(0, 2000) };
    const result = await api.sendMessage(msg, threadId.trim(), type);
    const msgId = (result as any)?.msgId ?? (result as any)?.messageId;
    return { ok: true, messageId: msgId ? String(msgId) : undefined };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

async function sendMediaZalouser(
  threadId: string,
  mediaUrl: string,
  options: ZalouserSendOptions = {},
): Promise<ZalouserSendResult> {
  const profile = options.profile || process.env.ZCA_PROFILE || "default";

  if (!threadId?.trim()) {
    return { ok: false, error: "No threadId provided" };
  }

  if (!mediaUrl?.trim()) {
    return { ok: false, error: "No media URL provided" };
  }

  let filePath: string | undefined;
  try {
    const api = await ensureApi(profile);
    const type = options.isGroup ? ThreadType.Group : ThreadType.User;

    // Download media to local file for zca-js
    filePath = await downloadMediaToFile(mediaUrl.trim());

    // Determine media type from URL
    const lowerUrl = mediaUrl.toLowerCase();
    if (lowerUrl.match(/\.(mp4|mov|avi|webm)$/)) {
      // Video
      const result = await (api as any).sendVideo?.(
        { body: options.caption ?? "", videoPath: filePath },
        threadId.trim(),
        type,
      );
      const msgId = (result as any)?.msgId ?? (result as any)?.messageId;
      return { ok: true, messageId: msgId ? String(msgId) : undefined };
    }

    // Image (default for most media)
    const msg = {
      body: options.caption ?? "",
      imagePath: filePath,
    };
    const result = await (api as any).sendImage?.(msg, threadId.trim(), type)
      ?? await api.sendMessage({ body: options.caption ?? "" }, threadId.trim(), type);
    const msgId = (result as any)?.msgId ?? (result as any)?.messageId;
    return { ok: true, messageId: msgId ? String(msgId) : undefined };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  } finally {
    if (filePath) {
      cleanupTempFile(filePath);
    }
  }
}

export async function sendImageZalouser(
  threadId: string,
  imageUrl: string,
  options: ZalouserSendOptions = {},
): Promise<ZalouserSendResult> {
  return sendMediaZalouser(threadId, imageUrl, {
    ...options,
    caption: options.caption,
  });
}

export async function sendLinkZalouser(
  threadId: string,
  url: string,
  options: ZalouserSendOptions = {},
): Promise<ZalouserSendResult> {
  const profile = options.profile || process.env.ZCA_PROFILE || "default";

  if (!threadId?.trim()) {
    return { ok: false, error: "No threadId provided" };
  }

  try {
    const api = await ensureApi(profile);
    const type = options.isGroup ? ThreadType.Group : ThreadType.User;
    // Send link as text message
    const result = await api.sendMessage({ body: url.trim() }, threadId.trim(), type);
    const msgId = (result as any)?.msgId ?? (result as any)?.messageId;
    return { ok: true, messageId: msgId ? String(msgId) : undefined };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
