// tankerkoenigFetcher.js
import crypto from "node:crypto";

function uuid() {
  try {
    return crypto.randomUUID();
  } catch {
    return "id_" + Math.random().toString(16).slice(2) + "_" + Date.now().toString(16);
  }
}

function nowIso() {
  return new Date().toISOString();
}

function n(x) {
  const v = Number(x);
  return Number.isFinite(v) ? v : null;
}

const DEFAULT_CENTERS = {
  Magdeburg: { lat: 52.1205, lng: 11.6276 }
};

function getCenterLatLng(name) {
  const hit = DEFAULT_CENTERS[name];
  if (hit) return hit;
  return DEFAULT_CENTERS.Magdeburg;
}

async function fetchJson(url, timeoutMs = 15000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { "accept": "application/json" } });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data) throw new Error(`HTTP ${res.status}`);
    return data;
  } finally {
    clearTimeout(t);
  }
}

function tankerType(fuelType) {
  const ft = String(fuelType || "").toLowerCase();
  if (ft === "diesel") return "diesel";
  if (ft === "e5") return "e5";
  if (ft === "e10") return "e10";
  return "diesel";
}

export async function fetchPricesForAll({ apiKey, centers, fuelTypes, radiusKm }) {
  const out = [];
  const at = nowIso();

  for (const c of centers) {
    const centerName = c.name;
    const { lat, lng } = c.lat && c.lng ? { lat: c.lat, lng: c.lng } : getCenterLatLng(centerName);

    for (const ft of fuelTypes) {
      const type = tankerType(ft);
      const u = new URL("https://creativecommons.tankerkoenig.de/json/list.php");
      u.searchParams.set("lat", String(lat));
      u.searchParams.set("lng", String(lng));
      u.searchParams.set("rad", String(radiusKm));
      u.searchParams.set("sort", "dist");
      u.searchParams.set("type", type);
      u.searchParams.set("apikey", apiKey);

      const data = await fetchJson(u.toString(), 20000);

      const stations = Array.isArray(data?.stations) ? data.stations : [];
      for (const s of stations) {
        const price =
          type === "diesel" ? n(s.diesel) :
          type === "e5" ? n(s.e5) :
          type === "e10" ? n(s.e10) : null;

        out.push({
          at,
          centerName,
          centerLat: lat,
          centerLng: lng,
          fuelType: String(ft).toUpperCase(),
          stationId: String(s.id || uuid()),
          stationName: String(s.name || "Station"),
          distanceKm: n(s.dist),
          price
        });
      }
    }
  }

  return out;
}
