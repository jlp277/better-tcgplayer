// Runs in the page's own world. Adds listings to the end of the site's own list,
// so that the site draws them and Add to Cart works as usual.
const PageList = (() => {
  let store;

  // The site's data store that has this module. The page can hold several Vue apps, in any order.
  const findStore = (module) =>
    [...document.querySelectorAll("[data-v-app]")]
      .map((root) => root.__vue_app__?.config.globalProperties.$store)
      .find((candidate) => candidate?.state[module]);

  // The store with the listings. Tells content.js when the site is about to reload its listings.
  function getStore() {
    if (store) return store;
    store = findStore("productdetails");
    store?.subscribeAction({
      before({ type }) {
        if (type === "productdetails/getProductListings") document.dispatchEvent(new Event("tsi-reload"));
      },
    });
    return store;
  }

  document.addEventListener("tsi-append", (event) => {
    const list = getStore().state.productdetails.listings;
    const known = new Set(list.map((listing) => listing.listingId));
    list.push(...JSON.parse(event.detail).filter((listing) => !known.has(listing.listingId)));
  });

  // Answers at once with what the page does not show about a listing.
  document.addEventListener("tsi-listing", (event) => {
    const [sku, sellerKey] = event.detail.split("-");
    const found = getStore()?.state.productdetails.listings?.find(
      (listing) => listing.sellerKey === sellerKey && listing.productConditionId === Number(sku)
    );
    if (!found) return;
    const { sellerId, directListing, sellerShippingPrice } = found;
    const detail = JSON.stringify({ sellerId, direct: directListing, own: sellerShippingPrice });
    document.dispatchEvent(new CustomEvent("tsi-listing-reply", { detail }));
  });

  // While this is on, content.css hides the site's page controls.
  let timer;
  function setScrolling(on) {
    clearTimeout(timer);
    const canAppend = Array.isArray(getStore()?.state.productdetails.listings);
    document.documentElement.toggleAttribute("data-tsi-scroll", on && canAppend);
    if (on && !canAppend) timer = setTimeout(setScrolling, 500, on); // the site is still starting
  }

  return { findStore, setScrolling };
})();
