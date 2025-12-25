import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";

const mapPath = path.resolve(process.cwd(), "outpaths.json");
const m = JSON.parse(fs.readFileSync(mapPath, "utf8"));

async function copy(src, dst) {
  await fsp.mkdir(path.dirname(dst), { recursive: true });
  await fsp.copyFile(src, dst);
}

await copy(path.resolve("out", "features_48h.json"), m.featuresOut);
if (fs.existsSync(path.resolve("out", "bars_15m.jsonl"))) {
  await copy(path.resolve("out", "bars_15m.jsonl"), m.barsOut);
}

console.log("SYNC_OK");
