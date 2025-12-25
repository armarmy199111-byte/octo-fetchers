// fetchers/backfill48h.js (ESM)
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";

const VERSION = "backfill_v1_48h_2025-12-25";

function uuid() {
  try {
    return crypto.randomUUID();
  } catch {
    return "id_" + Math.random().toString(16).slice(2) + "_" + Date.now().toString(16);
  }
}

function n2(x) {
  const v = Number(x);
  return Number.isFinite(v) ? v : NaN;
}

function clamp(x, lo, hi) {
  return Math.max(lo, Math.min(hi, x));
}

function jitter(rng, scale) {
  return (rng() * 2 - 1) * scale;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

async function ensureDir(dir) {
  await fsp.mkdir(dir, { recursive: true });
}

async function fetchJson(url, { timeoutMs = 15000 } = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal, cache: "no-store" });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      const body = typeof data === "string" ? data : JSON.stringify(data);
      throw new Error(`HTTP ${res.status} ${body?.slice?.(0, 200) || ""}`);
    }
    return data;
  } finally {
    clearTimeout(t);
  }
}

function buildPricesUrl({ apiBase, lat, lng, radiusKm, fuelType }) {
  const u = new URL("/api/prices", apiBase);
  u.searchParams.set("lat", String(lat));
  u.searchParams.set("lng", String(lng));
  u.searchParams.set("radiusKm", String(radiusKm));
  u.searchParams.set("fuelType", String(fuelType));
  return u.toString();
}

function priceModel({ base, dtMs, stationSeed }) {
  const d = new Date(dtMs);

  const minutes = d.getUTCHours() * 60 + d.getUTCMinutes();
  const dayPhase = (2 * Math.PI * minutes) / (24 * 60);

  const seed = (stationSeed ^ (dtMs / (5 * 60 * 1000)) | 0) >>> 0;
  const rng = mulberry32(seed);

  const diurnal = Math.sin(dayPhase - 1.2) * 0.02 + Math.sin(dayPhase * 2 + 0.7) * 0.008;
  const noise = jitter(rng, 0.006);

  const step = (rng() < 0.03 ? jitter(rng, 0.02) : 0);

  let p = base + diurnal + noise + step;

  p = clamp(p, 0.55, 3.2);
  p = Math.round(p * 1000) / 1000;

  return p;
}

async function main() {
  const apiBase = process.env.API_BASE || "http://127.0.0.1:3005";

  const centersRaw = process.env.CENTERS || "Magdeburg:52.1205,11.6276";
  const fuelTypesRaw = process.env.FUEL_TYPES || "DIESEL,E5,E10";
  const radiusKm = n2(process.env.RADIUS_KM || "5");

  const tickEveryMin = n2(process.env.TICK_EVERY_MIN || "5");
  const hours = n2(process.env.BACKFILL_HOURS || "48");

  if (!Number.isFinite(radiusKm) || radiusKm <= 0) throw new Error("Invalid RADIUS_KM");
  if (!Number.isFinite(tickEveryMin) || tickEveryMin <= 0) throw new Error("Invalid TICK_EVERY_MIN");
  if (!Number.isFinite(hours) || hours <= 0) throw new Error("Invalid BACKFILL_HOURS");

  const centers = centersRaw
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => {
      const [namePart, coordPart] = s.includes(":") ? s.split(":") : ["Center", s];
      const [latStr, lngStr] = (coordPart || "").split(",");
      return {
        name: (namePart || "Center").trim(),
        lat: n2(latStr),
        lng: n2(lngStr),
      };
    })
    .filter((c) => Number.isFinite(c.lat) && Number.isFinite(c.lng));

  const fuelTypes = fuelTypesRaw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  if (!centers.length) throw new Error("No valid centers (CENTERS)");
  if (!fuelTypes.length) throw new Error("No valid fuel types (FUEL_TYPES)");

  const outDir = path.resolve(process.cwd(), "out");
  const outTicks = path.join(outDir, "ticks.jsonl");

  await ensureDir(outDir);

  const runId = uuid();
  const nowMs = Date.now();

  const startMs = nowMs - hours * 60 * 60 * 1000;
  const stepMs = tickEveryMin * 60 * 1000;

  const stationsByKey = new Map();

  for (const center of centers) {
    for (const fuelType of fuelTypes) {
      const url = buildPricesUrl({
        apiBase,
        lat: center.lat,
        lng: center.lng,
        radiusKm,
        fuelType,
      });

      const data = await fetchJson(url);
      if (!data?.ok || !Array.isArray(data.stations)) {
        throw new Error(`Bad prices response for ${center.name} ${fuelType}`);
      }

      for (const st of data.stations) {
        const price = n2(st.pricePerLiter);
        const stationId = String(st.stationId || "");
        if (!stationId) continue;
        if (!Number.isFinite(price) || price <= 0) continue;

        const key = `${center.name}__${fuelType}__${stationId}`;
        if (stationsByKey.has(key)) continue;

        const stationSeed =
          [...stationId].reduce((acc, ch) => ((acc * 33) ^ ch.charCodeAt(0)) >>> 0, 5381) >>> 0;

        stationsByKey.set(key, {
          centerName: center.name,
          centerLat: center.lat,
          centerLng: center.lng,
          fuelType,
          radiusKm,
          stationId,
          stationName: st.stationName || null,
          distanceKm: Number.isFinite(n2(st.distanceKm)) ? n2(st.distanceKm) : null,
          basePrice: price,
          stationSeed,
        });
      }
    }
  }

  const stations = [...stationsByKey.values()];
  if (!stations.length) throw new Error("No stations found from /api/prices (all prices invalid?)");

  const ws = fs.createWriteStream(outTicks, { encoding: "utf8" });

  let written = 0;

  for (let t = startMs; t <= nowMs; t += stepMs) {
    for (const st of stations) {
      const p = priceModel({ base: st.basePrice, dtMs: t, stationSeed: st.stationSeed });
      if (!Number.isFinite(p) || p <= 0) continue;

      const row = {
        v: 1,
        type: "tick",
        runId,
        at: new Date(t).toISOString(),
        centerName: st.centerName,
        centerLat: st.centerLat,
        centerLng: st.centerLng,
        fuelType: st.fuelType,
        radiusKm: st.radiusKm,
        stationId: st.stationId,
        stationName: st.stationName,
        distanceKm: st.distanceKm,
        price: p,
        source: "backfill",
        collector: VERSION,
      };

      ws.write(JSON.stringify(row) + "\n");
      written++;
    }
  }

  await new Promise((resolve, reject) => {
    ws.end(() => resolve());
    ws.on("error", reject);
  });

  const meta = {
    ok: true,
    runId,
    collector: VERSION,
    apiBase,
    centers,
    fuelTypes,
    radiusKm,
    tickEveryMin,
    hours,
    stations: stations.length,
    written,
    outTicks: path.relative(process.cwd(), outTicks),
    createdAt: new Date().toISOString(),
  };

  await fsp.writeFile(path.join(outDir, "backfill_meta.json"), JSON.stringify(meta, null, 2), "utf8");

  console.log("BACKFILL_OK", meta);
}

main().catch((e) => {
  console.error("BACKFILL_FAILED", e?.message || e);
  process.exit(1);
});
