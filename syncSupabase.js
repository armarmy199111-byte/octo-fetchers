// syncSupabase.js
import fs from "node:fs";
import readline from "node:readline";
import { createClient } from "@supabase/supabase-js";

function chunk(arr, size) {
  const out = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

export async function syncSupabase({
  supabaseUrl,
  serviceRoleKey,
  schema = "public",
  tableTicks = "ticks",
  ticksPath = "out/ticks.jsonl",
  batchSize = 1000
}) {
  if (!supabaseUrl || !serviceRoleKey) throw new Error("Missing Supabase credentials");

  if (!fs.existsSync(ticksPath)) throw new Error("ticks.jsonl not found: " + ticksPath);

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false }
  });

  const rows = [];
  const rl = readline.createInterface({
    input: fs.createReadStream(ticksPath, { encoding: "utf8" }),
    crlfDelay: Infinity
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

    rows.push({
      v: obj.v ?? 1,
      type: "tick",
      runId: obj.runId ?? null,
      at: obj.at ?? null,
      centerName: obj.centerName ?? null,
      centerLat: obj.centerLat ?? null,
      centerLng: obj.centerLng ?? null,
      fuelType: obj.fuelType ?? null,
      radiusKm: obj.radiusKm ?? null,
      stationId: obj.stationId ?? null,
      stationName: obj.stationName ?? null,
      distanceKm: obj.distanceKm ?? null,
      price: obj.price ?? null,
      source: obj.source ?? null,
      collector: obj.collector ?? null
    });
  }

  if (!rows.length) {
    console.log("SUPABASE_SYNC: no rows");
    return { ok: true, inserted: 0 };
  }

  let inserted = 0;

  const batches = chunk(rows, batchSize);
  for (const b of batches) {
    const { error } = await supabase.schema(schema).from(tableTicks).insert(b, { returning: "minimal" });
    if (error) throw error;
    inserted += b.length;
  }

  console.log("SUPABASE_SYNC_OK inserted=" + inserted);
  return { ok: true, inserted };
}
