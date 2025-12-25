import fs from "node:fs";
import path from "node:path";

export function ensureDir(dirPath) {
  fs.mkdirSync(dirPath, { recursive: true });
}

export function appendJsonl(filePath, obj) {
  const line = JSON.stringify(obj) + "\n";
  fs.appendFileSync(filePath, line, "utf8");
}

export function resolveOutPath(outDir, outFile) {
  return path.resolve(outDir, outFile);
}
