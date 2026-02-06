/**
 * zca-js API manager – replaces the old zca-cli subprocess wrapper.
 *
 * Manages per-profile Zalo API instances, credential persistence,
 * login/logout flows, and provides a simple image-metadata getter so
 * zca-js can upload images without requiring sharp.
 */

import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";

import {
  Zalo,
  type Credentials,
  type API,
  type ImageMetadataGetter,
  type ImageMetadataGetterResponse,
  type LoginQRCallbackEvent,
  LoginQRCallbackEventType,
} from "zca-js";
import { ThreadType } from "zca-js";

// Re-export ThreadType for convenience
export { ThreadType };
export type { API, Credentials };

/* ------------------------------------------------------------------ */
/*  Credential storage                                                 */
/* ------------------------------------------------------------------ */

const CREDENTIALS_DIR = path.join(
  os.homedir(),
  ".config",
  "clawdbot",
  "zalouser",
);

function credentialsPath(profile: string): string {
  return path.join(CREDENTIALS_DIR, `credentials-${profile}.json`);
}

function ensureDir(dir: string): void {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

export function saveCredentials(profile: string, creds: Credentials): void {
  ensureDir(CREDENTIALS_DIR);
  fs.writeFileSync(credentialsPath(profile), JSON.stringify(creds, null, 2));
}

export function loadCredentials(profile: string): Credentials | null {
  const p = credentialsPath(profile);
  if (!fs.existsSync(p)) return null;
  try {
    return JSON.parse(fs.readFileSync(p, "utf-8")) as Credentials;
  } catch {
    return null;
  }
}

export function deleteCredentials(profile: string): void {
  const p = credentialsPath(profile);
  if (fs.existsSync(p)) {
    fs.unlinkSync(p);
  }
}

export function hasStoredCredentials(profile: string): boolean {
  return fs.existsSync(credentialsPath(profile));
}

/* ------------------------------------------------------------------ */
/*  Simple image-metadata getter (replaces sharp)                      */
/* ------------------------------------------------------------------ */

function readUint32BE(buf: Buffer, offset: number): number {
  return buf.readUInt32BE(offset);
}

function readUint16BE(buf: Buffer, offset: number): number {
  return buf.readUInt16BE(offset);
}

function readUint16LE(buf: Buffer, offset: number): number {
  return buf.readUInt16LE(offset);
}

function parsePngDimensions(
  buf: Buffer,
): { width: number; height: number } | null {
  // PNG magic: 89 50 4E 47 0D 0A 1A 0A
  if (buf.length < 24) return null;
  if (
    buf[0] !== 0x89 ||
    buf[1] !== 0x50 ||
    buf[2] !== 0x4e ||
    buf[3] !== 0x47
  )
    return null;
  return {
    width: readUint32BE(buf, 16),
    height: readUint32BE(buf, 20),
  };
}

function parseJpegDimensions(
  buf: Buffer,
): { width: number; height: number } | null {
  if (buf.length < 2 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let offset = 2;
  while (offset < buf.length - 1) {
    if (buf[offset] !== 0xff) break;
    const marker = buf[offset + 1];
    offset += 2;
    // SOF markers: C0-CF except C4 (DHT) and CC (DAC)
    if (
      marker >= 0xc0 &&
      marker <= 0xcf &&
      marker !== 0xc4 &&
      marker !== 0xc8 &&
      marker !== 0xcc
    ) {
      if (offset + 7 > buf.length) return null;
      return {
        height: readUint16BE(buf, offset + 1),
        width: readUint16BE(buf, offset + 3),
      };
    }
    // Skip segment
    if (offset + 2 > buf.length) break;
    const segLen = readUint16BE(buf, offset);
    offset += segLen;
  }
  return null;
}

function parseGifDimensions(
  buf: Buffer,
): { width: number; height: number } | null {
  if (buf.length < 10) return null;
  if (
    buf[0] !== 0x47 ||
    buf[1] !== 0x49 ||
    buf[2] !== 0x46 ||
    buf[3] !== 0x38
  )
    return null;
  return {
    width: readUint16LE(buf, 6),
    height: readUint16LE(buf, 8),
  };
}

function parseWebpDimensions(
  buf: Buffer,
): { width: number; height: number } | null {
  // RIFF....WEBP
  if (buf.length < 30) return null;
  if (
    buf[0] !== 0x52 ||
    buf[1] !== 0x49 ||
    buf[2] !== 0x46 ||
    buf[3] !== 0x46
  )
    return null;
  if (
    buf[8] !== 0x57 ||
    buf[9] !== 0x45 ||
    buf[10] !== 0x42 ||
    buf[11] !== 0x50
  )
    return null;
  // VP8 chunk at offset 12
  const chunkId = buf.toString("ascii", 12, 16);
  if (chunkId === "VP8 " && buf.length >= 30) {
    // Lossy WebP
    return {
      width: readUint16LE(buf, 26) & 0x3fff,
      height: readUint16LE(buf, 28) & 0x3fff,
    };
  }
  if (chunkId === "VP8L" && buf.length >= 25) {
    // Lossless WebP
    const bits = buf.readUInt32LE(21);
    return {
      width: (bits & 0x3fff) + 1,
      height: ((bits >> 14) & 0x3fff) + 1,
    };
  }
  return null;
}

export const imageMetadataGetter: ImageMetadataGetter = async (
  filePath: string,
): Promise<ImageMetadataGetterResponse> => {
  try {
    const stat = fs.statSync(filePath);
    const size = stat.size;
    // Read first 4KB for header parsing
    const fd = fs.openSync(filePath, "r");
    const headerBuf = Buffer.alloc(Math.min(4096, size));
    fs.readSync(fd, headerBuf, 0, headerBuf.length, 0);
    fs.closeSync(fd);

    const dims =
      parsePngDimensions(headerBuf) ??
      parseJpegDimensions(headerBuf) ??
      parseGifDimensions(headerBuf) ??
      parseWebpDimensions(headerBuf);

    if (dims) {
      return { width: dims.width, height: dims.height, size };
    }
    // Fallback: return size with placeholder dimensions
    return { width: 1, height: 1, size };
  } catch {
    return null;
  }
};

/* ------------------------------------------------------------------ */
/*  Media download helper                                              */
/* ------------------------------------------------------------------ */

const TEMP_DIR = path.join(os.tmpdir(), "openclaw-zalouser-media");

function extensionFromUrl(url: string): string {
  try {
    const pathname = new URL(url).pathname;
    const ext = path.extname(pathname).toLowerCase();
    if (ext && ext.length < 8) return ext;
  } catch {
    // ignore
  }
  return ".bin";
}

export async function downloadMediaToFile(url: string): Promise<string> {
  ensureDir(TEMP_DIR);
  const ext = extensionFromUrl(url);
  const filename = `zalo-media-${Date.now()}-${Math.random().toString(36).slice(2, 8)}${ext}`;
  const filePath = path.join(TEMP_DIR, filename);

  const resp = await fetch(url);
  if (!resp.ok || !resp.body) {
    throw new Error(`Failed to download media: ${resp.status} ${resp.statusText}`);
  }

  const ws = fs.createWriteStream(filePath);
  // Node 18+ fetch body is a ReadableStream; convert to Node stream
  await pipeline(Readable.fromWeb(resp.body as any), ws);
  return filePath;
}

export function cleanupTempFile(filePath: string): void {
  try {
    if (filePath.startsWith(TEMP_DIR) && fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  } catch {
    // best-effort cleanup
  }
}

/* ------------------------------------------------------------------ */
/*  Zalo API instance management                                       */
/* ------------------------------------------------------------------ */

interface ApiEntry {
  api: API;
  profile: string;
  ownId: string;
}

const apiInstances = new Map<string, ApiEntry>();

function createZaloInstance(): Zalo {
  return new Zalo({
    selfListen: false,
    checkUpdate: false,
    logging: false,
    imageMetadataGetter,
  });
}

/**
 * Get the cached API instance for a profile (or null if not logged in).
 */
export function getApi(profile: string): API | null {
  return apiInstances.get(profile)?.api ?? null;
}

/**
 * Get the cached own user ID for a profile.
 */
export function getOwnId(profile: string): string | null {
  return apiInstances.get(profile)?.ownId ?? null;
}

/**
 * Attempt to login with stored credentials. Returns API if successful,
 * null if no stored credentials or login failed.
 */
export async function loginWithStoredCredentials(
  profile: string,
): Promise<API | null> {
  // If already have an active instance, return it
  const existing = apiInstances.get(profile);
  if (existing) return existing.api;

  const creds = loadCredentials(profile);
  if (!creds) return null;

  try {
    const zalo = createZaloInstance();
    const api = await zalo.login(creds);
    const ownId = api.getOwnId();
    apiInstances.set(profile, { api, profile, ownId });
    return api;
  } catch {
    // Credentials might be expired/invalid
    return null;
  }
}

/**
 * Ensure we have a valid API instance. Tries stored credentials first.
 * Throws if not authenticated.
 */
export async function ensureApi(profile: string): Promise<API> {
  const existing = apiInstances.get(profile);
  if (existing) return existing.api;

  const api = await loginWithStoredCredentials(profile);
  if (!api) {
    throw new Error(
      `Zalouser not authenticated (profile: ${profile}). Login required.`,
    );
  }
  return api;
}

/**
 * Check if a profile is authenticated (has stored credentials and can login).
 */
export async function isAuthenticated(profile: string): Promise<boolean> {
  if (apiInstances.has(profile)) return true;
  if (!hasStoredCredentials(profile)) return false;
  try {
    const api = await loginWithStoredCredentials(profile);
    return api !== null;
  } catch {
    return false;
  }
}

/**
 * Login via QR code. Returns the API instance.
 * The callback receives QR events for display.
 */
export async function loginQR(
  profile: string,
  callback?: (event: LoginQRCallbackEvent) => unknown,
): Promise<API> {
  // Close existing instance if any
  closeApi(profile);

  const zalo = createZaloInstance();
  const api = await zalo.loginQR(undefined, (event) => {
    // On GotLoginInfo, save credentials
    if (event.type === LoginQRCallbackEventType.GotLoginInfo && event.data) {
      const creds: Credentials = {
        imei: event.data.imei,
        cookie: event.data.cookie,
        userAgent: event.data.userAgent,
      };
      saveCredentials(profile, creds);
    }
    callback?.(event);
  });

  const ownId = api.getOwnId();
  apiInstances.set(profile, { api, profile, ownId });
  return api;
}

/**
 * Pending QR login state for gateway flows.
 */
interface PendingQrLogin {
  promise: Promise<API>;
  qrDataUrl: string | null;
  qrReady: Promise<string>;
  completed: boolean;
  error?: string;
}

const pendingQrLogins = new Map<string, PendingQrLogin>();

/**
 * Start a QR login flow (for gateway). Returns the QR data URL when available.
 */
export async function startQrLogin(
  profile: string,
  timeoutMs: number = 60000,
): Promise<{ qrDataUrl?: string; message: string }> {
  // Close any previous pending
  pendingQrLogins.delete(profile);
  closeApi(profile);

  let qrResolve!: (url: string) => void;
  let qrReject!: (err: Error) => void;
  const qrReady = new Promise<string>((res, rej) => {
    qrResolve = res;
    qrReject = rej;
  });

  const pending: PendingQrLogin = {
    promise: null as any,
    qrDataUrl: null,
    qrReady,
    completed: false,
  };

  pending.promise = loginQR(profile, (event) => {
    if (
      event.type === LoginQRCallbackEventType.QRCodeGenerated &&
      event.data?.image
    ) {
      const dataUrl = event.data.image.startsWith("data:")
        ? event.data.image
        : `data:image/png;base64,${event.data.image}`;
      pending.qrDataUrl = dataUrl;
      qrResolve(dataUrl);
    } else if (event.type === LoginQRCallbackEventType.QRCodeExpired) {
      qrReject(new Error("QR code expired"));
    } else if (event.type === LoginQRCallbackEventType.QRCodeDeclined) {
      qrReject(new Error("QR code declined"));
    }
  });

  pending.promise
    .then(() => {
      pending.completed = true;
    })
    .catch((err) => {
      pending.error = String(err);
      pending.completed = true;
    });

  pendingQrLogins.set(profile, pending);

  // Wait for QR code or timeout
  try {
    const timer = new Promise<never>((_, rej) =>
      setTimeout(() => rej(new Error("Timeout waiting for QR code")), Math.min(timeoutMs, 30000)),
    );
    const qrDataUrl = await Promise.race([qrReady, timer]);
    return { qrDataUrl, message: "Scan QR code with Zalo app" };
  } catch (err) {
    return { message: String(err instanceof Error ? err.message : err) };
  }
}

/**
 * Wait for a pending QR login to complete.
 */
export async function waitQrLogin(
  profile: string,
  timeoutMs: number = 60000,
): Promise<{ connected: boolean; message: string }> {
  // Check if already logged in
  if (apiInstances.has(profile)) {
    return { connected: true, message: "Already logged in" };
  }

  const pending = pendingQrLogins.get(profile);
  if (!pending) {
    // No pending login, try stored credentials
    const api = await loginWithStoredCredentials(profile);
    return api
      ? { connected: true, message: "Login successful" }
      : { connected: false, message: "No pending login session" };
  }

  if (pending.completed) {
    pendingQrLogins.delete(profile);
    return pending.error
      ? { connected: false, message: pending.error }
      : { connected: true, message: "Login successful" };
  }

  try {
    const timer = new Promise<never>((_, rej) =>
      setTimeout(() => rej(new Error("Timeout")), timeoutMs),
    );
    await Promise.race([pending.promise, timer]);
    pendingQrLogins.delete(profile);
    return { connected: true, message: "Login successful" };
  } catch (err) {
    return {
      connected: false,
      message: err instanceof Error ? err.message : "Login pending",
    };
  }
}

/**
 * Logout: close API instance, delete stored credentials.
 */
export function logout(profile: string): void {
  closeApi(profile);
  deleteCredentials(profile);
}

/**
 * Close a cached API instance (stops listener, etc).
 */
export function closeApi(profile: string): void {
  const entry = apiInstances.get(profile);
  if (entry) {
    try {
      entry.api.listener.stop();
    } catch {
      // ignore
    }
    apiInstances.delete(profile);
  }
}

/* ------------------------------------------------------------------ */
/*  Convenience: check if zca-js is available (always true)            */
/* ------------------------------------------------------------------ */

export async function checkZcaInstalled(): Promise<boolean> {
  return true;
}
