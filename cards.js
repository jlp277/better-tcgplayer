// What is known about cards in the panel: details, prices for each version, and the best offer.
const Cards = (() => {
  const DETAILS = "https://mp-search-api.tcgplayer.com/v2/product/";
  const HISTORY = "https://infinite-api.tcgplayer.com/price/history/";
  const LISTINGS = "https://mp-search-api.tcgplayer.com/v1/product/";
  const SEARCH = "https://mp-search-api.tcgplayer.com/v1/search/request?q=&isList=false";
  const TTL_MS = 30 * 60 * 1000;
  const SAVED_TTL_MS = 24 * 60 * 60 * 1000; // details and price history, in Saved
  const LISTINGS_TTL_MS = 5 * 60 * 1000; // also in Saved
  const OFFERS_TTL_MS = 60 * 1000; // then they are worked out again, from saved listings if those are not too old
  const RETRY_AFTER_MS = 5 * 60 * 1000;
  const MAX_OFFERS = 4; // one more than is shown, since one can be from the cart
  const PAGE_SIZE = 50; // the most the API allows
  const MAX_PAGES = 4;

  const cards = new Map(); // id -> { status: "loading" | "ready", expires, details?, versions? }
  const offers = new Map(); // what was asked for -> { status: "loading" | "ready" | "error", basis, expires, listings? }
  const reprints = new Map(); // id -> products
  let onChange = () => {};

  // What is known about a card. Starts loading it if needed.
  function get(id) {
    const known = cards.get(id);
    if (!known || Date.now() > known.expires) load(id);
    return cards.get(id);
  }

  // details or versions is missing if it could not be loaded.
  async function load(id) {
    cards.set(id, { ...cards.get(id), status: "loading", expires: Infinity });
    const [details, history] = await Promise.allSettled([
      Saved.load(`details ${id}`, SAVED_TTL_MS, () => fetchJson(`${DETAILS}${id}/details`)),
      Saved.load(`history ${id}`, SAVED_TTL_MS, async () => {
        const data = await fetchJson(`${HISTORY}${id}/detailed?range=annual`);
        return toVersions(data.result ?? []);
      }),
    ]);
    for (const { reason } of [details, history]) if (reason) console.warn("[Better TCGPlayer] card", id, reason);
    cards.set(id, {
      status: "ready",
      expires: Date.now() + (details.reason || history.reason ? RETRY_AFTER_MS : TTL_MS),
      details: details.value,
      versions: history.value,
    });
    onChange();
  }

  // The listings that add least to the cart, one for each seller, within the seller setting.
  // For one version of the card if sku is given, or else within the card's condition.
  // copies: { sku, sellerKey }, listings to have first. Starts loading them if needed.
  function getOffers({ id, sku, copies = [] }) {
    const conditions = MIN_CONDITIONS[CardConditions.get(id)].names;
    const key = JSON.stringify([id, sku ?? conditions, copies]);
    const { sellers, minSales, minYears, verified } = Filters.get();
    const near = [...new Set([...Marks.keys("favorite"), ...(sellers === "favorites" ? [] : Cart.sellerKeys())])].sort();
    const basis = JSON.stringify([near, Marks.keys("blocked"), sellers, minSales, minYears, verified]);
    const known = offers.get(key);
    if (known?.basis !== basis || Date.now() > known.expires) {
      const term = sku ? { productConditionId: [sku] } : conditions ? { condition: conditions } : {};
      loadOffers(key, id, term, copies, near, basis);
    }
    return offers.get(key);
  }

  async function loadOffers(key, id, term, copies, near, basis) {
    const current = { ...offers.get(key), status: "loading", basis, expires: Infinity };
    offers.set(key, current);
    const next = { status: "ready", basis, expires: Date.now() + OFFERS_TTL_MS };
    try {
      next.listings = await findOffers(id, term, copies, near);
    } catch (err) {
      console.warn("[Better TCGPlayer] offers", id, err);
      next.status = "error";
      next.expires = Date.now() + RETRY_AFTER_MS;
    }
    if (offers.get(key) !== current) return; // something has changed since
    offers.set(key, next);
    onChange();
  }

  // Works from saved listings where it can, so a change of cart or settings needs few requests.
  async function findOffers(id, term, copies, near) {
    const [saved, cheapest] = await Promise.all([
      copies.length ? getListings(id, { productConditionId: unique(copies, "sku"), sellerKey: unique(copies, "sellerKey") }) : [],
      Filters.get().sellers === "favorites" ? null : getListings(id, term),
    ]);
    let isLast = !cheapest || cheapest.length < PAGE_SIZE;
    // If those are all the listings there are, the ones of the sellers in near are among them.
    const nearby = near.length && !(cheapest && isLast) ? await getNear(id, term, near) : [];
    const own = copies.flatMap((copy) => saved.find((listing) => isCopy(listing, copy)) ?? []);
    const sellers = new Set(own.map((listing) => listing.sellerKey));
    const all = [...nearby, ...(cheapest ?? [])];
    for (let page = 1; ; page++) {
      const english = all.filter((listing) => listing.language === "English");
      const costs = new Map(all.map((listing) => [listing, costOf(listing)]));
      const byCost = (english.length ? english : all).sort((a, b) => costs.get(a) - costs.get(b));
      const best = new Map(); // seller key -> listing
      for (const listing of byCost) {
        if (best.size >= MAX_OFFERS) break;
        if (!sellers.has(listing.sellerKey) && !best.has(listing.sellerKey) && (await Search.allows(listing))) best.set(listing.sellerKey, listing);
      }
      // Few of the cheapest sellers may meet the minimums, so look a little further.
      if (best.size >= MAX_OFFERS || isLast || page === MAX_PAGES) return [...own, ...best.values()];
      const more = await getListings(id, term, page * PAGE_SIZE);
      isLast = more.length < PAGE_SIZE;
      all.push(...more);
    }
  }

  const unique = (copies, field) => [...new Set(copies.map((copy) => copy[field]))];
  const isCopy = (listing, { sku, sellerKey }) => listing.productConditionId === sku && listing.sellerKey === sellerKey;

  // quantity and instead are as in Cart.cost.
  const costOf = (listing, quantity, instead) =>
    Cart.cost(
      {
        price: listing.price,
        shipping: listing.shippingPrice ?? 0,
        own: listing.sellerShippingPrice,
        direct: listing.directListing,
        sellerId: listing.sellerId,
      },
      quantity,
      instead
    );

  const liveFilters = (term) => ({
    term: { sellerStatus: "Live", channelId: 0, ...term },
    range: { quantity: { gte: 1 } },
    exclude: { channelExclusion: 0 },
  });

  const getListings = (id, term, from = 0) =>
    Saved.load(`listings ${JSON.stringify([id, term, from])}`, LISTINGS_TTL_MS, () => fetchListings(id, term, from));

  // The listings of these sellers. Only asks for the sellers that it has not asked for lately.
  const asking = new Map(); // key -> promise. One at a time, so that each can use what the last one found.
  function getNear(id, term, keys) {
    const key = `near ${JSON.stringify([id, term])}`;
    const load = async () => {
      const known = (await Saved.get(key)) ?? { expires: Date.now() + LISTINGS_TTL_MS, sellers: {} };
      const missing = keys.filter((seller) => !known.sellers[seller]);
      if (missing.length) {
        const found = Map.groupBy(await fetchListings(id, { ...term, sellerKey: missing }), (listing) => listing.sellerKey);
        for (const seller of missing) known.sellers[seller] = found.get(seller) ?? [];
        await Saved.set(key, known, known.expires);
      }
      return keys.flatMap((seller) => known.sellers[seller]);
    };
    const result = (asking.get(key) ?? Promise.resolve()).then(load, load);
    asking.set(key, result);
    return result;
  }

  // What is used of a listing. The rest would only take up space.
  const FIELDS = [
    ...["listingId", "listingType", "productConditionId", "condition", "printing", "language", "quantity", "directListing"],
    ...["price", "shippingPrice", "sellerShippingPrice", "sellerId", "sellerKey", "sellerName", "sellerSales", "sellerPrograms"],
  ];
  const trim = (listing) => Object.fromEntries(FIELDS.map((field) => [field, listing[field]]));

  async function fetchListings(id, term, from = 0) {
    const data = await fetchJson(`${LISTINGS}${id}/listings`, {
      filters: liveFilters(term),
      from,
      size: PAGE_SIZE,
      sort: { field: "price+shipping", order: "asc" },
      context: { shippingCountry: "US", cart: {} },
      aggregations: [],
    });
    return data.results[0].results.map(trim);
  }

  // The same card in other sets, oldest first. Undefined while loading.
  // name and line are the values the site's own search uses.
  function getReprints(id, name, line) {
    if (!reprints.has(id)) {
      reprints.set(id, undefined);
      Saved.load(`reprints ${id}`, SAVED_TTL_MS, () => fetchReprints(id, name, line))
        .catch((err) => (console.warn("[Better TCGPlayer] reprints", id, err), []))
        .then((found) => {
          reprints.set(id, found);
          onChange();
        });
    }
    return reprints.get(id);
  }

  async function fetchReprints(id, name, line) {
    const data = await fetchJson(SEARCH, {
      from: 0,
      size: 50,
      filters: { term: { productLineName: [line], productName: [name] }, range: {}, match: {} },
      listingSearch: {
        context: { cart: {} },
        filters: liveFilters(),
      },
      context: { cart: {}, shippingCountry: "US" },
      settings: {},
      sort: {},
    });
    const all = data.results[0].results;
    const self = all.find((product) => product.productId === id);
    if (!self) return [];
    // Different Pokemon cards can share a name, but not their attacks.
    const rules = ({ customAttributes: c = {} }) => JSON.stringify([c.hp, c.attack1, c.attack2]);
    const released = (product) => Date.parse(product.customAttributes?.releaseDate) || 0;
    return all
      .filter((product) => product !== self && !product.sealed && rules(product) === rules(self))
      .sort((a, b) => released(a) - released(b))
      .map((product) => ({
        id: product.productId,
        name: product.productName,
        set: product.setName,
        year: releaseYear(product) ?? "",
        price: product.marketPrice,
      }));
  }

  // For a card's details, or a product in the search results. Undefined if it is unknown.
  const releaseYear = (product) => new Date(product?.customAttributes?.releaseDate ?? NaN).getUTCFullYear() || undefined;

  // The history has a row for each printing, language and condition. Keeps one row for
  // each printing: Near Mint, or else the nearest condition that has a price.
  function toVersions(rows) {
    const english = rows.filter((row) => row.language === "English");
    const byName = Map.groupBy(english.length ? english : rows, (row) =>
      english.length ? row.variant : `${row.variant} (${row.language})`
    );
    const rank = ({ condition }) => (CONDITIONS.indexOf(condition) + 1 || Infinity);
    return [...byName]
      .map(([name, options]) => {
        const known = options
          .sort((a, b) => rank(a) - rank(b))
          .map((row) => ({ condition: row.condition, points: toPoints(row.buckets ?? []) }))
          .find((row) => row.points.length);
        return { name, condition: known?.condition, points: known?.points ?? [] };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  // Oldest first. A price of 0 means there was none.
  const toPoints = (buckets) =>
    buckets
      .map((bucket) => ({ time: Date.parse(bucket.bucketStartDate), price: Number(bucket.marketPrice) }))
      .filter((point) => point.price > 0)
      .sort((a, b) => a.time - b.time);

  return { get, getOffers, isCopy, costOf, getReprints, releaseYear, onChange: (fn) => (onChange = fn) };
})();
