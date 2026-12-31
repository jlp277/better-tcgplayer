// The contents of the cart, grouped by seller, and what a listing would add to its total.
const Cart = (() => {
  const API = "https://mpgateway.tcgplayer.com/v1/cart/";
  const PRODUCTS = "https://mp-search-api.tcgplayer.com/v1/product/getProductForSkus";
  // A seller's own shipping price counts from this much. Below it there is a minimum.
  const SMALL_ORDER = 5;
  const MIN_SHIPPING = 1.49;
  const DIRECT_SHIPPING = 3.99;
  const FREE_DIRECT = 50;

  const EMPTY = { count: 0, total: 0, sellers: new Map(), groups: null };
  // sellers: id -> { key, subtotal, shipping }. groups: the items by seller, or null if not loaded.
  let state = { status: "loading", ...EMPTY };
  const changing = new Map(); // cartItemId -> "working" | "done", until the cart is loaded without it
  const products = new Map(); // sku -> name, set and condition, which do not change
  let problem = ""; // why the last change failed
  let withItems = false;
  let latest = 0;
  let onChange = () => {};

  const cartKey = () => /(?:^|; )StoreCart_PRODUCTION=[^;]*?CK=([^;&]+)/.exec(document.cookie)?.[1];
  const groupId = ({ isDirect, giftCardKey, sellerId }) => (giftCardKey ? "gift" : isDirect ? "direct" : String(sellerId));

  // The totals take one request. The items take more, so they are loaded only when wanted.
  async function load(items = withItems, failure = "") {
    withItems = items;
    const id = ++latest;
    problem = failure;
    const next = await fetchCart(items).catch((err) => {
      console.warn("[Better TCGPlayer] cart", err);
      return { ...state, status: "error" };
    });
    if (id !== latest) return; // the cart has changed since
    if (next.status === "ready") {
      for (const [itemId, step] of changing) if (step === "done") changing.delete(itemId);
    }
    state = next;
    onChange();
    // The cart has no seller names, so show each one when it is known.
    for (const { key } of next.groups ?? []) {
      if (key && Sellers.get(key).status === "loading") Sellers.load(key).then(() => id === latest && onChange());
    }
  }

  async function fetchCart(items) {
    const key = cartKey();
    if (!key) return { status: "ready", ...EMPTY, groups: [] };
    const [summary, contents] = await Promise.all([fetchJson(`${API}${key}/summary`, undefined, { first: true }), items ? fetchItems(key) : null]);
    const cart = summary.results[0];
    const sellers = new Map(
      (cart?.sellers ?? []).map((seller) => [
        groupId(seller),
        { key: seller.isDirect ? null : seller.sellerKey, subtotal: seller.productTotalCost, shipping: seller.shippingCost ?? 0 },
      ])
    );
    return {
      status: "ready",
      count: cart?.itemCount ?? 0,
      total: cart?.requestedTotalCost ?? 0,
      sellers,
      groups: contents && group(contents, sellers),
    };
  }

  // The cart page also has a version of this request that moves unavailable items to
  // Save for Later. This is the one that does not.
  async function fetchItems(key) {
    const url = `${API}${key}/validatecart?validateForCheckout=false`;
    const data = await fetchJson(url, undefined, { method: "POST", credentials: "include", first: true });
    const items = data.results[0]?.cartItems ?? [];
    const skus = [...new Set(items.filter((item) => !item.giftCardKey).map((item) => item.sku))];
    const missing = skus.filter((sku) => !products.has(sku));
    if (missing.length) {
      const found = await fetchJson(PRODUCTS, missing);
      for (const product of found.results[0] ?? []) products.set(product.sku, product);
    }
    return items.map((item) => ({ ...products.get(item.sku), ...item }));
  }

  function group(items, sellers) {
    const groups = new Map();
    for (const item of items) {
      const id = groupId(item);
      if (!groups.has(id)) {
        const name = { gift: "Gift cards", direct: "TCGplayer Direct" }[id]; // others go by their key
        groups.set(id, { name, key: name ? null : item.sellerKey, items: [], subtotal: 0, shipping: sellers.get(id)?.shipping ?? 0 });
      }
      const seller = groups.get(id);
      const price = Number(item.currentPrice) || 0;
      seller.subtotal += price * item.quantity;
      seller.items.push({
        id: item.cartItemId,
        group: id,
        sku: item.sku,
        sellerKey: item.sellerKey,
        name: item.giftCardKey ? "Gift card" : item.productName ?? "Unknown card",
        condition: item.condition ?? "",
        productId: item.productId,
        quantity: item.quantity,
        price,
      });
    }
    return [...groups.values()];
  }

  // What a listing adds to the cart's total, or null if its shipping is unknown.
  // shipping: what the listing costs to ship on its own. own: the seller's price for larger orders.
  // instead: an item of the cart that it would replace.
  function cost({ price, shipping, own, direct, sellerId }, quantity = 1, instead) {
    const id = direct ? "direct" : String(sellerId);
    if (!state.sellers.has(id) && shipping === null) return null;
    const changes = new Map([[id, price * quantity]]); // to each seller's subtotal
    if (instead) changes.set(instead.group, (changes.get(instead.group) ?? 0) - instead.price * instead.quantity);
    let total = 0;
    for (const [group, change] of changes) {
      const listing = group === id ? { price, shipping, own } : {};
      total += change + shippingAfter(group, change, listing) - (state.sellers.get(group)?.shipping ?? 0);
    }
    return Math.round(total * 100) / 100;
  }

  // A seller's shipping once their subtotal has changed.
  function shippingAfter(group, change, { price, shipping, own }) {
    const seller = state.sellers.get(group);
    const subtotal = (seller?.subtotal ?? 0) + change;
    if (subtotal < 0.005) return 0; // nothing left
    if (group === "direct") {
      if (seller && subtotal > FREE_DIRECT) return 0;
      return seller ? seller.shipping || DIRECT_SHIPPING : shipping;
    }
    const before = seller ? seller.subtotal : price;
    const known = seller ? seller.shipping : shipping;
    const isSmall = subtotal < SMALL_ORDER;
    if (isSmall === before < SMALL_ORDER) return known;
    return isSmall ? Math.max(MIN_SHIPPING, known) : own ?? known;
  }

  // --- Changing the cart -----------------------------------------------------

  const remove = (item) =>
    change(item.id, `Could not remove ${item.name}.`, (key) =>
      fetchOk(`${API}${key}/item/${item.id}`, { method: "DELETE", credentials: "include", first: true })
    );

  // The same request as the site's own Add to Cart. Needs a cart, which the site makes.
  const add = (listing, name, quantity = 1) =>
    change(`add ${listing.listingId}`, `Could not add ${name}.`, async (key) => {
      const body = {
        sku: listing.productConditionId,
        sellerKey: listing.sellerKey,
        channelId: 0,
        requestedQuantity: quantity,
        price: listing.price,
        isDirect: listing.directListing,
        countryCode: "US",
      };
      const data = await fetchJson(`${API}${key}/item/add`, body, { credentials: "include", first: true });
      if (data.errors?.length || data.results?.[0]?.status !== 0) throw new Error(`status ${data.results?.[0]?.status}`);
    });

  // Resolves to whether it worked.
  async function change(id, failure, send) {
    if (changing.has(id)) return false;
    changing.set(id, "working");
    problem = "";
    onChange();
    let error = "";
    try {
      const key = cartKey();
      if (!key) throw new Error("no cart");
      await send(key);
      changing.set(id, "done");
      document.dispatchEvent(new Event("tsi-cart-edited")); // to site-cart.js
    } catch (err) {
      console.warn("[Better TCGPlayer] cart change", err);
      changing.delete(id);
      error = failure;
    }
    load(withItems, error); // also after a failure, since the cart may not be what was shown
    return !error;
  }

  return {
    load,
    get: () => ({ ...state, problem }),
    exists: () => Boolean(cartKey()),
    sellerKeys: () => [...state.sellers.values()].map((seller) => seller.key).filter(Boolean),
    cost,
    add,
    remove,
    isChanging: (id) => changing.has(id),
    onChange: (fn) => (onChange = fn),
  };
})();
