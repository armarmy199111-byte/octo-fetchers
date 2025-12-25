import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { createClient } from "@supabase/supabase-js";

function env(name, required = true) {
  const v = process.env[name];
  if (required && (!v || !String(v).trim())) throw new Error(`Missing env: ${name}`);
  return v;
}

function toInt(x, def) {
  const n = Number.parseInt(String(x), 10);
  return Number.isFinite(n) ? n : def;
}

async function fileExists(p) {
  try {
    await fs.promises.access(p, fs.constants.F_OK);
    return true;
  } catch {
    return false;
  }
}

async function readTicksJsonl(ticksPath, limit) {
  const items = [];
  const rl = readline.createInterface({
    input: fs.createReadStream(ticksPath, { encoding: "utf8" }),
    crlfDelay: Infinity,
  });

  for await (const line of rl) {
    const s = line.trim();
    if (!s) continue;
    let obj;
    try {
      obj = JSON.parse(s);
    } catch {
      continue;
    }
    if (obj?.type !== "tick") continue;
    items.push(obj);
    if (items.length >= limit) break;
  }

  return items;
}

function normalizeTick(t) {
  return {
    v: t.v ?? 1,
    type: "tick",
    runId: t.runId ?? null,
    at: t.at ?? null,
    centerName: t.centerName ?? null,
    centerLat: t.centerLat ?? null,
    centerLng: t.centerLng ?? null,
    fuelType: t.fuelType ?? null,
    radiusKm: t.radiusKm ?? null,
    stationId: t.stationId ?? null,
    stationName: t.stationName ?? null,
    distanceKm: t.distanceKm ?? null,
    price: t.price ?? null,
    source: t.source ?? null,
    collector: t.collector ?? null,
  };
}

async function main() {
  const SUPABASE_URL = env("SUPABASE_URL");
  const SUPABASE_SERVICE_ROLE_KEY = env("SUPABASE_SERVICE_ROLE_KEY");
  const SUPABASE_TABLE = env("SUPABASE_TABLE");

  const LIMIT = toInt(process.env.SYNC_LIMIT || "500", 500);

  const ticksPath = path.resolve(process.cwd(), "out", "ticks.jsonl");
  if (!(await fileExists(ticksPath))) {
    throw new Error(`ticks.jsonl not found: ${ticksPath}`);
  }

  const client = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false },
  });

  const raw = await readTicksJsonl(ticksPath, LIMIT);
  if (!raw.length) {
    console.log("SYNC_OK count=0");
    return;
  }

  const rows = raw.map(normalizeTick);

  const { error } = await client.from(SUPABASE_TABLE).insert(rows);
  if (error) throw error;

  console.log(`SYNC_OK inserted=${rows.length} table=${SUPABASE_TABLE}`);
}

main().catch((e) => {
  console.error("SYNC_FAIL", e?.message || e);
  process.exit(1);
});
