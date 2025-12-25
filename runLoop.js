import { CONFIG } from "./config.js";
import { collectPricesOnce } from "./collectPrices.js";

const everyMs = Math.max(1, CONFIG.LOOP_EVERY_MIN) * 60_000;

console.log("RUN_LOOP_START");
console.log(`API_BASE=${CONFIG.API_BASE}`);
console.log(`HEALTH_PATH=${CONFIG.HEALTH_PATH}`);
console.log(`EVERY_MIN=${CONFIG.LOOP_EVERY_MIN}`);
console.log(`CENTERS=${CONFIG.CENTERS.map((c) => c.name).join(", ")}`);
console.log(`FUEL_TYPES=${CONFIG.FUEL_TYPES.join(", ")}`);
console.log("Press CTRL+C to stop.");

let running = false;

async function tick() {
  if (running) return;
  running = true;

  try {
    const out = await collectPricesOnce();
    const okCount = out.results.filter((r) => r.ok).length;
    const failCount = out.results.length - okCount;

    console.log(`[${new Date().toISOString()}] OK runId=${out.runId} ok=${okCount} fail=${failCount} -> ${out.wroteTo}`);
  } catch (e) {
    console.error(`[${new Date().toISOString()}] FAIL ${e?.message || e}`);
  } finally {
    running = false;
  }
}

await tick();
setInterval(tick, everyMs);
