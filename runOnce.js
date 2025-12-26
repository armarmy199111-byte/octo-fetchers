// runOnce.js
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";

import { loadConfig, assertConfig } from "./config.js";
import { fetchPricesForAll } from "./tankerkoenigFetcher.js";
import { buildBars } from "./buildBars.js";
import { buildFeatures48h } from "./buildFeatures48h.js";
import { syncSupabase } from "./syncSupabase.js";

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
  await fsp.appendFile(filePath, JSON.stringify(obj) + "\n", "utf8");
}

async function resetFile(filePath) {
  await ensureDir(path.dirname(filePath));
  await fsp.writeFile(filePath, "", "utf8");
}

function normalizeFuelType(ft) {
  const x = String(ft || "").toUpperCase();
  if (x === "DIESEL") return "DIESEL";
  if (x === "E5") return "E5";
  if (x === "E10") return "E10";
  return x || "DIESEL";
}

export async function runOnce() {
  const runId = uuid();
  const cfg = loadConfig();
  assertConfig(cfg);

  const outDir = path.resolve(process.cwd(), "out");
  const pricesPath = path.join(outDir, "prices.jsonl");
  const ticksPath = path.join(outDir, "ticks.jsonl");
  const barsPath = path.join(outDir, "bars_15m.jsonl");
  const featuresPath = path.join(outDir, "features_48h.json");

  await ensureDir(outDir);
  await resetFile(pricesPath);
  await resetFile(ticksPath);

  const startedAt = nowIso();

  const prices = await fetchPricesForAll({
    apiKey: cfg.TANKERKOENIG_API_KEY,
    centers: cfg.centers,
    fuelTypes: cfg.fuelTypes,
    radiusKm: cfg.RADIUS_KM
  });

  let ok = 0;
  let fail = 0;

  for (const row of prices) {
    const fuelType = normalizeFuelType(row.fuelType);
    const price = Number(row.price);
    const at = row.at || startedAt;

    const priceRec = {
      v: 1,
      type: "price",
      runId,
      at,
      centerName: row.centerName,
      centerLat: row.centerLat,
      centerLng: row.centerLng,
      fuelType,
      radiusKm: cfg.RADIUS_KM,
      stationId: row.stationId,
      stationName: row.stationName,
      distanceKm: row.distanceKm,
      price
    };

    await appendJsonl(pricesPath, priceRec);

    if (Number.isFinite(price) && price > 0) {
      const tickRec = {
        v: 1,
        type: "tick",
        runId,
        at,
        centerName: row.centerName,
        centerLat: row.centerLat,
        centerLng: row.centerLng,
        fuelType,
        radiusKm: cfg.RADIUS_KM,
        stationId: row.stationId,
        stationName: row.stationName,
        distanceKm: row.distanceKm,
        price,
        source: "tankerkoenig"
      };
      await appendJsonl(ticksPath, tickRec);
      ok++;
    } else {
      fail++;
    }
  }

  await buildBars({
    input: "out/ticks.jsonl",
    output: "out/bars_15m.jsonl",
    bucketMinutes: 15,
    minCount: 1
  });

  await buildFeatures48h({
    input: "out/bars_15m.jsonl",
    output: "out/features_48h.json",
    lookbackHours: 48
  });

  await syncSupabase({
    schema: cfg.SUPABASE_SCHEMA,
    tableTicks: cfg.SUPABASE_TABLE_TICKS,
    supabaseUrl: cfg.SUPABASE_URL,
    serviceRoleKey: cfg.SUPABASE_SERVICE_ROLE_KEY,
    ticksPath: "out/ticks.jsonl"
  });

  return {
    runId,
    ok,
    fail,
    pricesPath,
    ticksPath,
    barsPath,
    featuresPath
  };
}

if (import.meta.url === new URL(process.argv[1], "file:").href) {
  try {
    const r = await runOnce();
    console.log("RUN_ONCE_OK", `runId=${r.runId}`, `ok=${r.ok}`, `fail=${r.fail}`);
    console.log("prices=" + r.pricesPath);
    console.log("ticks=" + r.ticksPath);
    console.log("bars=" + r.barsPath);
    console.log("features=" + r.featuresPath);
  } catch (e) {
    console.error("RUN_ONCE_FAILED");
    console.error(e?.stack || e?.message || String(e));
    process.exit(1);
  }
}
