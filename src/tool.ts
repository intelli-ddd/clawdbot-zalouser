import { Type } from "@sinclair/typebox";
import { ensureApi, isAuthenticated, ThreadType } from "./zca.js";
import { sendMessageZalouser, sendImageZalouser, sendLinkZalouser } from "./send.js";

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
export const ZalouserToolSchema = Type.Object(
  {
    action: stringEnum(ACTIONS, { description: `Action to perform: ${ACTIONS.join(", ")}` }),
    threadId: Type.Optional(Type.String({ description: "Thread ID for messaging" })),
    message: Type.Optional(Type.String({ description: "Message text" })),
    isGroup: Type.Optional(Type.Boolean({ description: "Is group chat" })),
    profile: Type.Optional(Type.String({ description: "Profile name" })),
    query: Type.Optional(Type.String({ description: "Search query" })),
    url: Type.Optional(Type.String({ description: "URL for media/link" })),
  },
  { additionalProperties: false },
);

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

export async function executeZalouserTool(
  _toolCallId: string,
  params: ToolParams,
): Promise<ToolResult> {
  const profile = params.profile || "default";

  try {
    switch (params.action) {
      case "send": {
        if (!params.threadId || !params.message) {
          throw new Error("threadId and message required for send action");
        }
        const result = await sendMessageZalouser(params.threadId, params.message, {
          profile,
          isGroup: params.isGroup,
        });
        if (!result.ok) {
          throw new Error(result.error || "Failed to send message");
        }
        return json({ success: true, messageId: result.messageId });
      }

      case "image": {
        if (!params.threadId) {
          throw new Error("threadId required for image action");
        }
        if (!params.url) {
          throw new Error("url required for image action");
        }
        const result = await sendImageZalouser(params.threadId, params.url, {
          profile,
          caption: params.message,
          isGroup: params.isGroup,
        });
        if (!result.ok) {
          throw new Error(result.error || "Failed to send image");
        }
        return json({ success: true, messageId: result.messageId });
      }

      case "link": {
        if (!params.threadId || !params.url) {
          throw new Error("threadId and url required for link action");
        }
        const result = await sendLinkZalouser(params.threadId, params.url, {
          profile,
          isGroup: params.isGroup,
        });
        if (!result.ok) {
          throw new Error(result.error || "Failed to send link");
        }
        return json({ success: true, messageId: result.messageId });
      }

      case "friends": {
        const api = await ensureApi(profile);
        const rawFriends = await api.getAllFriends();
        const friends = Array.isArray(rawFriends)
          ? rawFriends.map((f: any) => ({
              userId: String(f.userId ?? f.id ?? ""),
              displayName: f.displayName ?? f.name ?? f.zaloName ?? "",
              avatar: f.avatar ?? undefined,
            }))
          : [];
        if (params.query) {
          const q = params.query.toLowerCase();
          const filtered = friends.filter(
            (f) =>
              f.displayName.toLowerCase().includes(q) ||
              f.userId.includes(q),
          );
          return json(filtered);
        }
        return json(friends);
      }

      case "groups": {
        const api = await ensureApi(profile);
        const rawGroups = await api.getAllGroups();
        const groups = Array.isArray(rawGroups)
          ? rawGroups.map((g: any) => ({
              groupId: String(g.groupId ?? g.id ?? ""),
              name: g.name ?? "",
              memberCount: g.memberCount ?? undefined,
            }))
          : [];
        return json(groups);
      }

      case "me": {
        const api = await ensureApi(profile);
        const info = await api.fetchAccountInfo();
        if (!info) {
          throw new Error("Failed to get profile");
        }
        return json({
          userId: String((info as any).id ?? api.getOwnId()),
          displayName: (info as any).name ?? (info as any).displayName ?? "",
          avatar: (info as any).avatar ?? undefined,
        });
      }

      case "status": {
        const authenticated = await isAuthenticated(profile);
        return json({
          authenticated,
          message: authenticated ? "Logged in" : "Not authenticated",
        });
      }

      default: {
        params.action satisfies never;
        throw new Error(
          `Unknown action: ${String(params.action)}. Valid actions: send, image, link, friends, groups, me, status`,
        );
      }
    }
  } catch (err) {
    return json({
      error: err instanceof Error ? err.message : String(err),
    });
  }
}
