// Applies the filters across every page of listings, and loads more as you scroll.
const Search = (() => {
  const PAGE_SIZE = 50; // the most the API allows
  const MAX_LISTINGS = 500;
  const MAX_CONCURRENT = 2; // leaves room for other requests, see fetch.js
  const SCAN_TTL_MS = 5 * 60 * 1000;

  let lastScan = {}; // { key, at, promise }
  let status = "";
  let onStatus = () => {};

  function setStatus(text) {
    status = text;
    onStatus();
  }

  document.addEventListener("tsi-request", async (event) => {
    const { id, url, body } = JSON.parse(event.detail);
    await Promise.all([Filters.ready, CardConditions.ready, Marks.ready]).catch(() => {});
    const response = await prepare(url, body);
    document.dispatchEvent(new CustomEvent("tsi-response", { detail: JSON.stringify({ id, ...response }) }));
  });

  // The request to send. When the site reloads a list that has been scrolled,
  // for example after Add to Cart, also all the listings that were showing.
  async function prepare(url, text) {
    const filters = PageFilters.get();
    const showBlocked = Marks.showBlocked();
    let body = JSON.parse(text);
    try {
      body = await narrow(url, JSON.parse(text), filters, showBlocked);
    } catch (err) {
      console.warn("[Better TCGPlayer]", err);
      setStatus("Could not apply filters. Showing all listings.");
    }

    const { from = 0, size } = body;
    const request = { ...body, aggregations: [] };
    const key = JSON.stringify([url, { ...request, context: null }]); // the context holds the cart
    let listings;
    if (key === list.key && list.loaded > size) {
      try {
        ({ listings } = await fetchListings(url, request, list.loaded));
      } catch (err) {
        console.warn("[Better TCGPlayer]", err);
      }
    }

    // Start again if the user changed something meanwhile.
    if (filters !== PageFilters.get() || showBlocked !== Marks.showBlocked()) return prepare(url, text);
    list = { key, url, request, filters, loaded: listings?.length ?? size, more: from === 0 ? "ready" : "none" };
    return { body: JSON.stringify(body), listings, scrolling: from === 0 };
  }

  // The list on the page. "more" says whether it can go on: ready, loading, error or none.
  let list = { more: "none" };

  // Add the next listings to the end of the list.
  async function loadMore() {
    const current = list;
    current.more = "loading";
    onStatus();
    try {
      const { results, totalResults } = await fetchPage(current.url, current.request, current.loaded);
      if (current !== list) return; // the site has loaded another list
      current.loaded += results.length;
      current.more = results.length && current.loaded < totalResults ? "ready" : "none";
      document.dispatchEvent(new CustomEvent("tsi-append", { detail: JSON.stringify(results) }));
    } catch (err) {
      console.warn("[Better TCGPlayer]", err);
      current.more = "error";
    }
    onStatus();
  }

  // Limit the request to matching listings. The site still sorts, pages and counts them.
  async function narrow(url, body, { sellers, condition, minSales, minYears, verified, inCart, hideOtherVersions }, showBlocked) {
    limitSellers(body, sellers === "favorites", showBlocked);
    limitCondition(body, condition);
    const minimums = sellers === "minimums" ? { minSales, minYears, verified } : { minSales: 0, minYears: 0, verified: false };
    const scanFilters = { ...minimums, inCart, hideOtherVersions };
    if (!Object.values(scanFilters).some(Boolean)) {
      setStatus("");
      return body;
    }

    const { listings, total } = await scan(url, body);
    const matches = await match(listings, body, scanFilters);
    const checked = listings.length < total ? `the first ${listings.length} of ${total}` : total;
    setStatus(`Filtered from ${checked}`);
    const ids = matches.map((listing) => listing.listingId);
    // An empty list would mean "no filter", so ask for an id that does not exist.
    body.filters.term.listingId = ids.length ? ids : [0];
    return body;
  }

  // The API can do these itself, so they do not need a scan.
  function limitSellers(body, favorites, showBlocked) {
    const blocked = showBlocked ? [] : Marks.keys("blocked");
    if (blocked.length) body.filters.exclude = { ...body.filters.exclude, sellerKey: blocked };
    if (favorites) {
      // The site's own "Sellers in Cart" filter uses this field too.
      const others = [body.filters.term.sellerKey ?? []].flat();
      const keys = Marks.keys("favorite").filter((key) => !others.length || others.includes(key));
      body.filters.term.sellerKey = keys.length ? keys : ["none"];
    }
  }

  // Conditions that were picked in the site's own filter come first.
  function limitCondition(body, condition) {
    const { term } = body.filters;
    const { names } = MIN_CONDITIONS[condition];
    if (names && ![term.condition ?? []].flat().length) term.condition = names;
  }

  // Every listing for a request. Kept for a few minutes, so paging does not scan again.
  function scan(url, body) {
    const { shippingCountry } = body.context ?? {};
    const request = { ...body, context: { shippingCountry, cart: {} }, aggregations: [] };
    const key = JSON.stringify([url, { ...request, from: 0, size: 0 }]);
    if (lastScan.key === key && Date.now() - lastScan.at < SCAN_TTL_MS) return lastScan.promise;
    setStatus("Checking listings…");
    const current = { key, at: Date.now(), promise: fetchListings(url, request, MAX_LISTINGS) };
    lastScan = current;
    current.promise.catch(() => (current.at = 0)); // try again next time
    return current.promise;
  }

  // The first listings, up to count, as several requests.
  async function fetchListings(url, request, count) {
    const first = await fetchPage(url, request, 0);
    const total = first.totalResults;
    const end = Math.min(total, count);
    const offsets = [];
    for (let from = PAGE_SIZE; from < end; from += PAGE_SIZE) offsets.push(from);

    const pages = [first.results];
    const worker = async () => {
      while (offsets.length) {
        const from = offsets.shift();
        pages[from / PAGE_SIZE] = (await fetchPage(url, request, from)).results;
      }
    };
    await Promise.all(Array.from({ length: MAX_CONCURRENT }, worker));
    return { listings: pages.flat(), total };
  }

  async function fetchPage(url, request, from) {
    return (await fetchJson(url, { ...request, from, size: PAGE_SIZE }, { first: true })).results[0];
  }

  // Has the site's Certified Hobby Shop icon: a game store that the site has verified.
  const isVerified = (listing) => Boolean(listing.sellerPrograms?.includes("CertifiedHobbyShop"));

  async function match(listings, body, { minSales, minYears, verified, inCart, hideOtherVersions }) {
    const cart = body.context?.cart?.packages ?? {}; // keyed by seller id
    const matches = listings.filter(
      (listing) =>
        (isFavorite(listing) || meetsBasics(listing, { minSales, verified })) &&
        (!inCart || listing.sellerId in cart) &&
        !(hideOtherVersions && otherVersion(listing.customData?.title, listing.language))
    );
    if (!minYears) return matches;

    // Only years needs a request per seller, so check it last.
    const keys = [...new Set(matches.filter((listing) => !isFavorite(listing)).map((listing) => listing.sellerKey))];
    const years = new Map();
    await Promise.all(
      keys.map(async (key) => {
        years.set(key, await yearsOf(key));
        setStatus(`Checking sellers: ${years.size} of ${keys.length}`);
      })
    );
    return matches.filter(({ sellerKey }) => (years.get(sellerKey) ?? Infinity) >= minYears);
  }

  const isFavorite = ({ sellerKey }) => Marks.get(sellerKey) === "favorite";

  // The minimums that a listing itself can answer.
  const meetsBasics = (listing, { minSales, verified }) =>
    maxSales(listing.sellerSales) >= minSales && (!verified || isVerified(listing));

  // Keeps sellers we could not check, rather than hide them silently.
  const yearsOf = async (key) => (await Sellers.yearsOf(key)) ?? Infinity;

  // Whether a listing's seller fits the seller setting.
  async function allows(listing) {
    const { sellers, minSales, minYears, verified } = Filters.get();
    if (Marks.get(listing.sellerKey) === "blocked") return false;
    if (sellers === "anyone" || isFavorite(listing)) return true;
    if (sellers === "favorites" || !meetsBasics(listing, { minSales, verified })) return false;
    return !minYears || (await yearsOf(listing.sellerKey)) >= minYears;
  }

  // The API rounds large counts down, such as "50000+", so those have no known maximum.
  function maxSales(text) {
    const sales = String(text).endsWith("+") ? Infinity : parseInt(text, 10);
    return Number.isNaN(sales) ? Infinity : sales;
  }

  return {
    status: () => status,
    more: () => list.more,
    filters: () => list.filters, // what the list on the page was loaded with
    loadMore,
    allows,
    onStatus: (fn) => (onStatus = fn),
  };
})();
