// Límite de peticiones por clave (IP, correo, usuario) con ventana fija — SOLO servidor.
//
// Con UPSTASH_REDIS_REST_URL y UPSTASH_REDIS_REST_TOKEN la cuenta se lleva en
// Upstash Redis (API REST con fetch, sin dependencias): es compartida entre
// todas las instancias de Vercel. Sin ellas, o si Upstash falla o tarda, la
// cuenta se lleva en memoria de la instancia (frena el abuso desde un mismo
// origen, pero cada instancia cuenta por su lado). Un fallo de Upstash nunca
// tumba la petición.
//
// Las claves se guardan como hash (SHA-256): en Redis no quedan correos ni IPs.
import { createHash } from "node:crypto";

if (typeof window !== "undefined") {
  throw new Error("rate-limit solo puede usarse en el servidor");
}

export interface RateLimitRule {
  /** Máximo de peticiones permitidas dentro de la ventana. */
  limit: number;
  /** Duración de la ventana en segundos. */
  windowSec: number;
}

export interface RateLimitCheck extends RateLimitRule {
  /** Clave legible, p. ej. `contact:ip:1.2.3.4` (se guarda como hash). */
  key: string;
}

export interface RateLimitResult {
  ok: boolean;
  /** Peticiones contadas en la ventana actual (incluida esta). */
  count: number;
  limit: number;
  /** Segundos hasta que se abre la siguiente ventana. */
  retryAfterSec: number;
  store: "redis" | "memory";
}

const UPSTASH_TIMEOUT_MS = 1500;
const MAX_MEMORY_KEYS = 5000;

// ---------------------------------------------------------------------------
// Utilidades

/** IP del cliente. En Vercel `x-forwarded-for` la pone la plataforma (el primer valor es el cliente). */
export function getClientIp(headers: Headers): string {
  const forwarded = headers.get("x-forwarded-for");
  const first = forwarded?.split(",")[0]?.trim();
  if (first) return first;
  return headers.get("x-real-ip")?.trim() || "unknown";
}

/** Cabecera Retry-After para una respuesta 429. */
export function retryAfterHeaders(result: Pick<RateLimitResult, "retryAfterSec">): Record<string, string> {
  return { "Retry-After": String(Math.max(1, result.retryAfterSec)) };
}

function bucket(rule: RateLimitRule, now: number) {
  const windowMs = rule.windowSec * 1000;
  const index = Math.floor(now / windowMs);
  return { index, resetAt: (index + 1) * windowMs };
}

function storageKey(check: RateLimitCheck, index: number): string {
  const digest = createHash("sha256").update(check.key).digest("hex").slice(0, 32);
  return `rl:${check.windowSec}:${digest}:${index}`;
}

// ---------------------------------------------------------------------------
// Memoria (por instancia)

const memory = new Map<string, { count: number; resetAt: number }>();

function memoryHit(key: string, resetAt: number, now: number, increment: boolean): number {
  const entry = memory.get(key);
  const current = entry && entry.resetAt > now ? entry.count : 0;
  const count = increment ? current + 1 : current;
  if (increment) memory.set(key, { count, resetAt });
  if (memory.size > MAX_MEMORY_KEYS) {
    for (const [k, v] of memory) if (v.resetAt <= now) memory.delete(k);
  }
  return count;
}

/** Solo para pruebas: vacía la cuenta en memoria. */
export function __resetMemoryRateLimits() {
  memory.clear();
}

// ---------------------------------------------------------------------------
// Upstash Redis (REST)

function upstashConfig(): { url: string; token: string } | null {
  const url = process.env.UPSTASH_REDIS_REST_URL?.trim();
  const token = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
  if (!url || !token) return null;
  return { url: url.replace(/\/+$/, ""), token };
}

/** Ejecuta comandos en un pipeline; devuelve los resultados o null si falla. */
async function upstashPipeline(commands: (string | number)[][]): Promise<unknown[] | null> {
  const config = upstashConfig();
  if (!config) return null;
  try {
    const res = await fetch(`${config.url}/pipeline`, {
      method: "POST",
      headers: { Authorization: `Bearer ${config.token}`, "Content-Type": "application/json" },
      body: JSON.stringify(commands),
      cache: "no-store",
      signal: AbortSignal.timeout(UPSTASH_TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as Array<{ result?: unknown; error?: string }>;
    if (!Array.isArray(data) || data.length !== commands.length || data.some((d) => d?.error)) {
      throw new Error("respuesta inesperada");
    }
    return data.map((d) => d.result);
  } catch (error) {
    console.warn("[rate-limit] Upstash no respondió; se usa la cuenta en memoria:", error instanceof Error ? error.message : error);
    return null;
  }
}

// ---------------------------------------------------------------------------
// API

/**
 * Cuenta una petición en cada clave (en un solo viaje a Redis) y devuelve el
 * primer límite excedido, o `{ ok: true }` si ninguno lo está.
 */
export async function rateLimit(checks: RateLimitCheck[]): Promise<RateLimitResult> {
  return evaluate(checks, true);
}

/**
 * Consulta sin contar (p. ej. para contar solo los intentos fallidos con
 * `rateLimit` y bloquear antes de comprobar con este).
 */
export async function peekRateLimit(checks: RateLimitCheck[]): Promise<RateLimitResult> {
  return evaluate(checks, false);
}

async function evaluate(checks: RateLimitCheck[], increment: boolean): Promise<RateLimitResult> {
  const now = Date.now();
  const items = checks.map((check) => {
    const { index, resetAt } = bucket(check, now);
    return { check, key: storageKey(check, index), resetAt };
  });
  if (items.length === 0) return { ok: true, count: 0, limit: 0, retryAfterSec: 0, store: "memory" };

  let counts: number[] | null = null;
  let store: RateLimitResult["store"] = "memory";

  if (upstashConfig()) {
    const commands = increment
      ? items.flatMap(({ check, key }) => [
          ["INCR", key],
          // Un poco más que la ventana para tolerar diferencias de reloj
          ["EXPIRE", key, check.windowSec + 5],
        ])
      : items.map(({ key }) => ["GET", key]);
    const results = await upstashPipeline(commands);
    if (results) {
      const raw = increment ? results.filter((_, i) => i % 2 === 0) : results;
      const parsed = raw.map((r) => (r === null || r === undefined ? 0 : Number(r)));
      if (parsed.every((n) => Number.isFinite(n))) {
        counts = parsed;
        store = "redis";
      }
    }
  }

  if (!counts) {
    counts = items.map(({ key, resetAt }) => memoryHit(key, resetAt, now, increment));
  }

  // Al consultar sin contar, «excedido» es haber llegado ya al límite
  for (let i = 0; i < items.length; i++) {
    const { check, resetAt } = items[i];
    const over = increment ? counts[i] > check.limit : counts[i] >= check.limit;
    if (over) {
      return {
        ok: false,
        count: counts[i],
        limit: check.limit,
        retryAfterSec: Math.ceil((resetAt - now) / 1000),
        store,
      };
    }
  }
  const first = items[0];
  return {
    ok: true,
    count: counts[0],
    limit: first.check.limit,
    retryAfterSec: Math.ceil((first.resetAt - now) / 1000),
    store,
  };
}
