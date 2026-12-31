// The user's orders, read from the site's order history page. Names and addresses on it are not kept.
const Orders = (() => {
  const PAGE = "https://store.tcgplayer.com/myaccount/orderhistory";
  const TTL_MS = 60 * 60 * 1000;
  const RETRY_MS = 60 * 1000;
  const SIGNED_OUT_MS = 3 * 1000; // short, since the user may have just signed in
  const READER = 2; // goes up when parse can read more, so that every page is read again
  const DAYS = 120; // must be one of the ranges on the page
  const RANGE = `Last ${DAYS} Days`;
  const MAX_PAGES = 50;
  const LATE_DAYS = 30; // after this long past its date, an order no longer counts as on the way
  const CARRIERS = [
    [/\b9\d{19,21}\b/, "https://tools.usps.com/go/TrackConfirmAction?tLabels="],
    [/\b1Z[0-9A-Z]{16}\b/, "https://www.ups.com/track?tracknum="],
  ];

  // orders: { number, date, total, seller, sellerUrl?, status, due?, track?, items }, newest first,
  // with items: { id?, name, price, condition, quantity }. Those that were seen
  // before are kept. checked: when it was last read. full: when every page of it was, for that many days.
  // unread: what was missing from each order that could not be read then, such as "date".
  // status: how that went: "ready", "signed out" or "error". problem: why, if it is an error.
  const saved = stored("orders", (value) =>
    value?.days === DAYS && value.reader === READER
      ? value
      : { orders: [], ...value, checked: 0, full: 0, status: "ready", days: DAYS, reader: READER }
  );
  const arrived = stored("arrived", (numbers) => numbers ?? []);
  let isLoading = false;
  let onChange = () => {};

  // Unless it was read less than ttl ago. After a failure, or when signed out, it can be tried again sooner.
  async function load(ttl = TTL_MS) {
    const { checked, status } = saved.get();
    const wait = { ready: ttl, "signed out": SIGNED_OUT_MS }[status] ?? RETRY_MS;
    if (isLoading || Date.now() - checked < Math.min(ttl, wait)) return;
    isLoading = true;
    onChange();
    let next;
    try {
      next = await readPages();
    } catch (err) {
      console.warn("[Better TCGPlayer]", err);
      next = { status: "error", problem: err.message };
    }
    isLoading = false;
    saved.set({ ...saved.get(), problem: "", ...next, checked: Date.now() });
    onChange();
  }

  // Older pages change too, such as when an order ships, but reading them all once an hour is
  // enough. In between, stops at the first page with an order that is already known.
  // Returns what else to save.
  async function readPages() {
    const isFull = Date.now() - saved.get().full >= TTL_MS;
    const known = new Set(saved.get().orders.map(({ number }) => number));
    const unread = [];
    for (let page = 1, last = 1; page <= Math.min(last, MAX_PAGES); page++) {
      const reply = await Servers.run(PAGE, () => chrome.runtime.sendMessage({ orders: { page, range: RANGE } }));
      if (/\/login/i.test(reply.url)) return { status: "signed out" };
      if (!reply.ok) throw new Error(`order history: ${reply.status}`);
      const { orders, missing, pages } = parse(reply.html, page);
      unread.push(...missing);
      // One odd order should not hide the others. None at all means that the page has changed.
      if (missing.length && page === 1 && !orders.length) throw new Error(`could not read any order: no ${missing[0]}`);
      add(orders);
      last = Math.max(last, pages);
      if (!isFull && orders.some(({ number }) => known.has(number))) return { status: "ready" };
    }
    if (unread.length) console.warn("[Better TCGPlayer] orders that could not be read, without:", unread);
    return { status: "ready", full: Date.now(), unread };
  }

  function add(orders) {
    const numbers = new Set(orders.map(({ number }) => number));
    const all = [...orders, ...saved.get().orders.filter(({ number }) => !numbers.has(number))];
    saved.set({ ...saved.get(), checked: Date.now(), orders: all.sort((a, b) => b.date - a.date) });
  }

  // --- Reading the page ------------------------------------------------------

  const clean = (text) => (text ?? "").replace(/\s+/g, " ").trim();
  const dollars = (text) => Number(/\$([\d,]+(?:\.\d+)?)/.exec(text ?? "")?.[1].replaceAll(",", "")) || 0;

  // number: of the page. missing: for each order that could not be read, what it does not have.
  function parse(html, number) {
    const page = new DOMParser().parseFromString(html, "text/html");
    for (const br of page.querySelectorAll("br")) br.replaceWith(" ");
    const wraps = [...page.querySelectorAll(".orderWrap")];
    // Without this, another page would look like one without orders.
    if (!wraps.length && !/order\s*history/i.test(page.body.textContent)) {
      throw new Error(`page ${number} is not the order history but "${clean(page.title)}"`);
    }
    const orders = [];
    const missing = [];
    for (const order of wraps.map(parseOrder)) {
      const lacks = [!order.number && "number", !order.date && "date", !order.items.length && "items"].filter(Boolean);
      if (lacks.length) missing.push(lacks.join(" or "));
      else orders.push(order);
    }
    const range = page.querySelector('select[name="DateRange"] option[selected]');
    if (range && clean(range.textContent) !== RANGE) console.warn("[Better TCGPlayer] order history shows", clean(range.textContent));
    const links = [...page.querySelectorAll('.pager a[href*="PageNumber="]')];
    return { orders, missing, pages: Math.max(1, ...links.map((node) => Number(/PageNumber=(\d+)/.exec(node.getAttribute("href"))?.[1]) || 1)) };
  }

  function parseOrder(wrap) {
    const titles = [...wrap.querySelectorAll(".orderTitle")];
    const field = (name) => {
      const title = titles.find((node) => name.test(node.textContent));
      return clean(title?.parentElement.textContent).replace(clean(title?.textContent), "").trim();
    };
    const summary = [...wrap.querySelectorAll(".orderSummary tr")].find((row) => /^\s*total/i.test(row.textContent));

    const shipping = titles.find((node) => /^\s*shipped/i.test(node.textContent))?.closest(".orderSummary");
    const text = clean(shipping?.textContent);
    const links = [...(shipping?.querySelectorAll("a[href]") ?? [])].map((node) => [node, new URL(node.getAttribute("href"), PAGE)]);
    const seller = links.find(([, url]) => /\/sellerfeedback\//i.test(url.pathname));
    // Below the status. Above it are the seller, or TCGplayer Direct and help about it.
    const status = shipping?.querySelectorAll(".orderTitle")[1];
    const isBelow = (node) => status && status.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING;
    const tracking = links.find(([node, url]) => node !== seller?.[0] && isBelow(node) && /^https?:$/.test(url.protocol));
    const carrier = CARRIERS.find(([number]) => number.test(text));
    return {
      number: field(/order number|direct #/i), // orders from TCGplayer Direct have their own
      date: Date.parse(field(/order date/i)) || 0,
      total: dollars(summary?.textContent),
      seller: clean(seller?.[0].textContent) || "TCGplayer Direct",
      sellerUrl: seller?.[1].href,
      status: clean(status?.textContent),
      due: Date.parse(/\bby ([a-z]+ \d+, \d{4})/i.exec(text)?.[1]) || undefined,
      track: tracking?.[1].href ?? (carrier && carrier[1] + carrier[0].exec(text)[0]),
      items: [...wrap.querySelectorAll(".orderTable tbody tr")].map(parseItem).filter(({ name }) => name),
    };
  }

  function parseItem(row) {
    const cell = (name) => row.querySelector(`.orderHistory${name}`);
    const names = [...(cell("Items")?.querySelectorAll("a") ?? [])].map((node) => clean(node.textContent));
    return {
      // The picture can load later, so its address may be in any attribute.
      id: Number(/\/product\/(\d+)_/.exec(cell("Items")?.innerHTML)?.[1]) || undefined,
      // Not every item has a link, and a link can be only a picture.
      name: names.find(Boolean) || clean(cell("Items")?.textContent),
      price: dollars(cell("Price")?.textContent),
      condition: clean(/condition:(.*)/i.exec(clean(cell("Detail")?.textContent))?.[1]),
      quantity: Number(clean(cell("Quantity")?.textContent)) || 1,
    };
  }

  // --- What is known ---------------------------------------------------------

  const isCanceled = (order) => /cancel|refund/i.test(order.status);
  const hasArrived = ({ number }) => arrived.get().includes(number);
  const isExpected = (order) => !isCanceled(order) && Date.now() < (order.due ?? order.date + 15 * DAY_MS) + LATE_DAYS * DAY_MS;

  // The latest order with this card. It does not matter whether the card was watched before or after: ordered cards
  // can be watched too, and Buy another is there for those who want more.
  const find = (id) => saved.get().orders.find((order) => !isCanceled(order) && order.items.some((item) => item.id === id));

  function toggleArrived({ number }) {
    const others = arrived.get().filter((other) => other !== number);
    arrived.set(others.length < arrived.get().length ? others : [...others, number]);
  }

  return {
    PAGE,
    ready: Promise.all([saved.ready, arrived.ready]),
    load,
    status: () => (isLoading ? "loading" : saved.get().status),
    problem: () => saved.get().problem,
    unread: () => saved.get().unread ?? [],
    recent: () => saved.get().orders.filter(({ date }) => Date.now() - date < (DAYS + 1) * DAY_MS),
    find,
    isCanceled,
    isExpected, // whether it can still be marked as arrived
    hasArrived,
    toggleArrived,
    onTheWay: () => saved.get().orders.filter((order) => isExpected(order) && !hasArrived(order)),
    onChange(fn) {
      onChange = fn;
      saved.onChange(fn);
      arrived.onChange(fn);
    },
  };
})();
