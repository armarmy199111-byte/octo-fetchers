// fetchers/collectPrices.js
import fsp from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";

const COLLECTOR_VERSION = "collectPrices_v3_ticks_enabled_2025-12-20";

function nowIso() {
  return new Date().toISOString();
}

function uuid() {
  try {
    return crypto.randomUUID();
  } catch {
    return "id_" + Math.random().toString(16).slice(2) + "_" + Date.now().toString(16);
  }
}

async function ensureDir(dir) {
  await fsp.mkdir(dir, { recursive: true });
}

async function appendJsonl(filePath, obj) {
  const line = JSON.stringify(obj) + "\n";
  await fsp.appendFile(filePath, line, "utf8");
}

async function fetchWithTimeout(url, { timeoutMs = 15000 } = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { "accept": "application/json" } });
    const text = await res.text();
    return { res, text };
  } finally {
    clearTimeout(t);
  }
}

function sanitizeStation(st) {
  const stationId = String(st?.stationId || "");
  const stationName = String(st?.stationName || "");
  const fuelType = String(st?.fuelType || "");
  const pricePerLiter = Number(st?.pricePerLiter);
  const distanceKm = Number(st?.distanceKm);

  return {
    stationId,
    stationName,
    fuelType,
    pricePerLiter: Number.isFinite(pricePerLiter) ? pricePerLiter : null,
    distanceKm: Number.isFinite(distanceKm) ? distanceKm : null,
  };
}

function makeTicks({ runId, at, center, fuelType, radiusKm, stations }) {
  // Tick = یک رکورد نرمال‌شده برای هر station در هر run
  // مهم: price=0 یا null را حذف می‌کنیم تا دیتای کثیف وارد مدل نشود.
  const ticks = [];
  for (const st of stations || []) {
    const price = Number(st?.pricePerLiter);
    if (!Number.isFinite(price) || price <= 0) continue;

    ticks.push({
      v: 1,
      type: "tick",
      runId,
      at,
      centerName: center?.name || "unknown",
      centerLat: center?.lat ?? null,
      centerLng: center?.lng ?? null,
      fuelType,
      radiusKm,
      stationId: st.stationId || "",
      stationName: st.stationName || "",
      distanceKm: Number.isFinite(Number(st?.distanceKm)) ? Number(st.distanceKm) : null,
      price, // pricePerLiter
      source: "octo-app-api",
      collector: COLLECTOR_VERSION,
    });
  }
  return ticks;
}

async function healthCheck({ apiBase, healthPath, timeoutMs }) {
  const url = `${apiBase}${healthPath}`;
  const { res, text } = await fetchWithTimeout(url, { timeoutMs });
  if (!res.ok) {
    throw new Error(`Health check failed: HTTP ${res.status} body=${text.slice(0, 220)}`);
  }
  return true;
}

async function fetchPricesOnce({ apiBase, center, fuelType, radiusKm, timeoutMs }) {
  const q = new URLSearchParams({
    lat: String(center.lat),
    lng: String(center.lng),
    radiusKm: String(radiusKm),
    fuelType: String(fuelType),
  });

  const url = `${apiBase}/api/prices?${q.toString()}`;
  const { res, text } = await fetchWithTimeout(url, { timeoutMs });

  if (!res.ok) {
    throw new Error(`GET /api/prices failed: HTTP ${res.status} body=${text.slice(0, 220)}`);
  }

  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(`Invalid JSON from /api/prices. body=${text.slice(0, 220)}`);
  }

  const stations = Array.isArray(data?.stations) ? data.stations.map(sanitizeStation) : [];
  return {
    ok: true,
    mode: data?.mode || "unknown",
    stations,
    meta: { count: stations.length },
  };
}

/**
 * collectPrices
 * - writes: out/prices.jsonl (raw response per center+fuel)
 * - writes: out/ticks.jsonl  (one row per station with price>0)
 */
export async function collectPrices({
  apiBase = "http://127.0.0.1:3005",
  healthPath = "/api/test",
  centers = [{ name: "Magdeburg", lat: 52.1205, lng: 11.6276 }],
  fuelTypes = ["DIESEL", "E5", "E10"],
  radiusKm = 5,
  timeoutMs = 15000,
  outDir = path.join(process.cwd(), "out"),
} = {}) {
  const runId = uuid();
  const at = nowIso();

  await ensureDir(outDir);

  const pricesPath = path.join(outDir, "prices.jsonl");
  const ticksPath = path.join(outDir, "ticks.jsonl");

  // 1) health check (must be 200)
  await healthCheck({ apiBase, healthPath, timeoutMs });

  let ok = 0;
  let fail = 0;

  for (const center of centers) {
    for (const fuelType of fuelTypes) {
      try {
        const result = await fetchPricesOnce({ apiBase, center, fuelType, radiusKm, timeoutMs });

        // RAW line (prices.jsonl)
        await appendJsonl(pricesPath, {
          ok: true,
          type: "prices",
          runId,
          at,
          center,
          fuelType,
          radiusKm,
          mode: result.mode,
          stations: result.stations,
          meta: result.meta,
          collector: COLLECTOR_VERSION,
        });

        // TICKS lines (ticks.jsonl)
        const ticks = makeTicks({
          runId,
          at,
          center,
          fuelType,
          radiusKm,
          stations: result.stations,
        });

        for (const t of ticks) {
          await appendJsonl(ticksPath, t);
        }

        ok += 1;
      } catch (e) {
        fail += 1;
        await appendJsonl(pricesPath, {
          ok: false,
          type: "prices",
          runId,
          at,
          center,
          fuelType,
          radiusKm,
          error: e?.message || String(e),
          collector: COLLECTOR_VERSION,
        });
      }
    }
  }

  return { runId, ok, fail, pricesPath, ticksPath };
}
