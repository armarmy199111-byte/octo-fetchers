// fetchers/buildBars15m.js (ESM)
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import readline from "node:readline";
import { pathToFileURL } from "node:url";

const VERSION = "bars_v1_15m_2025-12-25";

function n(x) {
  const v = Number(x);
  return Number.isFinite(v) ? v : NaN;
}

function floorMs(ms, bucketMs) {
  return Math.floor(ms / bucketMs) * bucketMs;
}

function iso(ms) {
  return new Date(ms).toISOString();
}

async function ensureDir(dir) {
  await fsp.mkdir(dir, { recursive: true });
}

export async function buildBars({
  input = path.join("out", "ticks.jsonl"),
  output = path.join("out", "bars_15m.jsonl"),
  bucketMinutes = 15,
  minCount = 2,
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

    const price = n(obj.price);
    const atMs = Date.parse(obj.at);
    const stationId = String(obj.stationId || "");
    const fuelType = String(obj.fuelType || "");

    if (!Number.isFinite(price) || price <= 0 || price < 0.5 || price > 3.5) {
      dropped++;
      continue;
    }
    if (!Number.isFinite(atMs) || !stationId || !fuelType) {
      dropped++;
      continue;
    }

    const bucketStartMs = floorMs(atMs, bucketMs);
    const bucketEndMs = bucketStartMs + bucketMs;
    const key = `${stationId}|${fuelType}|${bucketStartMs}`;

    const prev = agg.get(key);
    if (!prev) {
      agg.set(key, {
        v: 1,
        type: "bar",
        barVersion: VERSION,
        stationId,
        stationName: obj.stationName || null,
        fuelType,
        bucketMinutes,
        bucketStart: iso(bucketStartMs),
        bucketEnd: iso(bucketEndMs),
        count: 1,
        min: price,
        max: price,
        sum: price,
        avg: price,
        distanceKm: Number.isFinite(n(obj.distanceKm)) ? n(obj.distanceKm) : null,
        centerName: obj.centerName || null,
        centerLat: Number.isFinite(n(obj.centerLat)) ? n(obj.centerLat) : null,
        centerLng: Number.isFinite(n(obj.centerLng)) ? n(obj.centerLng) : null,
      });
      kept++;
    } else {
      prev.count += 1;
      prev.min = Math.min(prev.min, price);
      prev.max = Math.max(prev.max, price);
      prev.sum += price;
      prev.avg = prev.sum / prev.count;
      kept++;
    }
  }

  const ws = fs.createWriteStream(outPath, { encoding: "utf8" });
  let written = 0;

  for (const bar of agg.values()) {
    if (bar.count < minCount) continue;
    ws.write(JSON.stringify(bar) + "\n");
    written++;
  }

  await new Promise((resolve, reject) => {
    ws.end(resolve);
    ws.on("error", reject);
  });

  const meta = {
    ok: true,
    version: VERSION,
    input: path.relative(process.cwd(), inPath),
    output: path.relative(process.cwd(), outPath),
    bucketMinutes,
    minCount,
    total,
    kept,
    dropped,
    bars: written,
    createdAt: new Date().toISOString(),
  };

  await fsp.writeFile(
    path.join(path.dirname(outPath), "bars_15m_meta.json"),
    JSON.stringify(meta, null, 2),
    "utf8"
  );

  console.log("BUILD_BARS_OK", meta);
}

// CLI runner (Windows-safe)
const isDirectRun =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectRun) {
  buildBars().catch((e) => {
    console.error("BUILD_BARS_FAILED", e?.message || e);
    process.exit(1);
  });
}
