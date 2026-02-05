/**
 * Agent tool for Zalo Personal Account.
 * Actions: send, image, link, friends, groups, me, status
 */

import { Type } from "@sinclair/typebox";

import { ensureApi, isAuthenticated, ThreadType } from "./zca.js";
import type { ZcaFriend, ZcaGroup, ZcaUserInfo } from "./types.js";

const ACTIONS = ["send", "image", "link", "friends", "groups", "me", "status"] as const;

function stringEnum<T extends readonly string[]>(
  values: T,
  options: { description?: string } = {},
) {
  return Type.Unsafe<T[number]>({
    type: "string",
    enum: [...values],
    ...options,
  });
}

// Tool schema - avoiding Type.Union per tool schema guardrails
export const ZalouserToolSchema = Type.Object({
  action: stringEnum(ACTIONS, { description: `Action to perform: ${ACTIONS.join(", ")}` }),
  threadId: Type.Optional(
    Type.String({ description: "Thread ID for messaging" }),
  ),
  message: Type.Optional(Type.String({ description: "Message text" })),
  isGroup: Type.Optional(Type.Boolean({ description: "Is group chat" })),
  profile: Type.Optional(Type.String({ description: "Profile name" })),
  query: Type.Optional(Type.String({ description: "Search query" })),
  url: Type.Optional(Type.String({ description: "URL for media/link" })),
}, { additionalProperties: false });

type ToolParams = {
  action: (typeof ACTIONS)[number];
  threadId?: string;
  message?: string;
  isGroup?: boolean;
  profile?: string;
  query?: string;
  url?: string;
};

type ToolResult = {
  content: Array<{ type: string; text: string }>;
  details: unknown;
};

function json(payload: unknown): ToolResult {
  return {
    content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
    details: payload,
  };
}

function resolveProfile(profile?: string): string {
  return profile || process.env.ZCA_PROFILE || "default";
}

async function getFriendsList(profile: string): Promise<ZcaFriend[]> {
  const api = await ensureApi(profile);
  const users = await api.getAllFriends();
  return (Array.isArray(users) ? users : []).map((u) => ({
    userId: String(u.userId),
    displayName: u.displayName ?? u.zaloName ?? "",
    avatar: u.avatar ?? undefined,
    zaloName: u.zaloName ?? undefined,
  }));
}

async function getGroupsList(profile: string): Promise<ZcaGroup[]> {
  const api = await ensureApi(profile);
  const result = await api.getAllGroups();
  const groupIds = Object.keys(result?.gridVerMap ?? {});
  if (groupIds.length === 0) return [];

  // Batch fetch group info
  const info = await api.getGroupInfo(groupIds);
  const groups: ZcaGroup[] = [];
  for (const [gid, ginfo] of Object.entries(info?.gridInfoMap ?? {})) {
    groups.push({
      groupId: gid,
      name: ginfo.name ?? "",
      memberCount: ginfo.totalMember ?? ginfo.memberIds?.length,
    });
  }
  return groups;
}

export async function executeZalouserTool(
  _toolCallId: string,
  params: ToolParams,
): Promise<ToolResult> {
  try {
    const profile = resolveProfile(params.profile);

    switch (params.action) {
      case "send": {
        if (!params.threadId || !params.message) {
          throw new Error("threadId and message required for send action");
        }
        const api = await ensureApi(profile);
        const type = params.isGroup ? ThreadType.Group : ThreadType.User;
        const result = await api.sendMessage(
          params.message,
          params.threadId,
          type,
        );
        return json({
          success: true,
          messageId: result?.message?.msgId,
        });
      }

      case "image": {
        if (!params.threadId) {
          throw new Error("threadId required for image action");
        }
        if (!params.url) {
          throw new Error("url required for image action");
        }
        // Import send module to handle download + upload
        const { sendMessageZalouser } = await import("./send.js");
        const result = await sendMessageZalouser(
          params.threadId,
          params.message ?? "",
          {
            profile,
            mediaUrl: params.url,
            isGroup: params.isGroup,
          },
        );
        if (!result.ok) {
          throw new Error(result.error || "Failed to send image");
        }
        return json({ success: true, messageId: result.messageId });
      }

      case "link": {
        if (!params.threadId || !params.url) {
          throw new Error("threadId and url required for link action");
        }
        const api = await ensureApi(profile);
        const type = params.isGroup ? ThreadType.Group : ThreadType.User;
        const result = await api.sendLink(
          { link: params.url, msg: params.message },
          params.threadId,
          type,
        );
        return json({ success: true, messageId: result?.msgId });
      }

      case "friends": {
        const friends = await getFriendsList(profile);
        if (params.query) {
          const q = params.query.toLowerCase();
          const filtered = friends.filter(
            (f) =>
              f.displayName?.toLowerCase().includes(q) ||
              f.zaloName?.toLowerCase().includes(q) ||
              f.userId.includes(q),
          );
          return json(filtered);
        }
        return json(friends);
      }

      case "groups": {
        const groups = await getGroupsList(profile);
        return json(groups);
      }

      case "me": {
        const api = await ensureApi(profile);
        const info = await api.fetchAccountInfo();
        const userInfo: ZcaUserInfo = {
          userId: String(info.userId),
          displayName: info.displayName ?? info.zaloName ?? "",
          avatar: info.avatar ?? undefined,
        };
        return json(userInfo);
      }

      case "status": {
        const authenticated = await isAuthenticated(profile);
        return json({
          authenticated,
          output: authenticated
            ? "Zalo Personal account is authenticated"
            : "Not authenticated – login required",
        });
      }

      default:
        throw new Error(
          `Unknown action: ${params.action}. Valid actions: send, image, link, friends, groups, me, status`,
        );
    }
  } catch (err) {
    return json({
      error: err instanceof Error ? err.message : String(err),
    });
  }
}
