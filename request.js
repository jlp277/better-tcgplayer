// Runs in the page's own world. Pauses the site's request for a page of listings
// so that search.js can narrow it to the listings that pass the filters. Also tells
// panel.js when the site has changed the cart.
(() => {
  const LISTINGS = /^https:\/\/mp-search-api\.tcgplayer\.com\/v1\/product\/\d+\/listings/;
  const CART = /\/v1\/cart\//;
  const { open, send } = XMLHttpRequest.prototype;
  const urls = new WeakMap();
  const waiting = new Map(); // id -> callback
  let nextId = 0;

  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    urls.set(this, String(url));
    if (CART.test(url) && !/^get$/i.test(method) && !/\/validate/.test(url)) {
      this.addEventListener("load", () => document.dispatchEvent(new Event("tsi-cart-changed")), { once: true });
    }
    return open.call(this, method, url, ...rest);
  };

  XMLHttpRequest.prototype.send = function (body) {
    const url = urls.get(this) ?? "";
    if (!LISTINGS.test(url) || !wantsListings(body)) return send.call(this, body);
    const id = nextId++;
    waiting.set(id, (newBody, listings) => {
      if (listings) replaceListings(this, listings);
      send.call(this, newBody);
    });
    document.dispatchEvent(new CustomEvent("tsi-request", { detail: JSON.stringify({ id, url, body }) }));
  };

  // The site also asks for counts only, with size 0.
  function wantsListings(body) {
    try {
      return JSON.parse(body).size > 0;
    } catch {
      return false;
    }
  }

  // Makes the response hold a longer list than the API can return at once.
  function replaceListings(xhr, listings) {
    const { get } = Object.getOwnPropertyDescriptor(XMLHttpRequest.prototype, "responseText");
    const read = () => {
      const text = get.call(xhr);
      if (xhr.readyState !== XMLHttpRequest.DONE || xhr.status !== 200) return text;
      const data = JSON.parse(text);
      data.results[0].results = listings;
      return JSON.stringify(data);
    };
    Object.defineProperties(xhr, { responseText: { get: read }, response: { get: read } });
  }

  document.addEventListener("tsi-response", (event) => {
    const { id, body, listings, scrolling } = JSON.parse(event.detail);
    PageList.setScrolling(scrolling);
    waiting.get(id)?.(body, listings);
    waiting.delete(id);
  });
})();
