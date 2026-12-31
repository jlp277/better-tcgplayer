// The panel at the bottom of every page: a column for each card that is watched, in the cart or ordered.
const Panel = (() => {
  const CART_TOTAL = "Total with shipping, before tax";
  const OPEN_KEY = "tsi-panel"; // "open" on every page until it is closed
  const HEIGHT_KEY = "tsi-panel-height"; // in pixels, if it was resized
  const MIN_HEIGHT = 250;
  const SCROLL_KEY = "tsi-panel-scroll"; // how far the cards are scrolled sideways
  const ORDERS_OPEN_MS = 5 * 60 * 1000; // how old the orders may be while the panel shows them
  const ORDERS_NOW_MS = 20 * 1000; // and when the user asks for them
  const FILTERS = { all: "All", watching: "Watching", cart: "In cart", ordered: "Ordered" };
  const SORTS = { newest: "Newest", price: "Price", market: "Market price", year: "Year", seller: "Seller" };
  const FIELDS = {
    picture: "Picture",
    large: "Large picture",
    set: "Set",
    year: "Year",
    rarity: "Rarity",
    market: "Market price",
    trend: "Trend chart",
    seller: "Seller",
    condition: "Condition",
    more: "More offers",
  };
  const DEFAULTS = {
    filter: "all",
    list: "", // the watchlist to show, or "" for all of them
    sorts: { all: "newest", watching: "newest", cart: "seller" },
    descending: false,
    show: { picture: true, market: true, trend: true, seller: true, more: true },
  };
  const { ready, get: getView, set, onChange } = stored("panel", (saved = {}) => {
    const view = { ...DEFAULTS, ...saved };
    if (view.filter === "liked") view.filter = "watching"; // its name before there were watchlists
    const { liked, ...sorts } = view.sorts;
    return { ...view, sorts: { ...DEFAULTS.sorts, ...(liked && { watching: liked }), ...sorts } };
  });
  const setView = (patch) => {
    set({ ...getView(), ...patch });
    draw();
  };

  // Watched cards show whether they were ordered, so only the cart does without.
  const showsOrders = () => getView().filter !== "cart";
  const loadOrders = () => Orders.load(isOpen && showsOrders() ? ORDERS_OPEN_MS : undefined);

  let isOpen = localStorage.getItem(OPEN_KEY) === "open";
  let visible = false;
  // Cards that were taken off a watchlist or out of the cart here. They stay until the panel closes, so
  // that it can be undone. id -> { id, name, index, copies, sku?, bought?, card? }
  // sku: the version that was in the cart. card: what was saved in the watchlists.
  const kept = new Map();
  const seen = new Set(); // cards that have been scrolled into view, so their offers are wanted

  // --- The bar and the settings ----------------------------------------------

  const summary = button("", "tsi-panel__summary", () => setOpen(!isOpen));
  const coming = button("", "tsi-panel__coming", () => {
    setView({ filter: "ordered" });
    setOpen(true);
    scrollToStart();
  });
  const checkout = link("", "/cart", "tsi-panel__checkout");
  checkout.title = CART_TOTAL;

  const filters = Object.entries(FILTERS).map(([filter, text]) => {
    const node = button("", "tsi-panel__filter", () => {
      kept.clear();
      setView({ filter });
      if (showsOrders()) Orders.load(filter === "ordered" ? ORDERS_NOW_MS : ORDERS_OPEN_MS);
      scrollToStart();
    });
    node.dataset.filter = filter;
    if (filter === "watching") node.innerHTML = iconSvg("heart");
    node.append(el("span", "tsi-panel__label", text), el("span", "tsi-panel__count"));
    return node;
  });
  const picker = dropdown({}, (list) => {
    kept.clear();
    setView({ list });
    scrollToStart();
  });
  picker.className = "tsi-panel__picker";
  picker.setAttribute("aria-label", "Watchlist");
  const filterBar = el("div", "tsi-panel__filters", ...filters);
  filters.find((node) => node.dataset.filter === "watching").after(picker);
  const sellers = sellerSelect(Filters);
  const condition = defaultConditionSelect();
  const sort = dropdown(SORTS, (value) => {
    setView({ sorts: { ...getView().sorts, [getView().filter]: value } });
    scrollToStart();
  });
  const direction = button("", "tsi-panel__direction", () => setView({ descending: !getView().descending }));
  const fields = Object.entries(FIELDS).map(([field, text]) =>
    checkbox(text, field, () => getView().show[field], (on) => setView({ show: { ...getView().show, [field]: on } }))
  );
  const settings = settingsDialog(fields);
  const gear = setIcon(iconButton("gear", () => settings.open()), "Settings");
  // Without any minimums it would be the same as Anyone, so ask for them.
  sellers.select.addEventListener("change", () => {
    const { sellers: setting, minSales, minYears, verified } = Filters.get();
    if (setting === "minimums" && !minSales && !minYears && !verified) settings.open("preferences");
  });
  const labelled = (text, ...nodes) => el("label", "tsi-panel__setting", el("span", "", text), ...nodes);
  // For offers and prices, so not for cards that are already ordered.
  const choices = el(
    "div",
    "tsi-panel__choices",
    labelled("Sellers", sellers.select),
    labelled("Condition", condition.select),
    el("div", "tsi-panel__setting", labelled("Sort", sort), direction)
  );
  const tools = el("div", "tsi-panel__tools", filterBar, choices);

  const note = el("div", "tsi-panel__note");
  note.setAttribute("role", "status");
  const empty = el("div", "tsi-panel__empty"); // in place of the cards when there are none
  const grid = el("div", "tsi-panel__cards");
  const resizer = el("div", "tsi-panel__resizer");
  const panel = el("aside", "tsi-panel", resizer, el("div", "tsi-panel__bar", summary, tools, coming, checkout, gear), note, empty, grid);
  panel.setAttribute("aria-label", "Watched cards, cart and orders");

  // Lets the end of the page scroll clear of the panel, whose height depends on what it shows.
  new ResizeObserver(() => {
    document.documentElement.style.setProperty("--tsi-panel-height", `${panel.offsetHeight}px`);
    resizer.setAttribute("aria-valuenow", panel.offsetHeight);
    resizer.setAttribute("aria-valuemax", maxHeight());
  }).observe(panel);

  // --- Scrolling -------------------------------------------------------------

  let position = Number(localStorage.getItem(SCROLL_KEY)) || 0;
  // The position to go back to. Cards load bit by bit, so it can take a few draws to get there.
  let goal = null;
  let scrollTimer;

  function saveScroll() {
    clearTimeout(scrollTimer);
    scrollTimer = null;
    localStorage.setItem(SCROLL_KEY, position);
  }

  function scrollToStart() {
    goal = null;
    grid.scrollLeft = 0;
  }

  grid.addEventListener("scroll", () => {
    if (goal !== null || !isOpen || !visible || grid.hidden) return;
    position = Math.round(grid.scrollLeft);
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(saveScroll, 500);
  });
  // The page may go before the timer ends.
  window.addEventListener("pagehide", () => {
    if (scrollTimer) saveScroll();
  });
  // Do not pull the cards back once the user moves them.
  for (const type of ["wheel", "pointerdown", "keydown"]) {
    grid.addEventListener(type, () => (goal = null), { passive: true });
  }

  // --- Resizing --------------------------------------------------------------

  // The same limit as in content.css, which also applies when the window gets smaller.
  const maxHeight = () => Math.max(MIN_HEIGHT, window.innerHeight - 64);

  // Without a height, it is the usual one.
  function setHeight(height) {
    if (height) panel.style.setProperty("--tsi-panel-size", `${Math.min(maxHeight(), Math.max(MIN_HEIGHT, height))}px`);
    else panel.style.removeProperty("--tsi-panel-size");
  }

  function resize(height) {
    setHeight(height);
    if (height) localStorage.setItem(HEIGHT_KEY, panel.offsetHeight);
    else localStorage.removeItem(HEIGHT_KEY);
  }

  const savedHeight = Number(localStorage.getItem(HEIGHT_KEY));
  if (savedHeight) panel.style.setProperty("--tsi-panel-size", `${Math.max(MIN_HEIGHT, savedHeight)}px`);

  resizer.title = "Drag to resize. Double-click to reset";
  resizer.tabIndex = 0;
  resizer.setAttribute("role", "separator");
  resizer.setAttribute("aria-orientation", "horizontal");
  resizer.setAttribute("aria-label", "Resize panel");
  resizer.setAttribute("aria-valuemin", MIN_HEIGHT);

  let drag; // { y, height, moved } while dragging
  resizer.addEventListener("pointerdown", (event) => {
    if (event.button) return;
    resizer.setPointerCapture(event.pointerId);
    drag = { y: event.clientY, height: panel.offsetHeight, moved: false };
  });
  resizer.addEventListener("pointermove", ({ clientY }) => {
    if (!drag || (!drag.moved && clientY === drag.y)) return;
    drag.moved = true;
    setHeight(drag.height + drag.y - clientY);
  });
  resizer.addEventListener("lostpointercapture", () => {
    if (drag?.moved) resize(panel.offsetHeight);
    drag = null;
  });
  resizer.addEventListener("dblclick", () => resize());
  resizer.addEventListener("keydown", (event) => {
    const step = { ArrowUp: 24, ArrowDown: -24 }[event.key];
    if (!step) return;
    event.preventDefault(); // or the page scrolls
    resize(panel.offsetHeight + step);
  });

  // Called on every render, since the site changes page without loading a new one.
  function place() {
    const show = !/^\/(cart|checkout)\b/.test(location.pathname);
    if (show === visible) return;
    visible = show;
    if (show) {
      Cart.load(isOpen);
      loadOrders();
    }
    draw();
  }

  function setOpen(open) {
    isOpen = open;
    if (!open) kept.clear();
    localStorage.setItem(OPEN_KEY, open ? "open" : "closed");
    Cart.load(open);
    if (open && showsOrders()) Orders.load(ORDERS_OPEN_MS);
    draw();
  }

  let redraw;

  function draw() {
    settings.show();

    const { count, total } = Cart.get();
    const wanted = Watchlists.all().filter((card) => !orderOf(card));
    const root = document.documentElement;
    if (!visible) {
      delete root.dataset.tsiPanel;
      return panel.remove();
    }
    if (isOpen && root.dataset.tsiPanel !== "open") goal = position;
    root.dataset.tsiPanel = isOpen ? "open" : "closed";
    if (!panel.isConnected) document.body.append(panel);

    // Open, the filters and the cart link say the same.
    summary.replaceChildren(...(isOpen ? [] : drawSummary(wanted, count, total)));
    summary.setAttribute("aria-label", `${wanted.length} watched to buy, ${count} in cart, ${USD.format(total)}`);
    summary.setAttribute("aria-expanded", String(isOpen));
    checkout.hidden = !isOpen || !count;
    checkout.textContent = `View cart · ${USD.format(total)}`;
    const expected = Orders.onTheWay().length;
    coming.hidden = isOpen || !expected;
    coming.textContent = `On the way ${expected}`;
    if (!isOpen) return;

    const view = getView();
    const sortBy = view.sorts[view.filter];
    const slots = currentSlots();
    const counts = countCards(slots);
    for (const node of filters) {
      node.setAttribute("aria-pressed", String(node.dataset.filter === view.filter));
      node.lastElementChild.textContent = counts[node.dataset.filter] || "";
    }
    drawPicker(view, slots);
    choices.hidden = view.filter === "ordered";
    sellers.show();
    condition.show();
    sort.value = sortBy;
    direction.hidden = sortBy === "newest" || sortBy === "seller";
    direction.textContent = view.descending ? "↓" : "↑";
    direction.title = view.descending ? "Highest first" : "Lowest first";
    direction.setAttribute("aria-label", direction.title);

    // Drawing the cards again would close the list of choices.
    clearTimeout(redraw);
    if (grid.querySelector("select:open")) {
      redraw = setTimeout(draw, 500);
      return;
    }

    const focused = grid.contains(document.activeElement) && document.activeElement.dataset.key;
    const x = goal ?? grid.scrollLeft;
    observer.disconnect();
    grid.classList.toggle("tsi-panel__cards--large", Boolean(view.show.picture && view.show.large));
    if (view.filter === "ordered") drawOrders(view.show);
    else drawCards(withKept(slots), view, sortBy);
    // Setting the position stops a scroll that is under way, so only do it if it was lost.
    if (Math.abs(grid.scrollLeft - x) > 1) grid.scrollLeft = x;
    if (grid.scrollLeft >= x - 1) goal = null;
    if (focused) focusKey(focused);
  }

  const focusKey = (key) => grid.querySelector(`[data-key="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });

  // The watchlist that is shown, or undefined for all of them. The one that was picked may be gone.
  const pickedList = () => Watchlists.lists().find(({ id }) => id === getView().list);

  // Which watchlist to show, in place of the text of the Watching button while that is on. There is nothing to
  // pick from until there are two.
  function drawPicker(view, slots) {
    const lists = Watchlists.lists();
    picker.hidden = view.filter !== "watching" || lists.length < 2;
    const wanted = new Set(slots.filter(isWanted).map(({ id }) => id));
    const cards = Watchlists.all().filter(({ id }) => wanted.has(id));
    const count = (list) => cards.filter(({ lists }) => lists.includes(list)).length;
    const options = [["", `All lists (${cards.length})`], ...lists.map(({ id, name }) => [id, `${name} (${count(id)})`])];
    // Changing the options would close the menu while it is open.
    const isSame = options.length === picker.length && options.every(([id, text], i) => picker[i].value === id && picker[i].text === text);
    if (!isSame) picker.replaceChildren(...options.map(([id, text]) => new Option(text, id)));
    picker.value = pickedList()?.id ?? "";
  }

  // What the panel says while it is closed.
  function drawSummary(wanted, count, total) {
    const cards = wanted.length ? drawThumbnails(wanted) : el("span", "tsi-panel__watched", "0");
    if (!wanted.length) cards.insertAdjacentHTML("afterbegin", iconSvg("heart"));
    const cart = el("span", "", count ? `Cart ${count} · ${USD.format(total)}` : "");
    cart.title = count ? CART_TOTAL : "";
    return [cards, cart];
  }

  // How many cards each filter has. Watched cards that were ordered are not counted, so it is what is left to buy.
  function countCards(slots) {
    return {
      all: slots.filter(isWanted).length,
      watching: slots.filter((slot) => isListed(slot) && isWanted(slot)).length,
      cart: slots.filter(({ item }) => item).length,
      ordered: Orders.recent().reduce((sum, { items }) => sum + items.length, 0),
    };
  }

  // Those that do not fit are cut off.
  function drawThumbnails(cards) {
    return el("span", "tsi-panel__thumbnails", ...cards.slice(0, 60).map(({ id }) => cardImage(id, "", 200)));
  }

  // --- Which cards -----------------------------------------------------------

  // The order that has a watched card, unless the user wants another.
  function orderOf(card) {
    const order = Orders.find(card.id);
    return order?.number === card.again ? undefined : order;
  }

  const isWanted = ({ bought }) => !bought;

  // { key, id, name, item?, copies?, sku?, bought?, before? }. A watched card that is in the cart only has the
  // cart's columns. bought: the item of an order, with the order. before: the order, if the user wants another.
  function currentSlots() {
    const items = (Cart.get().groups ?? []).flatMap((group) => group.items);
    const inCart = items.map((item) => ({ key: `item ${item.id}`, id: item.productId, name: item.name, item }));
    const slots = Watchlists.all().flatMap((card) => {
      const { id, name, copies } = card;
      const same = inCart.filter((slot) => slot.id === id);
      if (same.length) return same;
      const order = orderOf(card);
      const bought = order && { ...order.items.find((item) => item.id === id), order };
      return [{ key: `watch ${id}`, id, name, copies, bought, before: order ? undefined : Orders.find(id) }];
    });
    return [...slots, ...inCart.filter((slot) => !Watchlists.get(slot.id))];
  }

  // Also the cards that only stay so that it can be undone.
  function withKept(current) {
    const slots = [...current];
    for (const { index, ...slot } of kept.values()) {
      if (!slots.some(({ id }) => id === slot.id)) slots.splice(index, 0, { ...slot, key: `kept ${slot.id}` });
    }
    return slots;
  }

  // Whether the card is in the watchlist that is shown.
  function isListed({ id }) {
    const card = Watchlists.get(id);
    const list = pickedList();
    return Boolean(card && (!list || card.lists.includes(list.id)));
  }

  function keep({ id, name, copies, sku, item, bought, paid }) {
    if (!id || paid) return; // a gift card, or a card that stays anyway
    const index = withKept(currentSlots()).findIndex((slot) => slot.id === id);
    const saved = item ? { copies: [{ sku: item.sku, sellerKey: item.sellerKey }], sku: item.sku } : { copies, sku, bought };
    kept.set(id, { id, name, index, ...saved, card: Watchlists.get(id) ?? kept.get(id)?.card });
  }

  function getOffers({ id, item, copies, sku = item?.sku }) {
    return Cards.getOffers({ id, sku, copies });
  }

  function lowestCost(slot) {
    const first = getOffers(slot).listings?.[0];
    return first && Cards.costOf(first);
  }

  const compare = {
    price: (slot) => (slot.item ?? slot.bought)?.price ?? lowestCost(slot),
    market: ({ id }) => Cards.get(id).details?.marketPrice,
    year: ({ id }) => Cards.releaseYear(Cards.get(id).details),
  };

  function sorted(slots, by, descending) {
    if (!compare[by]) return slots;
    const known = slots.map((slot) => ({ slot, value: slot.id ? compare[by](slot) : null }));
    // Unknown values go last either way.
    return known
      .sort((a, b) => (a.value == null) - (b.value == null) || (descending ? b.value - a.value : a.value - b.value) || 0)
      .map(({ slot }) => slot);
  }

  // --- Drawing the cards -----------------------------------------------------

  const observer = new IntersectionObserver(
    (entries) => {
      const before = seen.size;
      for (const { isIntersecting, target } of entries) if (isIntersecting) seen.add(target.dataset.card);
      if (seen.size > before) draw();
    },
    { rootMargin: "0px 200px" }
  );

  function drawCards(all, view, sortBy) {
    const { status, count, groups, problem } = Cart.get();
    const matches = { all: () => true, watching: isListed, cart: ({ item }) => item }[view.filter];
    const slots = sorted(all.filter((slot) => matches(slot) || kept.has(slot.id)), sortBy, view.descending);

    if (status === "error") note.replaceChildren("Could not load your cart. ", button("Try again", "", () => Cart.load()));
    else if (problem) note.replaceChildren(problem);
    else if (count && !groups) note.replaceChildren("Loading…");
    else note.replaceChildren();

    if (view.filter === "cart") drawEmpty(slots, "cart", "Your cart is empty");
    else if (view.filter === "watching" && pickedList()) drawEmpty(slots, "heart", `No cards in ${pickedList().name}`);
    else drawEmpty(slots, "heart", "Watch a card to see it here");
    const drawAll = (some) => some.map((slot) => drawCard(slot, view.show));
    const drawGroup = (some, text) =>
      some.length ? [drawHeading(some.length, text, el("span", "", some.length)), ...drawAll(some)] : [];

    // Cards that were ordered come last, whatever the sort.
    const wanted = slots.filter(isWanted);
    const ordered = drawGroup(slots.filter(({ bought }) => bought), "Ordered");
    if (sortBy !== "seller") {
      return grid.replaceChildren(...(ordered.length ? drawGroup(wanted, "To buy") : drawAll(wanted)), ...ordered);
    }

    // Side by side by seller, under a heading. Then the cards that are not in the cart.
    const nodes = [];
    for (const group of groups ?? []) {
      const mine = wanted.filter(({ item }) => item && group.items.includes(item));
      if (mine.length) nodes.push(drawHeading(mine.length, ...drawSeller(group)), ...drawAll(mine));
    }
    grid.replaceChildren(...nodes, ...drawGroup(wanted.filter(({ item }) => !item), "Not in cart"), ...ordered);
  }

  // An icon and a line of text in place of the cards, if there are none and nothing else to say.
  function drawEmpty(slots, icon, ...text) {
    empty.hidden = Boolean(slots.length || note.hasChildNodes());
    grid.hidden = !slots.length;
    if (empty.hidden) return;
    empty.innerHTML = iconSvg(icon);
    empty.append(el("span", "", ...text));
  }

  // The cards of each order side by side under its heading, newest first.
  function drawOrders(show) {
    const orders = Orders.recent();
    const status = Orders.status();
    const unread = Orders.unread();
    const page = (text) => link(text, Orders.PAGE);
    if (status === "error") {
      const retry = button("Try again", "", () => Orders.load(0));
      note.replaceChildren(`Could not load your orders (${Orders.problem()}). `, retry, " · ", page("Order history"));
    } else if (status === "signed out" && orders.length) note.replaceChildren(page("Sign in"), " to update your orders.");
    else if (status === "loading" && !orders.length) note.replaceChildren("Loading…");
    else if (unread.length) {
      const what = unread.length === 1 ? "1 order is" : `${unread.length} orders are`;
      note.replaceChildren(`${what} not shown (no ${[...new Set(unread)].join(", ")} found). `, page("Order history"));
    } else note.replaceChildren();
    drawEmpty(orders, "cart", ...(status === "signed out" ? [page("Sign in"), " to see your orders"] : ["No recent orders"]));

    grid.replaceChildren(
      ...orders.flatMap((order) => [
        drawOrderHeading(order),
        ...order.items.map((item, i) =>
          drawCard({ key: `order ${order.number} ${i}`, id: item.id, name: item.name, paid: { ...item, order } }, show)
        ),
      ])
    );
  }

  function drawHeading(columns, ...content) {
    const node = el("div", `tsi-panel__seller${columns > 1 ? " tsi-panel__seller--wide" : ""}`, el("div", "", ...content));
    node.style.gridColumn = `span ${columns}`;
    return node;
  }

  function drawSeller({ key, name, subtotal, shipping }) {
    const parts = [el("b", "", USD.format(subtotal + shipping))];
    if (shipping) parts.push(el("span", "", `${USD.format(shipping)} shipping`));
    return [name ?? sellerName(key), ...(key ? [star(key, "heading")] : []), ...parts];
  }

  const sellerLink = (name, key) => link(name, `/sellers/${encodeURIComponent(name).replaceAll("%20", "-")}/${key}`);

  function sellerName(key) {
    const name = Sellers.get(key).info?.name;
    return name ? sellerLink(name, key) : "…";
  }

  function star(key, place) {
    const isFavorite = Marks.get(key) === "favorite";
    const label = isFavorite ? "Remove seller from favorites" : "Favorite seller";
    return action("star", `${place} ${key}`, label, () => Marks.toggle(key, "favorite"), isFavorite);
  }

  function action(icon, key, label, run, pressed) {
    const node = setIcon(iconButton(icon, run), label, pressed);
    node.dataset.key = `${icon} ${key}`; // keeps the focus when the panel is redrawn
    return node;
  }

  // Each field is one row of the grid, so that it lines up across the cards.
  function drawCard(slot, show) {
    const { key, id, name } = slot;
    const isSeen = seen.has(key);
    const rows = [];
    if (show.picture) {
      const image = id ? link(cardImage(id, "", show.large ? 400 : 200), `/product/${id}`, "tsi-card__image") : el("div", "tsi-card__image");
      image.tabIndex = -1; // the name goes to the same place
      image.setAttribute("aria-hidden", "true");
      rows.push(image);
    }
    const label = id ? link(name, `/product/${id}`) : el("span", "", name);
    label.title = name; // a long name is cut off
    rows.push(el("div", "tsi-card__name", label, ...(id ? [drawHeart(slot), drawInfo(slot)] : [])));

    const needsDetails = show.set || show.year || show.rarity || show.market || show.trend;
    const { status, details, versions } = (isSeen && id && needsDetails && Cards.get(id)) || {};
    const facts = [show.set && details?.setName, show.year && Cards.releaseYear(details), show.rarity && details?.rarityName];
    if (show.set || show.year || show.rarity) rows.push(el("div", "tsi-card__facts", facts.filter(Boolean).join(" · ")));
    if (show.market) rows.push(drawMarket(status, versions, show.trend));
    if (show.trend) rows.push(versions?.some(({ points }) => points.length) ? priceChart(versions) : el("div", ""));
    rows.push(el("div", "tsi-card__offers", ...drawOffers(slot, show, isSeen)));

    const node = el("section", "tsi-card", ...rows);
    node.style.gridRow = `2 / span ${rows.length}`;
    node.dataset.card = key;
    if (!isSeen) observer.observe(node);
    return node;
  }

  function drawHeart(slot) {
    const { key, id, name } = slot;
    const open = () => {
      const beforeRemove = () => isOpen && keep(slot);
      WatchMenu.open(node, { id, name, was: kept.get(id)?.card, beforeRemove, refocus: () => focusKey(node.dataset.key) });
      draw();
    };
    const node = action("heart", key, WatchMenu.label(id, name), open, Boolean(Watchlists.get(id)));
    return node;
  }

  const drawInfo = ({ key, id, name }) => action("info", key, `About ${name}`, () => About.open(id, name));

  // The market price of each version, with the colour it has in the chart.
  function drawMarket(status, versions, hasChart) {
    const known = versions?.filter(({ points }) => points.length) ?? [];
    if (!known.length) return el("div", "tsi-card__facts", status === "ready" ? "No market price" : "");
    const rows = known.map((version) => {
      const swatch = hasChart ? [el("i", `tsi-swatch tsi-line-${versions.indexOf(version) % 8}`)] : [];
      const label = known.length > 1 ? version.name : "Market";
      return el("div", "", el("span", "", ...swatch, label), USD.format(version.points.at(-1).price));
    });
    return el("div", "tsi-card__market", ...rows);
  }

  // --- Offers ----------------------------------------------------------------

  // The copy in the cart comes first, then what else could be bought.
  function drawOffers(slot, show, isSeen) {
    const { bought, before, paid } = slot;
    if (paid) return [el("div", `tsi-bought tsi-bought--${progressOf(paid.order)[0]}`, ...drawPaid(paid, show))];
    if (bought) return [drawBought(slot, show)];
    return [...(before ? [drawBefore(slot)] : []), ...drawConditionPicker(slot), ...drawToBuy(slot, show, isSeen)];
  }

  // The least condition for this card. Not for a card in the cart, whose offers are for the same version.
  function drawConditionPicker({ key, id, name, item, sku }) {
    if (!id || item || sku) return [];
    const { select, show } = cardConditionSelect(() => CardConditions.own(id), (condition) => CardConditions.set(id, condition));
    show();
    select.classList.add("tsi-card__condition");
    select.setAttribute("aria-label", `Condition of ${name}`);
    select.title = "Condition for this card";
    select.dataset.key = `condition ${key}`; // keeps the focus when the panel is redrawn
    return [select];
  }

  // Says that the card was ordered before, when the user wants another.
  function drawBefore({ id, name, before }) {
    const undo = action("remove", `another ${id}`, `Do not buy another ${name}`, () => buyAnother(id));
    return el("div", "tsi-offer__seller tsi-card__before", el("span", "", `Already ordered ${DAY.format(before.date)}`), undo);
  }

  function buyAnother(id, order) {
    Watchlists.buyAnother(id, order);
    draw();
  }

  function drawToBuy(slot, show, isSeen) {
    const { id, item } = slot;
    const rows = item ? [drawItem(slot, show)] : [];
    const { copies = [] } = slot;
    const wanted = Math.max(show.more ? 3 : 1, copies.length); // every saved copy is shown
    if (!id || !isSeen || rows.length >= wanted) return rows;

    const { status, listings } = getOffers(slot);
    const usable = (listings ?? []).filter(
      (listing) => !item || (listing.sellerKey !== item.sellerKey && listing.quantity >= item.quantity && listing.listingType !== "custom")
    );
    const costs = new Map(usable.map((listing) => [listing, Cards.costOf(listing, item?.quantity, item)]));
    // The cart may have changed since they were loaded. Saved copies stay first.
    const isCopy = (listing) => copies.some((copy) => Cards.isCopy(listing, copy));
    usable.sort((a, b) => isCopy(b) - isCopy(a) || costs.get(a) - costs.get(b));
    rows.push(...usable.slice(0, wanted - rows.length).map((listing) => drawListing(slot, listing, costs.get(listing), show)));
    if (!rows.length) rows.push(el("div", "tsi-card__facts", { loading: "…", error: "Could not load" }[status] ?? "No offers"));
    return rows;
  }

  const priceOf = ({ quantity, price }) => `${quantity > 1 ? `${quantity} × ` : ""}${USD.format(price)}`;

  function drawItem(slot, show) {
    const { item, name } = slot;
    const remove = button("In cart", "tsi-offer__button tsi-offer__button--on", async () => {
      keep(slot);
      if (!(await Cart.remove(item))) kept.delete(slot.id);
    });
    remove.title = "Remove from cart";
    remove.setAttribute("aria-label", `Remove ${name} from cart`);
    remove.disabled = Cart.isChanging(item.id);
    remove.dataset.key = `buy ${slot.id}`;
    const isStore = item.group !== "gift" && item.group !== "direct";
    const seller = isStore ? [sellerName(item.sellerKey), star(item.sellerKey, slot.key)] : [item.group === "direct" ? "TCGplayer Direct" : ""];
    return drawOffer(priceOf(item), remove, seller, item.condition, show);
  }

  // Where an order is: [how it looks, what it says].
  function progressOf(order) {
    const { date, due } = order;
    if (Orders.isCanceled(order)) return ["canceled", "Canceled"];
    if (Orders.hasArrived(order)) return ["arrived", "Arrived"];
    if (!Orders.isExpected(order)) return ["old", `Ordered ${DAY.format(date)}`];
    if (!due) return ["coming", "On the way"];
    return Date.now() < due + DAY_MS ? ["coming", `Due ${DAY.format(due)}`] : ["late", `Was due ${DAY.format(due)}`];
  }

  // text: from progressOf.
  function drawStatus(order, text, className) {
    const node = el("div", className, text);
    node.title = [`Ordered ${DAY.format(order.date)}`, `${USD.format(order.total)} in total`, order.status].filter(Boolean).join(" · ");
    return node;
  }

  // Marks the order as arrived. Nothing if it is too late for that. key: keeps the focus when the panel is redrawn.
  function drawMark(order, key) {
    if (!Orders.isExpected(order)) return [];
    const arrived = Orders.hasArrived(order);
    const toggle = () => {
      Orders.toggleArrived(order);
      draw();
    };
    // A check mark before it arrives would look as if it had.
    const mark = arrived ? iconButton("check", toggle) : button("Arrived?", "tsi-bought__mark", toggle);
    setIcon(mark, arrived ? "Order arrived. Click to undo" : "Arrived? Mark order as arrived", arrived);
    mark.dataset.key = `check ${key}`;
    return [mark];
  }

  // Nothing if there is no need to track it. what: the card or the order, for screen readers.
  function drawTrack(order, what, className) {
    if (!order.track || Orders.hasArrived(order)) return [];
    const node = externalLink("Track", order.track, className);
    node.setAttribute("aria-label", `Track ${what}`);
    return [node];
  }

  const orderSeller = ({ seller, sellerUrl }) => (sellerUrl ? link(seller, sellerUrl) : seller);

  // Above the cards of an order: all that is the same for each of them.
  function drawOrderHeading(order) {
    const { number, date, total, items } = order;
    const [look, status] = progressOf(order);
    const summary = look === "old" ? `${USD.format(total)} total` : `Ordered ${DAY.format(date)} · ${USD.format(total)}`;
    const text = el(
      "div",
      "tsi-order__text",
      drawStatus(order, status, "tsi-order__status"),
      el("div", "tsi-order__seller", orderSeller(order)),
      el("div", "tsi-offer__seller", summary),
      el("div", "tsi-offer__seller", `#${number}`)
    );
    const name = `order ${number}`;
    const actions = el("div", "tsi-order__actions", ...drawMark(order, name), ...drawTrack(order, name));
    const node = el("div", `tsi-order tsi-bought tsi-bought--${look}`, text, actions);
    node.style.gridColumn = `span ${items.length}`;
    return node;
  }

  // What was paid, and the condition. between: goes between the two.
  const drawPaid = (bought, show, ...between) => [
    // Looks like the market price above it, to compare.
    el("div", "tsi-bought__paid", el("span", "", "Paid"), el("b", "", priceOf(bought))),
    ...between,
    ...drawCondition(bought.condition, show),
  ];

  // For a watched card that was ordered: where its order is, what was paid, and what can be done next.
  function drawBought({ key, id, name, bought }, show) {
    const { order } = bought;
    const [look, status] = progressOf(order);
    const line = (text) => el("div", "tsi-offer__seller", text);
    const progress = drawStatus(order, status, "tsi-bought__progress");
    progress.append(...drawMark(order, key));
    const seller = show.seller ? [line(orderSeller(order))] : [];
    const node = el("div", `tsi-bought tsi-bought--${look}`, progress, ...drawPaid(bought, show, ...seller));

    if (look !== "old") node.append(line(`Ordered ${DAY.format(order.date)}`));
    const actions = drawTrack(order, name, "tsi-offer__button");
    if (Watchlists.get(id)) {
      const another = button("Buy another", "tsi-offer__button", () => buyAnother(id, order));
      another.setAttribute("aria-label", `Buy another ${name}`);
      another.dataset.key = `remove another ${id}`; // the same as its undo, which takes its place
      actions.push(another);
    }
    if (actions.length) node.append(el("div", "tsi-bought__actions", ...actions));
    return node;
  }

  function drawListing(slot, listing, cost, show) {
    const { id, name, item } = slot;
    const key = `add ${listing.listingId}`;
    // The site makes the cart. Listings with their own photos should be looked at first.
    const canAdd = Cart.exists() && listing.listingType !== "custom";
    const text = item ? "Swap" : canAdd ? "Add" : "View";
    const buy = button(text, "tsi-offer__button", async () => {
      if (!canAdd) return (location.href = `/product/${id}`);
      // Adds first, so that the card is not lost if the listing is gone.
      if ((await Cart.add(listing, name, item?.quantity)) && item) Cart.remove(item);
    });
    buy.disabled = Cart.isChanging(key) || Boolean(item && Cart.isChanging(item.id));
    buy.setAttribute("aria-label", `${text} ${name} from ${listing.sellerName}`);
    buy.dataset.key = item ? key : `buy ${id} ${listing.sellerKey}`;
    const condition = [listing.condition, listing.printing !== "Normal" && listing.printing].filter(Boolean).join(" ");
    const price = item && !cost ? "Same price" : Cart.get().count ? signed(cost) : USD.format(cost);
    const seller = [sellerLink(listing.sellerName, listing.sellerKey), star(listing.sellerKey, slot.key)];
    return drawOffer(price, buy, seller, condition, show);
  }

  // Always shown if it is worse than usual.
  const drawCondition = (condition, show) =>
    condition && (show.condition || !/^(Near Mint|Unopened)/.test(condition)) ? [el("div", "tsi-offer__seller", condition)] : [];

  function drawOffer(price, buy, seller, condition, show) {
    const node = el("div", "tsi-offer", el("b", "", price), buy);
    node.title = condition;
    if (show.seller) node.append(el("div", "tsi-offer__seller", ...seller));
    node.append(...drawCondition(condition, show));
    return node;
  }

  // --- Keeping up to date ----------------------------------------------------

  onChange(() => draw());
  const reload = () => {
    if (visible && !document.hidden) Cart.load(isOpen);
  };
  document.addEventListener("tsi-cart-changed", reload); // from request.js
  // The user may have changed the cart, ordered or signed in in another tab, or come back from signing in.
  document.addEventListener("visibilitychange", () => {
    reload();
    if (visible && !document.hidden) loadOrders();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && isOpen && panel.contains(document.activeElement)) setOpen(false);
  });

  return { ready, place, draw };
})();
