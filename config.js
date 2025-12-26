// config.js
import fs from "node:fs";

function env(name, fallback = "") {
  const v = process.env[name];
  return (v ?? fallback).toString().trim();
}

function envNum(name, fallback) {
  const v = Number(env(name, ""));
  return Number.isFinite(v) ? v : fallback;
}

export function loadConfig() {
  const CENTERS = env("CENTERS", "Magdeburg");
  const FUEL_TYPES = env("FUEL_TYPES", "DIESEL,E5,E10");
  const RADIUS_KM = envNum("RADIUS_KM", 5);
  const EVERY_MIN = envNum("EVERY_MIN", 5);

  const TANKERKOENIG_API_KEY = env("TANKERKOENIG_API_KEY", "");
  const SUPABASE_URL = env("SUPABASE_URL", "");
  const SUPABASE_SERVICE_ROLE_KEY = env("SUPABASE_SERVICE_ROLE_KEY", "");
  const SUPABASE_SCHEMA = env("SUPABASE_SCHEMA", "public");
  const SUPABASE_TABLE_TICKS = env("SUPABASE_TABLE_TICKS", "ticks");

  const centers = CENTERS.split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((name) => ({ name }));

  const fuelTypes = FUEL_TYPES.split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  return {
    EVERY_MIN,
    RADIUS_KM,
    centers,
    fuelTypes,
    TANKERKOENIG_API_KEY,
    SUPABASE_URL,
    SUPABASE_SERVICE_ROLE_KEY,
    SUPABASE_SCHEMA,
    SUPABASE_TABLE_TICKS
  };
}

export function assertConfig(cfg) {
  const missing = [];
  if (!cfg.TANKERKOENIG_API_KEY) missing.push("TANKERKOENIG_API_KEY");
  if (!cfg.SUPABASE_URL) missing.push("SUPABASE_URL");
  if (!cfg.SUPABASE_SERVICE_ROLE_KEY) missing.push("SUPABASE_SERVICE_ROLE_KEY");
  if (!cfg.SUPABASE_SCHEMA) missing.push("SUPABASE_SCHEMA");
  if (!cfg.SUPABASE_TABLE_TICKS) missing.push("SUPABASE_TABLE_TICKS");

  if (!cfg.centers?.length) missing.push("CENTERS");
  if (!cfg.fuelTypes?.length) missing.push("FUEL_TYPES");
  if (!Number.isFinite(cfg.RADIUS_KM) || cfg.RADIUS_KM <= 0) missing.push("RADIUS_KM");

  if (missing.length) {
    throw new Error("Missing/invalid env: " + missing.join(", "));
  }
}

export function loadCentersLatLng() {
  const mapPath = new URL("./outpaths.json", import.meta.url);
  if (!fs.existsSync(mapPath)) return {};

  try {
    const j = JSON.parse(fs.readFileSync(mapPath, "utf8"));
    return j?.centersLatLng || {};
  } catch {
    return {};
  }
}
