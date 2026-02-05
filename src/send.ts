/**
 * Message sending via zca-js API.
 */

import {
  ensureApi,
  downloadMediaToFile,
  cleanupTempFile,
  ThreadType,
} from "./zca.js";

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

  // Send text message
  try {
    const api = await ensureApi(profile);
    const type = options.isGroup ? ThreadType.Group : ThreadType.User;
    const result = await api.sendMessage(
      text.slice(0, 2000),
      threadId.trim(),
      type,
    );
    const msgId = result?.message?.msgId;
    return {
      ok: true,
      messageId: msgId != null ? String(msgId) : undefined,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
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

  let tempFile: string | null = null;
  try {
    const api = await ensureApi(profile);
    const type = options.isGroup ? ThreadType.Group : ThreadType.User;

    // Download media to temp file
    tempFile = await downloadMediaToFile(mediaUrl.trim());

    // Send as message with attachment
    const result = await api.sendMessage(
      {
        msg: options.caption?.slice(0, 2000) ?? "",
        attachments: [tempFile],
      },
      threadId.trim(),
      type,
    );
    const msgId =
      result?.message?.msgId ?? result?.attachment?.[0]?.msgId;
    return {
      ok: true,
      messageId: msgId != null ? String(msgId) : undefined,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  } finally {
    if (tempFile) cleanupTempFile(tempFile);
  }
}

export async function sendImageZalouser(
  threadId: string,
  imageUrl: string,
  options: ZalouserSendOptions = {},
): Promise<ZalouserSendResult> {
  return sendMediaZalouser(threadId, imageUrl, options);
}

export async function sendLinkZalouser(
  threadId: string,
  url: string,
  options: ZalouserSendOptions = {},
): Promise<ZalouserSendResult> {
  const profile = options.profile || process.env.ZCA_PROFILE || "default";

  try {
    const api = await ensureApi(profile);
    const type = options.isGroup ? ThreadType.Group : ThreadType.User;
    const result = await api.sendLink(
      { link: url.trim() },
      threadId.trim(),
      type,
    );
    return {
      ok: true,
      messageId: result?.msgId ? String(result.msgId) : undefined,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
