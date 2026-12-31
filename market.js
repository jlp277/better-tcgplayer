// TCGplayer's market price for each version of a card (condition, printing and language).
const Market = (() => {
  const API = "https://mpgateway.tcgplayer.com/v1/pricepoints/marketprice/skus/search";
  const TTL_MS = 30 * 60 * 1000;
  const RETRY_AFTER_MS = 30 * 1000;

  const prices = new Map(); // sku -> { price: number | null, expires }
  let wanted = new Set();
  let onChange = () => {};

  // The market price, or null if it is unknown or still loading.
  function get(sku) {
    const known = prices.get(sku);
    if (!known || Date.now() > known.expires) {
      if (!wanted.size) setTimeout(loadWanted); // one request for everything asked for together
      wanted.add(sku);
      prices.set(sku, { price: known?.price ?? null, expires: Infinity });
    }
    return prices.get(sku).price;
  }

  async function loadWanted() {
    const skus = [...wanted];
    wanted = new Set();
    try {
      const entries = await fetchJson(API, { skuIds: skus });
      const found = new Map(entries.map((entry) => [entry.skuId, entry.marketPrice]));
      for (const sku of skus) {
        prices.set(sku, { price: found.get(sku) || null, expires: Date.now() + TTL_MS });
      }
    } catch (err) {
      console.warn("[Better TCGPlayer]", err);
      for (const sku of skus) prices.set(sku, { price: null, expires: Date.now() + RETRY_AFTER_MS });
      setTimeout(() => onChange(), RETRY_AFTER_MS + 100);
    }
    onChange();
  }

  return { get, onChange: (fn) => (onChange = fn) };
})();
