// fetchers/buildBars.js (ESM)
// Build 15-minute bars from out/ticks.jsonl
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import readline from "node:readline";
import { pathToFileURL } from "node:url";

const VERSION = "bars_v2_15min_2025-12-20";

function toNumber(x) {
  const n = Number(x);
  return Number.isFinite(n) ? n : NaN;
}

function floorToBucketMs(dateMs, bucketMs) {
  return Math.floor(dateMs / bucketMs) * bucketMs;
}

function iso(ms) {
  return new Date(ms).toISOString();
}

function keyOf({ stationId, fuelType, bucketStart }) {
  return `${stationId}__${fuelType}__${bucketStart}`;
}

async function ensureDir(dir) {
  await fsp.mkdir(dir, { recursive: true });
}

function parseArgs(argv) {
  const out = {};
  for (const a of argv) {
    if (!a.startsWith("--")) continue;
    const [k, v] = a.slice(2).split("=");
    if (!k) continue;
    out[k] = v === undefined ? "true" : v;
  }
  return out;
}

export async function buildBars({
  input = path.join("out", "ticks.jsonl"),
  output = path.join("out", "bars_15m.jsonl"),
  bucketMinutes = 15,
  minCount = 1,
} = {}) {
  const inPath = path.resolve(process.cwd(), input);
  const outPath = path.resolve(process.cwd(), output);

  if (!fs.existsSync(inPath)) {
    throw new Error(`Input not found: ${inPath}`);
  }

  await ensureDir(path.dirname(outPath));

  const bucketMs = bucketMinutes * 60 * 1000;

  const agg = new Map();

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

    if (obj?.type !== "tick") {
      dropped++;
      continue;
    }

    const price = toNumber(obj.price);
    if (!Number.isFinite(price) || price <= 0 || price < 0.5 || price > 3.5) {
      dropped++;
      continue;
    }

    const stationId = String(obj.stationId || "").trim();
    const fuelType = String(obj.fuelType || "").trim();
    const atMs = Date.parse(obj.at);

    if (!stationId || !fuelType || !Number.isFinite(atMs)) {
      dropped++;
      continue;
    }

    const bucketStartMs = floorToBucketMs(atMs, bucketMs);
    const bucketEndMs = bucketStartMs + bucketMs;

    const k = keyOf({ stationId, fuelType, bucketStart: bucketStartMs });
    const prev = agg.get(k);

    if (!prev) {
      agg.set(k, {
        v: 1,
        type: "bar",
        barVersion: VERSION,
        stationId,
        stationName: obj.stationName || null,
        fuelType,
        bucketMinutes,
        bucketStartMs,
        bucketEndMs,
        bucketStart: iso(bucketStartMs),
        bucketEnd: iso(bucketEndMs),
        count: 1,
        min: price,
        max: price,
        sum: price,
        distanceKm: Number.isFinite(toNumber(obj.distanceKm)) ? toNumber(obj.distanceKm) : null,
        centerName: obj.centerName || null,
        centerLat: Number.isFinite(toNumber(obj.centerLat)) ? toNumber(obj.centerLat) : null,
        centerLng: Number.isFinite(toNumber(obj.centerLng)) ? toNumber(obj.centerLng) : null,
        source: obj.source || null,
        collector: obj.collector || null,
        firstAt: obj.at || null,
        lastAt: obj.at || null,
      });
      kept++;
      continue;
    }

    prev.count += 1;
    prev.sum += price;
    if (price < prev.min) prev.min = price;
    if (price > prev.max) prev.max = price;

    const atIso = obj.at || null;
    if (atIso) {
      if (!prev.firstAt || atIso < prev.firstAt) prev.firstAt = atIso;
      if (!prev.lastAt || atIso > prev.lastAt) prev.lastAt = atIso;
    }

    if (!prev.stationName && obj.stationName) prev.stationName = obj.stationName;
    if (!prev.centerName && obj.centerName) prev.centerName = obj.centerName;
    if (prev.distanceKm == null && Number.isFinite(toNumber(obj.distanceKm))) prev.distanceKm = toNumber(obj.distanceKm);

    kept++;
  }

  const bars = [];
  for (const v of agg.values()) {
    if (v.count < minCount) continue;
    bars.push({
      v: v.v,
      type: v.type,
      barVersion: v.barVersion,
      stationId: v.stationId,
      stationName: v.stationName,
      fuelType: v.fuelType,
      bucketMinutes: v.bucketMinutes,
      bucketStart: v.bucketStart,
      bucketEnd: v.bucketEnd,
      count: v.count,
      min: Number(v.min.toFixed(3)),
      max: Number(v.max.toFixed(3)),
      avg: Number((v.sum / v.count).toFixed(3)),
      distanceKm: v.distanceKm,
      centerName: v.centerName,
      centerLat: v.centerLat,
      centerLng: v.centerLng,
      source: v.source,
      collector: v.collector,
      firstAt: v.firstAt,
      lastAt: v.lastAt,
    });
  }

  bars.sort((a, b) => {
    if (a.bucketStart < b.bucketStart) return -1;
    if (a.bucketStart > b.bucketStart) return 1;
    if (a.fuelType < b.fuelType) return -1;
    if (a.fuelType > b.fuelType) return 1;
    if (a.stationId < b.stationId) return -1;
    if (a.stationId > b.stationId) return 1;
    return 0;
  });

  await fsp.writeFile(outPath, "", "utf8");
  const ws = fs.createWriteStream(outPath, { flags: "a", encoding: "utf8" });

  let written = 0;
  for (const b of bars) {
    ws.write(JSON.stringify(b) + "\n");
    written++;
  }

  await new Promise((resolve, reject) => {
    ws.end(() => resolve());
    ws.on("error", reject);
  });

  return {
    ok: true,
    inPath,
    outPath,
    totalLines: total,
    keptTicks: kept,
    droppedTicks: dropped,
    bars: written,
    bucketMinutes,
    minCount,
    version: VERSION,
  };
}

// CLI runner
async function main() {
  const args = parseArgs(process.argv.slice(2));

  const input = args.input || "out/ticks.jsonl";
  const output = args.output || "out/bars_15m.jsonl";
  const bucketMinutes = args.bucketMinutes ? Number(args.bucketMinutes) : 15;
  const minCount = args.minCount ? Number(args.minCount) : 1;

  const res = await buildBars({ input, output, bucketMinutes, minCount });

  console.log("BUILD_BARS_OK");
  console.log(`input=${res.inPath}`);
  console.log(`output=${res.outPath}`);
  console.log(`ticks_total=${res.totalLines} kept=${res.keptTicks} dropped=${res.droppedTicks}`);
  console.log(`bars=${res.bars} bucketMinutes=${res.bucketMinutes} minCount=${res.minCount}`);
  console.log(`version=${res.version}`);
}

const isDirectRun = import.meta.url === pathToFileURL(process.argv[1]).href;
if (isDirectRun) {
  main().catch((e) => {
    console.error("BUILD_BARS_FAILED");
    console.error(e?.stack || e?.message || e);
    process.exitCode = 1;
  });
}
