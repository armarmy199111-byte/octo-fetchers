export const CONFIG = {
  // octo-app base url
  API_BASE: process.env.OCTO_API_BASE || "http://127.0.0.1:3005",

  // default query (Magdeburg center-ish)
  DEFAULT_LAT: Number(process.env.LAT || "52.1205"),
  DEFAULT_LNG: Number(process.env.LNG || "11.6276"),
  DEFAULT_RADIUS_KM: Number(process.env.RADIUS_KM || "5"),
  DEFAULT_FUEL: process.env.FUEL || "DIESEL",

  // timeouts
  TIMEOUT_MS: Number(process.env.TIMEOUT_MS || "10000"),

  // output
  DATA_DIR: process.env.DATA_DIR || "./data",
  JSONL_FILE: process.env.JSONL_FILE || "./data/prices.jsonl",
  SNAPSHOT_DIR: process.env.SNAPSHOT_DIR || "./data/snapshots",
};
