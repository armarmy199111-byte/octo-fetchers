const fs = require("fs/promises");
const path = require("path");

async function fetchPricesFromFile(filename = "mock_prices.json") {
  const filePath = path.join(__dirname, "..", filename);
  const raw = await fs.readFile(filePath, "utf8");
  const json = JSON.parse(raw);

  // انتظار داریم json.rows آرایه باشد
  if (!json || !Array.isArray(json.rows)) {
    throw new Error("mock file must contain { rows: [...] }");
  }

  return json.rows;
}

module.exports = { fetchPricesFromFile };
