import "dotenv/config";

export const CONFIG = {
  API_BASE: process.env.API_BASE || "http://127.0.0.1:3005",
  HEALTH_PATH: process.env.HEALTH_PATH || "/api/prices?lat=52.1205&lng=11.6276&radiusKm=1&fuelType=DIESEL",


  // how often to run in loop mode (minutes)
  LOOP_EVERY_MIN: Number(process.env.LOOP_EVERY_MIN || "5"),

  // query defaults
  RADIUS_KM: Number(process.env.RADIUS_KM || "5"),
  FUEL_TYPES: (process.env.FUEL_TYPES || "DIESEL,E5,E10")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),

  // Where to fetch around (default: Magdeburg center-ish)
  CENTERS: parseCenters(process.env.CENTERS) || [
    { name: "Magdeburg", lat: 52.1205, lng: 11.6276 }
  ],

  // output
  OUT_DIR: process.env.OUT_DIR || "./out",
  OUT_FILE: process.env.OUT_FILE || "prices.jsonl",

  // timeouts
  FETCH_TIMEOUT_MS: Number(process.env.FETCH_TIMEOUT_MS || "12000")
};

function parseCenters(v) {
  if (!v) return null;
  // format:
  // CENTERS=Magdeburg:52.1205:11.6276|Berlin:52.52:13.405
  const parts = v.split("|").map((x) => x.trim()).filter(Boolean);
  if (!parts.length) return null;

  const centers = [];
  for (const p of parts) {
    const [name, latS, lngS] = p.split(":");
    const lat = Number(latS);
    const lng = Number(lngS);
    if (!name || !Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    centers.push({ name, lat, lng });
  }
  return centers.length ? centers : null;
}
