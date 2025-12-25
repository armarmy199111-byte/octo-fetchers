import "dotenv/config";
import fs from "fs";
import path from "path";
import { createClient } from "@supabase/supabase-js";

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env");
  process.exit(1);
}

const sb = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});

const BACKUP_DIR = process.env.BACKUP_DIR || "./backups";
const PAGE_SIZE = 1000;

function ensureDir(p) {
  fs.mkdirSync(p, { recursive: true });
}

function nowStamp() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

async function fetchAllOrders() {
  let all = [];
  let from = 0;

  while (true) {
    const to = from + PAGE_SIZE - 1;
    const { data, error } = await sb
      .from("orders")
      .select("*")
      .order("created_at", { ascending: true })
      .range(from, to);

    if (error) throw error;
    if (!data || data.length === 0) break;

    all.push(...data);
    if (data.length < PAGE_SIZE) break;
    from += PAGE_SIZE;
  }

  return all;
}

async function main() {
  const outDir = path.join(BACKUP_DIR, "orders");
  ensureDir(outDir);

  console.log("Fetching orders...");
  const orders = await fetchAllOrders();

  const file = path.join(outDir, `orders_${nowStamp()}.json`);
  fs.writeFileSync(file, JSON.stringify({ exportedAt: new Date().toISOString(), count: orders.length, orders }, null, 2), "utf8");

  console.log(`OK: wrote ${orders.length} orders -> ${file}`);
}

main().catch((e) => {
  console.error("Backup failed:", e?.message || e);
  process.exit(1);
});
