// Seller name, location and join date. Kept for good, but the name and location are loaded again after a month.
const Sellers = (() => {
  const API = "https://infinite-api.tcgplayer.com/sm/seller/";
  const CACHE_PREFIX = "seller:";
  const CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
  const RETRY_AFTER_MS = 30 * 1000;
  const MAX_CONCURRENT = 2; // leaves room for other requests, see fetch.js
  const YEAR_MS = 365.25 * 24 * 60 * 60 * 1000;

  const sellers = new Map(); // key -> { status: "loading" | "ready" | "error", info?, promise }
  const isFresh = (info) => Date.now() - info.fetchedAt < CACHE_TTL_MS;

  // What was saved about a seller, however old. Undefined if there is nothing.
  async function readCache(key) {
    const name = CACHE_PREFIX + key;
    const info = (await chrome.storage.local.get(name))[name];
    return info && "name" in info ? info : undefined;
  }

  const queue = []; // callbacks of requests that wait for their turn
  let active = 0;
  let onChange = () => {};

  // Resolves to the seller's info, or null if it could not be loaded.
  function load(key) {
    if (!sellers.has(key)) {
      const seller = { status: "loading" };
      sellers.set(key, seller);
      seller.promise = loadInfo(key, seller);
    }
    return sellers.get(key).promise;
  }

  // The seller's current state. Starts loading it if needed.
  function get(key) {
    load(key);
    return sellers.get(key);
  }

  // Only sellers that are not in the cache wait for their turn.
  async function loadInfo(key, seller) {
    try {
      const saved = await readCache(key);
      const orSaved = (err) => {
        if (saved) return saved; // old, but better than nothing
        throw err;
      };
      seller.info = saved && isFresh(saved) ? saved : await inTurn(() => fetchInfo(key)).catch(orSaved);
      seller.status = "ready";
    } catch (err) {
      console.warn("[Better TCGPlayer]", key, err);
      seller.status = "error";
      setTimeout(() => {
        sellers.delete(key);
        onChange();
      }, RETRY_AFTER_MS);
    }
    onChange();
    return seller.info ?? null;
  }

  async function inTurn(run) {
    if (active < MAX_CONCURRENT) active++;
    else await new Promise((resolve) => queue.push(resolve)); // takes over a finished request's place
    try {
      return await run();
    } finally {
      const next = queue.shift();
      if (next) next();
      else active--;
    }
  }

  async function fetchInfo(key) {
    const data = await fetchJson(API + encodeURIComponent(key));
    const createdAt = Date.parse(data.createdDate);
    const info = {
      name: data.storeName || "",
      location: formatLocation(data),
      createdAt: Number.isNaN(createdAt) ? null : createdAt,
      memberSince: data.memberSince || "",
      fetchedAt: Date.now(),
    };
    await chrome.storage.local.set({ [CACHE_PREFIX + key]: info });
    return info;
  }

  function formatLocation({ addressCity, addressTerritory, addressCountryCode }) {
    let city = (addressCity || "").trim();
    if (city === city.toUpperCase()) {
      city = city.toLowerCase().replace(/(^|[\s-])\p{L}/gu, (m) => m.toUpperCase());
    }
    const country = addressCountryCode === "US" ? "" : addressCountryCode;
    return [city, addressTerritory, country].filter(Boolean).join(", ");
  }

  // Years on the platform, or null if unknown.
  const years = (info) => (info?.createdAt ? (Date.now() - info.createdAt) / YEAR_MS : null);

  // The same for a seller's key. A join date does not change, so it can come from old data.
  const yearsOf = async (key) => years(await readCache(key)) ?? years(await load(key));

  return { load, get, years, yearsOf, onChange: (fn) => (onChange = fn) };
})();
