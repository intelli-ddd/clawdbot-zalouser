# openclaw-zalouser

> OpenClaw plugin for Zalo Personal Account messaging — powered by [zca-js](https://github.com/RFS-ADRENO/zca-js)

🚀 **No paid CLI license required!** Uses the open-source `zca-js` library directly.

## Features

- 📱 **QR Code Login** — Scan with Zalo app to authenticate
- 💬 **Send Messages** — Text, images, links to users and groups
- 👥 **Friends & Groups** — List and search your contacts
- 🔄 **Real-time Listener** — Receive incoming messages via webhook
- 🔐 **Credential Persistence** — Stay logged in across restarts
- 🖼️ **Image Support** — Built-in image metadata parser (no sharp dependency)

## Install

```bash
openclaw plugins install openclaw-zalouser
```

## Setup

### 1. Login with QR Code

```bash
openclaw channels login --channel zalouser
```

Scan the QR code with your Zalo app. Credentials are stored securely on your device.

### 2. Configure Access

```json5
{
  channels: {
    zalouser: {
      enabled: true,
      dmPolicy: "pairing",      // "pairing" | "allowlist" | "open"
      // allowFrom: ["userId1", "userId2"],  // for allowlist mode
    }
  }
}
```

### 3. Restart Gateway

```bash
openclaw gateway restart
```

## Agent Tool

The plugin registers a `zalouser` tool for AI agents with the following actions:

| Action | Description | Required Params |
|--------|-------------|-----------------|
| `send` | Send text message | `threadId`, `message` |
| `image` | Send image by URL | `threadId`, `url` |
| `link` | Send link | `threadId`, `url` |
| `friends` | List/search friends | `query` (optional) |
| `groups` | List groups | — |
| `me` | Get account info | — |
| `status` | Check auth status | — |

### Examples

```javascript
// Send a message
{ action: "send", threadId: "123456789", message: "Hello!" }

// Send to a group
{ action: "send", threadId: "987654321", message: "Hi team!", isGroup: true }

// Search friends
{ action: "friends", query: "John" }

// Send an image
{ action: "image", threadId: "123456789", url: "https://example.com/photo.jpg" }
```

## Multi-Account Support

```json5
{
  channels: {
    zalouser: {
      enabled: true,
      accounts: {
        personal: { profile: "default" },
        work: { profile: "work" }
      }
    }
  }
}
```

Use `--profile` to manage different accounts:

```bash
# Login with a specific profile
ZCA_PROFILE=work openclaw channels login --channel zalouser
```

## How It Works

This plugin uses [zca-js](https://github.com/RFS-ADRENO/zca-js) (MIT licensed) to interact with Zalo's web API directly. Unlike the `zca-cli` approach, **no paid license is needed**.

```
┌──────────┐     ┌──────────────┐     ┌─────────┐
│ OpenClaw │ ──► │ zca-js (API) │ ──► │  Zalo   │
│  Agent   │ ◄── │  (free/MIT)  │ ◄── │ Servers │
└──────────┘     └──────────────┘     └─────────┘
```

## ⚠️ Disclaimer

- This is an **unofficial** Zalo integration using reverse-engineered APIs
- Using this plugin may risk your Zalo account being restricted
- Not affiliated with Zalo or VNG Corporation
- Use at your own risk

## Credits

- **Plugin Author**: [intelliddd](https://github.com/intelli-ddd)
- **zca-js Library**: [RFS-ADRENO](https://github.com/RFS-ADRENO/zca-js)
- **OpenClaw**: [openclaw](https://github.com/openclaw/openclaw) (originally created for Clawdbot)

## License

MIT © [intelliddd](https://github.com/intelli-ddd)
