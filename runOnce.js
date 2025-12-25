// fetchers/runOnce.js
import { collectPrices } from "./collectPrices.js";
import { CONFIG } from "./config.js";

function logKV(k, v) {
  process.stdout.write(`${k}=${v}\n`);
}

async function main() {
  try {
    const apiBase = CONFIG.API_BASE || "http://127.0.0.1:3005";
    const healthPath = CONFIG.HEALTH_PATH || "/api/test";

    logKV("RUN_ONCE_START", "");
    logKV("API_BASE", apiBase);
    logKV("HEALTH_PATH", healthPath);

    const result = await collectPrices({
      apiBase,
      healthPath,
      centers: CONFIG.CENTERS,
      fuelTypes: CONFIG.FUEL_TYPES,
      radiusKm: CONFIG.RADIUS_KM ?? 5,
      timeoutMs: CONFIG.TIMEOUT_MS ?? 15000,
      outDir: CONFIG.OUT_DIR,
    });

    process.stdout.write(
      `RUN_ONCE_OK runId=${result.runId} ok=${result.ok} fail=${result.fail}\n` +
      `prices=${result.pricesPath}\n` +
      `ticks=${result.ticksPath}\n`
    );
  } catch (e) {
    process.stdout.write("RUN_ONCE_FAILED\n");
    process.stderr.write(" " + (e?.message || String(e)) + "\n");
    process.exitCode = 1;
  }
}

main();
