// fetchers/buildFeatures48h.js (ESM)
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import readline from "node:readline";
import { pathToFileURL } from "node:url";

const VERSION = "features_48h_v1_2025-12-25";

function n(x) {
  const v = Number(x);
  return Number.isFinite(v) ? v : NaN;
}

function clamp(x, a, b) {
  return Math.max(a, Math.min(b, x));
}

async function ensureDir(dir) {
  await fsp.mkdir(dir, { recursive: true });
}

function keyStationFuel(stationId, fuelType) {
  return `${stationId}|${fuelType}`;
}

export async function buildFeatures48h({
  input = path.join("out", "bars_15m.jsonl"),
  output = path.join("out", "features_48h.json"),
  hours = 48,
} = {}) {
  const inPath = path.resolve(process.cwd(), input);
  const outPath = path.resolve(process.cwd(), output);

  if (!fs.existsSync(inPath)) {
    throw new Error(`Input not found: ${inPath}`);
  }

  await ensureDir(path.dirname(outPath));

  const nowMs = Date.now();
  const windowMs = hours * 60 * 60 * 1000;
  const fromMs = nowMs - windowMs;

  // per station+fuel we keep time-sorted bars (within window)
  const series = new Map();

  const rl = readline.createInterface({
    input: fs.createReadStream(inPath, { encoding: "utf8" }),
    crlfDelay: Infinity,
  });

  let total = 0;
  let kept = 0;
  let dropped = 0;

  for await (const line of rl) {
    const s = line.trim();
    if (!s) continue;
    total++;

    let obj;
    try {
      obj = JSON.parse(s);
    } catch {
      dropped++;
      continue;
    }

    if (obj?.type !== "bar") {
      dropped++;
      continue;
    }

    const stationId = String(obj.stationId || "");
    const fuelType = String(obj.fuelType || "");
    const bucketStartMs = Date.parse(obj.bucketStart);
    const avg = n(obj.avg);

    if (!stationId || !fuelType || !Number.isFinite(bucketStartMs) || !Number.isFinite(avg)) {
      dropped++;
      continue;
    }

    if (bucketStartMs < fromMs || bucketStartMs > nowMs) {
      dropped++;
      continue;
    }

    if (avg <= 0 || avg < 0.5 || avg > 3.5) {
      dropped++;
      continue;
    }

    const k = keyStationFuel(stationId, fuelType);
    const arr = series.get(k) || [];
    arr.push({
      t: bucketStartMs,
      avg,
      min: n(obj.min),
      max: n(obj.max),
      count: n(obj.count),
      stationName: obj.stationName || null,
      distanceKm: Number.isFinite(n(obj.distanceKm)) ? n(obj.distanceKm) : null,
    });
    series.set(k, arr);
    kept++;
  }

  // Build feature summary per station+fuel
  const items = [];
  let withEnough = 0;

  for (const [k, arr] of series.entries()) {
    arr.sort((a, b) => a.t - b.t);

    // basic guards: need at least 12 bars (~3 hours) to be meaningful
    if (arr.length < 12) continue;
    withEnough++;

    const stationId = k.split("|")[0];
    const fuelType = k.split("|")[1];

    let minP = Infinity;
    let maxP = -Infinity;
    let sum = 0;

    for (const p of arr) {
      minP = Math.min(minP, p.avg);
      maxP = Math.max(maxP, p.avg);
      sum += p.avg;
    }

    const first = arr[0].avg;
    const last = arr[arr.length - 1].avg;
    const mean = sum / arr.length;

    // volatility proxy: normalized range
    const range = maxP - minP;
    const rangePct = mean > 0 ? range / mean : 0;

    // simple slope: (last-first)/hoursObserved
    const hoursObserved = (arr[arr.length - 1].t - arr[0].t) / (60 * 60 * 1000);
    const slopePerHour = hoursObserved > 0 ? (last - first) / hoursObserved : 0;

    // quick “confidence” heuristic
    const coverage = clamp(arr.length / (hours * 4), 0, 1); // 15m bars => 4 per hour
    const confidence = clamp(0.25 + 0.75 * coverage, 0, 1);

    items.push({
      stationId,
      stationName: arr[arr.length - 1].stationName,
      fuelType,
      distanceKm: arr[arr.length - 1].distanceKm,
      bars: arr.length,
      windowHours: hours,
      min: Number(minP.toFixed(3)),
      max: Number(maxP.toFixed(3)),
      mean: Number(mean.toFixed(3)),
      last: Number(last.toFixed(3)),
      range: Number(range.toFixed(3)),
      rangePct: Number(rangePct.toFixed(4)),
      slopePerHour: Number(slopePerHour.toFixed(6)),
      confidence: Number(confidence.toFixed(3)),
      from: new Date(fromMs).toISOString(),
      to: new Date(nowMs).toISOString(),
    });
  }

  // Sort by “best current buy”: low last price + decent confidence
  items.sort((a, b) => {
    const sa = a.last + (1 - a.confidence) * 0.05;
    const sb = b.last + (1 - b.confidence) * 0.05;
    return sa - sb;
  });

  const out = {
    ok: true,
    version: VERSION,
    createdAt: new Date().toISOString(),
    input: path.relative(process.cwd(), inPath),
    output: path.relative(process.cwd(), outPath),
    hours,
    totalBarsLines: total,
    keptBarsInWindow: kept,
    dropped: dropped,
    stationFuelSeries: series.size,
    stationFuelWithEnoughBars: withEnough,
    top: items.slice(0, 15),
    items,
  };

  await fsp.writeFile(outPath, JSON.stringify(out, null, 2), "utf8");
  console.log("BUILD_FEATURES_48H_OK", {
    hours,
    items: items.length,
    top: out.top.length,
    output: out.output,
  });
}

// CLI runner (Windows-safe)
const isDirectRun =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectRun) {
  buildFeatures48h().catch((e) => {
    console.error("BUILD_FEATURES_48H_FAILED", e?.message || e);
    process.exit(1);
  });
}
