// fetchers/tankerkoenigFetcher.js

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Fetch prices for a single stationId from Tankerkoenig (detail endpoint).
 * Returns rows ready for insertFuelPrices().
 *
 * Required env:
 *  - TANKERKOENIG_API_KEY
 *
 * Input:
 *  - stationId (string)
 */
async function fetchPricesFromTankerkoenig(stationId) {
  const apiKey = process.env.TANKERKOENIG_API_KEY;
  if (!apiKey) throw new Error("Missing env TANKERKOENIG_API_KEY");
  if (!stationId) throw new Error("Missing stationId");

  // jitter 10–40s (per their recommendation to avoid peaks)
  const delay = (Math.floor(Math.random() * 31) + 10) * 1000;
  await sleep(delay);

  const url =
    `https://creativecommons.tankerkoenig.de/json/detail.php` +
    `?id=${encodeURIComponent(stationId)}` +
    `&apikey=${encodeURIComponent(apiKey)}`;

  const res = await fetch(url);
  const json = await res.json();

  if (!json.ok) {
    throw new Error(`Tankerkoenig API error: ${JSON.stringify(json)}`);
  }

  const prices = json.station?.prices || {};
  const rows = [];

  if (prices.diesel != null) rows.push({ station_external_id: stationId, fuel_type: "diesel", price: prices.diesel, currency: "EUR" });
  if (prices.e5 != null) rows.push({ station_external_id: stationId, fuel_type: "e5", price: prices.e5, currency: "EUR" });
  if (prices.e10 != null) rows.push({ station_external_id: stationId, fuel_type: "e10", price: prices.e10, currency: "EUR" });

  return rows;
}

module.exports = { fetchPricesFromTankerkoenig };
