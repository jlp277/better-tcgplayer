// Runs in the page's own world. Updates the item count in the site's header when the panel
// has changed the cart.
document.addEventListener("tsi-cart-edited", () => {
  const store = PageList.findStore("marketplace"); // from page-list.js
  store?.dispatch("marketplace/fetchCartSummary", store.state.marketplace.cartKey);
});
