import type { FastifyInstance, FastifyReply } from "fastify";
import { LoginSchema, SetPinSchema, type AuthStatus, type Role } from "@handoff/shared";
import { readCookie, SESSION_COOKIE, type AuthService, type LoginResult } from "../services/auth.js";

declare module "fastify" {
  interface FastifyRequest {
    role: Role;
  }
}

/**
 * Routes end users may call. Every other /api route needs an admin session.
 * Handlers on this list still narrow what end users see or change.
 */
const USER_ROUTES = new Set([
  "GET /api/health",
  "GET /api/auth/me",
  "POST /api/auth/login",
  "POST /api/auth/logout",
  "POST /api/auth/pin",
  "GET /api/plugins",
  "GET /api/plugins/:id",
  "PATCH /api/plugins/:id/params",
  "POST /api/active-source",
  "GET /api/presets",
  "POST /api/presets",
  "GET /api/presets/:id",
  "PATCH /api/presets/:id",
  "DELETE /api/presets/:id",
  "POST /api/presets/:id/recall",
  "GET /api/playlists/playback",
  "GET /api/playlists",
  "POST /api/playlists",
  "GET /api/playlists/:id",
  "PATCH /api/playlists/:id",
  "DELETE /api/playlists/:id",
  "POST /api/playlists/:id/play",
  "POST /api/playlists/pause",
  "POST /api/playlists/resume",
  "POST /api/playlists/stop",
  "POST /api/playlists/next",
  "POST /api/playlists/prev",
  "GET /api/schedules",
  "POST /api/schedules",
  "PATCH /api/schedules/:id",
  "DELETE /api/schedules/:id",
  "GET /api/colour-ramp",
  "PUT /api/colour-ramp",
  "GET /api/colour-ramps",
  "GET /api/colour-ramps/:id",
  "POST /api/colour-ramps/:id/recall",
]);

function sendLoginFailure(reply: FastifyReply, result: Exclude<LoginResult, { ok: true }>) {
  if (result.reason === "rate_limited") {
    return reply.code(429).send({ error: "too many attempts, try again in a minute" });
  }
  if (result.reason === "no_pin") {
    return reply.code(409).send({ error: "no admin PIN set yet" });
  }
  return reply.code(401).send({ error: "wrong PIN" });
}

/** Must be registered before any other /api routes. */
export function registerAuth(app: FastifyInstance, auth: AuthService) {
  app.decorateRequest("role", "user");

  app.addHook("onRequest", async (req, reply) => {
    req.role = auth.roleForRequest(req);
    if (!req.url.startsWith("/api/") || req.role === "admin") return;
    const route = `${req.method} ${req.routeOptions.url ?? ""}`;
    if (!USER_ROUTES.has(route)) {
      return reply.code(401).send({ error: "admin login required" });
    }
  });

  app.get("/api/auth/me", async (req): Promise<AuthStatus> => ({
    role: req.role,
    pinSet: auth.pinSet(),
  }));

  app.post("/api/auth/login", async (req, reply) => {
    const { pin } = LoginSchema.parse(req.body);
    const result = auth.login(pin, req.ip);
    if (!result.ok) return sendLoginFailure(reply, result);
    reply.header("set-cookie", auth.sessionCookie(result.token));
    return { role: "admin", pinSet: true } satisfies AuthStatus;
  });

  app.post("/api/auth/logout", async (req, reply) => {
    auth.logout(readCookie(req.headers.cookie, SESSION_COOKIE));
    reply.header("set-cookie", auth.clearCookie());
    return { role: "user", pinSet: auth.pinSet() } satisfies AuthStatus;
  });

  app.post("/api/auth/pin", async (req, reply) => {
    const { pin, currentPin } = SetPinSchema.parse(req.body);
    const result = auth.setPin(pin, currentPin, req.ip);
    if (!result.ok) return sendLoginFailure(reply, result);
    reply.header("set-cookie", auth.sessionCookie(result.token));
    return { role: "admin", pinSet: true } satisfies AuthStatus;
  });
}
