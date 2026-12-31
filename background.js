// Loads a page of the order history for orders.js, since a page on www.tcgplayer.com cannot read it itself.
const ORDERS = "https://store.tcgplayer.com/myaccount/orderhistory";

async function loadOrders({ page, range }) {
  try {
    const res = await fetch(`${ORDERS}?${new URLSearchParams({ DateRange: range, PageNumber: page })}`, { credentials: "include", signal: AbortSignal.timeout(20000) });
    return { ok: res.ok, status: res.status, url: res.url, retryAfter: res.headers.get("retry-after"), html: await res.text() };
  } catch (err) {
    return { ok: false, status: String(err) };
  }
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (!message?.orders) return;
  loadOrders(message.orders).then(reply);
  return true; // replies later
});
