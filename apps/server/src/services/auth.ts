import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import type { IncomingMessage } from "node:http";
import { ADMIN_PIN_MIN_LENGTH, type Role } from "@handoff/shared";
import type { SettingsService } from "./settings.js";

const PIN_HASH_KEY = "admin_pin_hash";
export const SESSION_COOKIE = "ho_admin";
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const LOGIN_WINDOW_MS = 60_000;
const LOGIN_MAX_ATTEMPTS = 5;

function hashPin(pin: string, salt = randomBytes(16)): string {
  const hash = scryptSync(pin, salt, 32);
  return `scrypt:${salt.toString("hex")}:${hash.toString("hex")}`;
}

function verifyPin(pin: string, stored: string): boolean {
  const [scheme, saltHex, hashHex] = stored.split(":");
  if (scheme !== "scrypt" || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, "hex");
  const actual = scryptSync(pin, Buffer.from(saltHex, "hex"), expected.length);
  return timingSafeEqual(expected, actual);
}

export function readCookie(header: string | undefined, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq < 0) continue;
    if (part.slice(0, eq).trim() === name) {
      return decodeURIComponent(part.slice(eq + 1).trim());
    }
  }
  return null;
}

export type LoginResult =
  | { ok: true; token: string }
  | { ok: false; reason: "rate_limited" | "invalid" | "no_pin" };

/**
 * Single shared admin PIN. Sessions live in memory, so a server restart signs
 * admins out; end users never need a session.
 */
export class AuthService {
  private sessions = new Map<string, number>();
  private attempts = new Map<string, number[]>();

  constructor(private settings: SettingsService) {
    const envPin = process.env.ADMIN_PIN;
    if (!this.pinSet() && envPin && envPin.length >= ADMIN_PIN_MIN_LENGTH) {
      this.settings.set(PIN_HASH_KEY, hashPin(envPin));
    }
  }

  pinSet(): boolean {
    return !!this.settings.get(PIN_HASH_KEY);
  }

  roleForToken(token: string | null): Role {
    if (!token) return "user";
    const expires = this.sessions.get(token);
    if (!expires) return "user";
    if (expires < Date.now()) {
      this.sessions.delete(token);
      return "user";
    }
    return "admin";
  }

  roleForRequest(req: IncomingMessage | { headers: IncomingMessage["headers"] }): Role {
    return this.roleForToken(readCookie(req.headers.cookie, SESSION_COOKIE));
  }

  private rateLimited(ip: string): boolean {
    const now = Date.now();
    const recent = (this.attempts.get(ip) ?? []).filter((t) => now - t < LOGIN_WINDOW_MS);
    this.attempts.set(ip, recent);
    return recent.length >= LOGIN_MAX_ATTEMPTS;
  }

  private noteFailure(ip: string) {
    this.attempts.set(ip, [...(this.attempts.get(ip) ?? []), Date.now()]);
  }

  private createSession(): string {
    const token = randomBytes(32).toString("hex");
    this.sessions.set(token, Date.now() + SESSION_TTL_MS);
    return token;
  }

  login(pin: string, ip: string): LoginResult {
    const stored = this.settings.get(PIN_HASH_KEY);
    if (!stored) return { ok: false, reason: "no_pin" };
    if (this.rateLimited(ip)) return { ok: false, reason: "rate_limited" };
    if (!verifyPin(pin, stored)) {
      this.noteFailure(ip);
      return { ok: false, reason: "invalid" };
    }
    this.attempts.delete(ip);
    return { ok: true, token: this.createSession() };
  }

  /**
   * First-time setup when no PIN exists, otherwise a change that requires the
   * current PIN. Changing the PIN signs out every other session.
   */
  setPin(pin: string, currentPin: string | undefined, ip: string): LoginResult {
    const stored = this.settings.get(PIN_HASH_KEY);
    if (stored) {
      if (this.rateLimited(ip)) return { ok: false, reason: "rate_limited" };
      if (!currentPin || !verifyPin(currentPin, stored)) {
        this.noteFailure(ip);
        return { ok: false, reason: "invalid" };
      }
    }
    this.settings.set(PIN_HASH_KEY, hashPin(pin));
    this.sessions.clear();
    return { ok: true, token: this.createSession() };
  }

  logout(token: string | null) {
    if (token) this.sessions.delete(token);
  }

  sessionCookie(token: string): string {
    const maxAge = Math.floor(SESSION_TTL_MS / 1000);
    return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}`;
  }

  clearCookie(): string {
    return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0`;
  }
}
