import { randomBytes, createHash, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import pg from "pg";
import bcrypt from "bcryptjs";
import { attachDatabasePool, metric } from "@vercel/functions";

const { Pool } = pg;
const scryptAsync = promisify(scrypt);
const SESSION_COOKIE = "lockin_session";
const SESSION_DAYS = 30;
const RATE_WINDOW = "15 minutes";
let pool;

export function getPool() {
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL is not configured for the Vercel Functions.");
  }
  if (!pool) {
    pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      max: 5,
      idleTimeoutMillis: 10000,
      connectionTimeoutMillis: 5000,
    });
    attachDatabasePool(pool);
  }
  return pool;
}

export function json(res, status, value) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(value));
}

export function withMetrics(name, handler) {
  return async function measuredHandler(req, res) {
    const started = performance.now();
    let outcome = "error";
    try {
      await handler(req, res);
      outcome = res.statusCode >= 200 && res.statusCode < 400 ? "success" : "error";
    } catch (error) {
      console.error("API request failed.", {
        route: name,
        code: error && error.code,
        message: error && error.message,
      });
      json(res, 500, { error: "The request could not be completed. Try again shortly." });
    } finally {
      metric(name + ".requests", 1, { outcome });
      metric(name + ".duration_ms", performance.now() - started, { outcome });
    }
  };
}

export function methodNotAllowed(res, method) {
  res.setHeader("Allow", method);
  return json(res, 405, { error: "Method not allowed." });
}

export function sameOrigin(req, res) {
  const origin = req.headers.origin;
  const host = req.headers["x-forwarded-host"] || req.headers.host;
  if (typeof origin !== "string" || typeof host !== "string") {
    json(res, 403, { error: "Request origin could not be verified." });
    return false;
  }
  try {
    if (new URL(origin).host.toLowerCase() !== host.split(",")[0].trim().toLowerCase()) {
      json(res, 403, { error: "Request origin could not be verified." });
      return false;
    }
  } catch {
    json(res, 403, { error: "Request origin could not be verified." });
    return false;
  }
  return true;
}

export function readBody(req) {
  if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) {
    return {};
  }
  return req.body;
}

function cookieValue(req, name) {
  const cookies = String(req.headers.cookie || "").split(";");
  const prefix = name + "=";
  const entry = cookies.find((part) => part.trim().startsWith(prefix));
  return entry ? entry.trim().slice(prefix.length) : "";
}

function tokenHash(token) {
  return createHash("sha256").update(token).digest("hex");
}

function cookieOptions(maxAge) {
  const secure = process.env.VERCEL ? "; Secure" : "";
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

export async function createSession(res, user) {
  const token = randomBytes(32).toString("base64url");
  await getPool().query("DELETE FROM public.app_sessions WHERE expires_at <= now()");
  await getPool().query(
    `INSERT INTO public.app_sessions (user_id, token_hash, expires_at)
     VALUES ($1, $2, now() + ($3 * interval '1 day'))`,
    [user.id, tokenHash(token), SESSION_DAYS],
  );
  const secure = process.env.VERCEL ? "; Secure" : "";
  res.setHeader(
    "Set-Cookie",
    `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}${secure}`,
  );
}

export async function clearSession(req, res) {
  const token = cookieValue(req, SESSION_COOKIE);
  if (token) {
    await getPool().query("DELETE FROM public.app_sessions WHERE token_hash = $1", [tokenHash(token)]);
  }
  res.setHeader("Set-Cookie", cookieOptions(0));
}

export async function currentUser(req) {
  const token = cookieValue(req, SESSION_COOKIE);
  if (!token) return null;
  const { rows } = await getPool().query(
    `SELECT u.id, u.username
     FROM public.app_sessions s
     JOIN public.app_users u ON u.id = s.user_id
     WHERE s.token_hash = $1 AND s.expires_at > now()`,
    [tokenHash(token)],
  );
  return rows[0] || null;
}

export function requireUser(req, res) {
  return currentUser(req).then((user) => {
    if (!user) json(res, 401, { error: "Sign in to continue." });
    return user;
  });
}

function rateBucket(kind, value) {
  return createHash("sha256").update(kind + ":" + value).digest("hex");
}

export async function checkRateLimit(ip, username) {
  const db = getPool();
  await db.query(
    "DELETE FROM public.auth_rate_limits WHERE window_started_at < now() - interval '1 day'",
  );
  const limits = [
    { bucket: rateBucket("ip", ip), limit: 30 },
    { bucket: rateBucket("ip_username", ip + ":" + username), limit: 10 },
  ];
  for (const { bucket, limit } of limits) {
    const { rows } = await db.query(
      `INSERT INTO public.auth_rate_limits (bucket, window_started_at, attempts)
       VALUES ($1, now(), 1)
       ON CONFLICT (bucket) DO UPDATE SET
         attempts = CASE
           WHEN auth_rate_limits.window_started_at < now() - interval '${RATE_WINDOW}' THEN 1
           ELSE auth_rate_limits.attempts + 1
         END,
         window_started_at = CASE
           WHEN auth_rate_limits.window_started_at < now() - interval '${RATE_WINDOW}' THEN now()
           ELSE auth_rate_limits.window_started_at
         END
       RETURNING attempts`,
      [bucket],
    );
    if (rows[0].attempts > limit) return false;
  }
  return true;
}

export async function clearRateLimit(ip, username) {
  const db = getPool();
  await db.query(
    "DELETE FROM public.auth_rate_limits WHERE bucket = ANY($1::text[])",
    [[rateBucket("ip", ip), rateBucket("ip_username", ip + ":" + username)]],
  );
}

export function clientIp(req) {
  const forwarded = req.headers["x-forwarded-for"];
  if (typeof forwarded === "string" && forwarded.length) return forwarded.split(",")[0].trim();
  return String(req.headers["x-real-ip"] || "unknown");
}

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = await scryptAsync(password, salt, 64, {
    N: 32768,
    r: 8,
    p: 1,
    maxmem: 128 * 1024 * 1024,
  });
  return { salt: salt.toString("hex"), hash: Buffer.from(hash).toString("hex") };
}

export async function verifyPassword(password, user) {
  if (!user.password_hash || !user.password_scheme) return false;
  if (user.password_scheme === "bcrypt") {
    if (Buffer.byteLength(password, "utf8") > 72) return false;
    const normalized = user.password_hash.replace(/^\$2y\$/, "$2b$");
    try {
      return await bcrypt.compare(password, normalized);
    } catch {
      return false;
    }
  }
  if (user.password_scheme !== "scrypt" || !user.password_salt) return false;
  try {
    const expected = Buffer.from(user.password_hash, "hex");
    const actual = Buffer.from(
      await scryptAsync(password, Buffer.from(user.password_salt, "hex"), expected.length, {
        N: 32768,
        r: 8,
        p: 1,
        maxmem: 128 * 1024 * 1024,
      }),
    );
    return expected.length === actual.length && timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}

export function validPassword(password) {
  return typeof password === "string" && password.length >= 8 && Buffer.byteLength(password, "utf8") <= 1024;
}

export function validUsername(username) {
  return typeof username === "string" && /^[a-z0-9_]{3,20}$/.test(username);
}

export function safeStats(stats) {
  if (!stats || typeof stats !== "object" || Array.isArray(stats)) return null;
  const { date, today, week, onPlan, days } = stats;
  if (
    typeof date !== "string" ||
    !/^\d{4}-\d{1,2}-\d{1,2}$/.test(date) ||
    typeof today !== "string" ||
    today.length > 32 ||
    !Array.isArray(week) ||
    week.length !== 7 ||
    week.some((value) => value !== null && (!Number.isInteger(value) || value < 0 || value > 100)) ||
    !Number.isInteger(onPlan) ||
    onPlan < 0 ||
    !Number.isInteger(days) ||
    days < 0
  ) return null;
  return { date, today, week, onPlan, days };
}

export function validState(data) {
  return data && typeof data === "object" && !Array.isArray(data) &&
    Buffer.byteLength(JSON.stringify(data), "utf8") <= 250000;
}

export function safeSharedItems(items) {
  if (!Array.isArray(items) || items.length > 200) return null;
  const allowedGroups = new Set(["Morning", "Night", "Body", "Care", "Mine"]);
  const allowedTypes = new Set(["yn", "rate", "text", "pick"]);
  const unsafe = (item) => /smash|starv/i.test(
    String(item.n || "") + " " + String(item.note || "") + " " + (Array.isArray(item.o) ? item.o.join(" ") : ""),
  );
  const clean = [];
  for (const item of items) {
    if (!item || typeof item !== "object" || Array.isArray(item) ||
        typeof item.n !== "string" || !allowedGroups.has(item.g) ||
        !allowedTypes.has(item.t) || unsafe(item)) continue;
    clean.push({
      g: item.g,
      n: item.n.slice(0, 60),
      note: typeof item.note === "string" ? item.note.slice(0, 300) : "",
      t: item.t,
      o: Array.isArray(item.o) ? item.o.filter((option) => typeof option === "string").slice(0, 20).map((option) => option.slice(0, 80)) : [],
      days: Array.isArray(item.days) ? item.days.filter((day) => Number.isInteger(day) && day >= 0 && day <= 6) : null,
      date: typeof item.date === "string" ? item.date.slice(0, 10) : null,
      done: item.t === "yn" && (item.done === "yes" || item.done === "no") ? item.done : undefined,
    });
  }
  return clean;
}

export function checkMethod(req, res, allowed) {
  if (!allowed.includes(req.method)) {
    methodNotAllowed(res, allowed.join(", "));
    return false;
  }
  return true;
}
