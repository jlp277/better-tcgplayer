(() => {
  // --- Rendering -----------------------------------------------------------

  // The site is a Vue app that reuses listing elements between pages, so every
  // render derives everything from what the listing shows now.
  function render() {
    placeDarkToggle();
    Panel.place();
    renderHearts();
    Printings.render();
    const results = document.querySelector(".product-details__listings-results");
    if (!results) return;
    renderMore(results);

    const card = { id: productId(location.pathname), name: pageName() };
    for (const item of results.querySelectorAll(".listing-item")) {
      const link = item.querySelector("a.seller-info__name");
      const key = link?.getAttribute("href")?.match(/\/sellers\/[^/]+\/([^/?#]+)/)?.[1];
      if (key) {
        renderBadge(link, Sellers.get(key));
        renderMarks(item, link, key);
      }
      renderPrice(item, key, renderVersion(item), card);
    }

    renderFilters();
    renderStatus();
  }

  // --- Endless list ----------------------------------------------------------

  const more = el("div", "tsi-more");
  more.setAttribute("role", "status");
  const retry = button(
    "Try again",
    "tcg-button tcg-button--md tcg-standard-button tcg-standard-button--alternate",
    Search.loadMore
  );

  function renderMore(results) {
    if (results.nextElementSibling !== more) results.after(more);
    const text = { loading: "Loading more listings…", error: "Could not load more listings." }[Search.more()] ?? "";
    if (more.dataset.text !== text) {
      more.dataset.text = text;
      more.replaceChildren(text, ...(Search.more() === "error" ? [retry] : []));
    }
    // Reloaded: let the list have its own height again.
    if (results.querySelector(".listing-item, [data-testid^=listings-]")) results.style.minHeight = "";
    loadMoreIfNear();
  }

  // Load ahead, so that the next listings are usually there before you reach them.
  function loadMoreIfNear() {
    if (Search.more() !== "ready" || !document.documentElement.hasAttribute("data-tsi-scroll")) return;
    const isNear = more.getBoundingClientRect().top < window.innerHeight + 1000;
    if (isNear && more.previousElementSibling?.querySelector(".listing-item")) Search.loadMore();
  }

  document.addEventListener("scroll", loadMoreIfNear, { passive: true, capture: true });

  // The site empties its list while it reloads. Keep the height, and so the scroll position.
  document.addEventListener("tsi-reload", () => {
    const results = more.previousElementSibling;
    if (results) results.style.minHeight = `${results.offsetHeight}px`;
  });

  let scheduled = false;
  let panelChanged = false;

  function scheduleRender() {
    if (scheduled) return;
    scheduled = true;
    setTimeout(() => {
      scheduled = false;
      if (panelChanged) Panel.draw();
      panelChanged = false;
      render();
    }, 50);
  }

  // Cards load one by one, so draw the panel once for several changes.
  function schedulePanel() {
    panelChanged = true;
    scheduleRender();
  }

  // Only write changes: new text would trigger another render.
  function update(node, props) {
    for (const [name, value] of Object.entries(props)) if (node[name] !== value) node[name] = value;
  }

  // Shows a line of our own text, or removes it when there is no text.
  function renderLine(host, className, text, title, place) {
    let line = host.querySelector(`.${className}`);
    if (!text) {
      line?.remove();
      return;
    }
    if (!line) {
      line = el("div", className);
      place(line);
    }
    update(line, { textContent: text, title });
    return line;
  }

  // Warn when the title of a listing with photos does not fit the card on this page.
  function renderVersion(item) {
    const title = item.querySelector(".listing-item__listing-data__listo__title > div");
    const condition = item.querySelector(".listing-item__condition")?.textContent;
    const version = otherVersion(title?.firstChild?.textContent, condition);
    const text = version && `Check version: title says ${version}`;
    renderLine(item, "tsi-version", text, "", (line) => title.after(line));
    return version;
  }

  // Favorite and block buttons beside the seller's name. A seller blocked here is
  // only faded, so it can be undone, and is left out the next time listings load.
  function renderMarks(item, link, key) {
    let marks = item.querySelector(".tsi-marks");
    if (!marks) {
      const toggle = (mark) => () => {
        Marks.toggle(marks.dataset.key, mark);
        render();
      };
      marks = el("span", "tsi-marks", iconButton("star", toggle("favorite")), iconButton("block", toggle("blocked")));
    }
    if (link.nextElementSibling !== marks) link.after(marks);
    if (marks.dataset.key !== key) marks.dataset.key = key;

    const mark = Marks.get(key) ?? "";
    if (item.dataset.tsiMark !== mark) item.dataset.tsiMark = mark;
    const name = link.textContent.trim();
    const [star, block] = marks.children;
    setIcon(star, mark === "favorite" ? `Remove ${name} from favorites` : `Favorite ${name}`, mark === "favorite");
    setIcon(block, mark === "blocked" ? `Unblock ${name}` : `Block ${name}`, mark === "blocked");
  }

  // --- Hearts ----------------------------------------------------------------

  // On search results, and beside the name on a card's own page.
  function renderHearts() {
    for (const card of document.querySelectorAll(".search-result .product-card, .search-result .list-view-product-card")) {
      const id = productId(card.querySelector('a[href*="/product/"]')?.getAttribute("href"));
      const name = card.querySelector(".product-card__title, .product-info__title")?.textContent.trim();
      renderHeart(card, id, name);
      renderInfo(card, id, name);
      renderOrdered(card, id, (line) => card.append(line));
    }
    const title = document.querySelector(".product-details__header h1");
    if (!title) return;
    const id = productId(location.pathname);
    const name = pageName();
    renderHeart(title, id, name);
    renderInfo(title, id, name);
    renderOrdered(title.parentElement, id, (line) => title.after(line));
  }

  // So that the same card is not bought twice by accident.
  function renderOrdered(host, id, place) {
    const order = Orders.find(id);
    renderLine(host, "tsi-ordered", order ? "Ordered" : "", order ? DAY.format(order.date) : "", place);
  }

  // The name of the card on this page. The heading also has its set, so prefer the "All versions" link.
  function pageName() {
    const link = document.querySelector(".product-details__all-versions__link a");
    const name = link && new URL(link.href).searchParams.get("productName");
    return name || document.querySelector(".product-details__header h1")?.textContent.trim();
  }

  // The site reuses its elements for other cards, so the heart looks up its card when clicked.
  function renderHeart(host, id, name, copy) {
    let heart = host.querySelector(":scope > .tsi-icon--heart");
    if (!id || !name) return heart?.remove();
    if (!heart) {
      heart = iconButton("heart", () => watch(heart));
      host.append(heart);
    }
    heart.card = { id, name, copy };
    if (copy) {
      const isSaved = Watchlists.hasCopy(id, copy);
      return setIcon(heart, isSaved ? "Stop watching this seller's copy" : "Watch this seller's copy", isSaved);
    }
    setIcon(heart, WatchMenu.label(id, name), Boolean(Watchlists.get(id)));
  }

  // On a listing, the heart is for that seller's copy. The lists are only asked for if the card is new.
  function watch(heart) {
    const { id, name, copy } = heart.card;
    const isNew = !Watchlists.get(id);
    if (copy) Watchlists.toggleCopy(id, name, copy, Orders.find(id));
    if (!copy || isNew) WatchMenu.open(heart, { id, name });
  }

  // Opens more about the card. Not on each listing, since those are all for the card on this page.
  function renderInfo(host, id, name) {
    let info = host.querySelector(":scope > .tsi-icon--info");
    if (!id || !name) return info?.remove();
    if (!info) {
      info = iconButton("info", () => About.open(info.card.id, info.card.name));
      host.append(info);
    }
    info.card = { id, name };
    setIcon(info, `About ${name}`);
  }

  // --- Prices ----------------------------------------------------------------

  // What the page does not show about a listing, by sku and seller. Does not change.
  const hidden = new Map();

  function getHidden(sku, key) {
    const id = `${sku}-${key}`;
    if (!hidden.has(id)) {
      const onReply = (event) => hidden.set(id, JSON.parse(event.detail));
      document.addEventListener("tsi-listing-reply", onReply, { once: true });
      document.dispatchEvent(new CustomEvent("tsi-listing", { detail: id })); // to page-list.js, which replies at once
      document.removeEventListener("tsi-listing-reply", onReply);
    }
    return hidden.get(id);
  }

  const MIN_DIFFERENCE = 0.5; // dollars from the market price that are worth a mention

  // What the listing adds to the cart, and how its price compares to the market.
  function renderPrice(item, key, version, card) {
    const price = item.querySelector(".listing-item__listing-data__info__price");
    const shipping = item.querySelector(".listing-item__listing-data__info__shipping-message");
    const cart = item.querySelector('[id^="btnAddToCart_"], [data-testid^="AddToCart_"]');
    if (!price || !shipping) return;

    const dollars = (text) => Number(text?.replaceAll(",", ""));
    const amount = dollars(/^\s*\$([\d,.]+)/.exec(price.textContent)?.[1]) || 0; // 0 if it could not be read
    const fee = dollars(/\+\s*\$([\d,.]+)/.exec(shipping.textContent)?.[1] ?? "0");
    const feeDepends = !fee && /orders over|available via/i.test(shipping.textContent);
    const sku = Number(/AddToCart_(\d+)/.exec(cart?.id || cart?.dataset.testid)?.[1]);
    const buttons = item.querySelector(".add-to-cart__wrapped");
    if (buttons && sku && key) renderHeart(buttons, card.id, card.name, { sku, sellerKey: key });

    const cost = amount && Cart.cost({ price: amount, shipping: feeDepends ? null : fee, ...getHidden(sku, key) });
    const isEmpty = !Cart.get().count;
    let total = "";
    if (cost && !(isEmpty && cost === amount)) total = isEmpty ? `${USD.format(cost)} total` : `${signed(cost)} to your order`;

    // The market price is for this card, so it says nothing about another version.
    const market = amount && sku && !version ? Market.get(sku) : null;
    const difference = market ? amount - market : 0;
    let comparison = "";
    if (Math.abs(difference) >= MIN_DIFFERENCE) {
      comparison = `${USD.format(Math.abs(difference))} ${difference > 0 ? "over" : "under"} market`;
    }
    const place = (node) => shipping.parentElement.append(node);
    renderLine(item, "tsi-cost", total, "", place);
    const line = renderLine(item, "tsi-market", comparison, "Without shipping", place);
    line?.classList.toggle("tsi-market--under", difference < 0);
  }

  function renderBadge(link, seller) {
    const host = link.closest(".seller-info") || link.parentElement;
    let text = "Loading seller info…";
    let title = "";
    if (seller.status === "error") text = "Seller info unavailable";
    if (seller.status === "ready") {
      const { location, memberSince } = seller.info;
      const onPlatform = Sellers.years(seller.info);
      // Round down so the label never claims more than the filter sees.
      const years = onPlatform === null ? "" : `${(Math.floor(onPlatform * 10) / 10).toFixed(1)} yrs`;
      text = [location || "Location unknown", years].filter(Boolean).join(" · ");
      title = memberSince && `Member since ${memberSince}`;
    }
    renderLine(host, "tsi-badge", text, title, (line) => host.append(line));
  }

  let filterBar;
  const controls = []; // functions that show the current filters

  function renderFilters() {
    const toolbar = document.querySelector(".product-details__listings-toolbar");
    if (!toolbar) return;
    filterBar ??= createFilters();
    if (filterBar.parentElement !== toolbar) toolbar.insertBefore(filterBar, toolbar.children[1] ?? null);
    showFilters(); // another card's page has its own
  }

  let shownFilters;

  function showFilters() {
    if (!filterBar || shownFilters === PageFilters.get()) return;
    shownFilters = PageFilters.get();
    controls.forEach((show) => show());
  }

  function createFilters() {
    return el(
      "div",
      "tsi-filters",
      createSelect("Sellers", sellerSelect(PageFilters)),
      createSelect("Condition", cardConditionSelect(PageFilters.ownCondition, PageFilters.setCondition)), // saved for this card
      createInput("Min Sales", "minSales", "1"),
      createInput("Min Years", "minYears", "any"),
      createVerified(),
      createToggle("Seller in Cart", "inCart"),
      createToggle("Hide Other Versions", "hideOtherVersions")
    );
  }

  function createSelect(text, { select, show }) {
    controls.push(show);
    return el("label", "", el("span", "tcg-input-field__label", text), select);
  }

  // Only shown while the minimums are in use.
  function createInput(text, name, step) {
    const { input, show } = minimumInput(PageFilters, name, step);
    const label = el("label", "", el("span", "tcg-input-field__label", text), input);
    controls.push(() => {
      label.hidden = PageFilters.get().sellers !== "minimums";
      show();
    });
    return label;
  }

  // Also one of the minimums.
  function createVerified() {
    const node = createToggle("Verified Store", "verified");
    node.title = "Certified Hobby Shops";
    controls.push(() => (node.hidden = PageFilters.get().sellers !== "minimums"));
    return node;
  }

  function createToggle(text, name) {
    const node = button(text, "", () => PageFilters.set({ [name]: !PageFilters.get()[name] }));
    node.name = name;
    controls.push(() => {
      const on = PageFilters.get()[name];
      node.className = `tcg-button tcg-button--md tcg-standard-button tcg-standard-button--${on ? "border" : "alternate"}`;
      node.setAttribute("aria-pressed", String(on));
    });
    return node;
  }

  // Choosing the current sort order again makes the site reload its listings.
  function reloadListings() {
    const toolbar = document.querySelector(".product-details__listings-toolbar");
    if (!toolbar) return;
    const sort = toolbar.querySelector("[role=option].is-selected");
    if (sort) sort.click();
    else location.reload();
  }

  // Tabs in the background catch up when they are next looked at.
  let reloadWhenVisible = false;

  function onFiltersChanged() {
    showFilters();
    // A default that this page does not use can change without any effect on it.
    if (JSON.stringify(PageFilters.get()) === JSON.stringify(Search.filters())) return;
    if (document.hidden) reloadWhenVisible = true;
    else reloadListings();
  }

  document.addEventListener("visibilitychange", () => {
    if (document.hidden || !reloadWhenVisible) return;
    reloadWhenVisible = false;
    reloadListings();
  });

  // When nothing matches, the site offers to clear its filters. Clear ours too.
  document.addEventListener(
    "click",
    (event) => {
      const clicked = event.target.closest?.(".product-details__listings button");
      if (clicked?.textContent.trim() === "Clear Filters" && PageFilters.active()) PageFilters.clear();
    },
    true
  );

  const status = el("div", "tsi-status top-listing-price");
  status.setAttribute("role", "status");

  const blockedToggle = button("", "tsi-blocked top-listing-price", () => {
    Marks.toggleBlocked();
    scheduleRender();
    reloadListings();
  });

  // Under the "60 Listings" heading.
  function renderStatus() {
    const heading = document.querySelector(
      ".product-details__listings-toolbar > .product-details__listings-toolbar-total"
    );
    if (heading && status.parentElement !== heading) heading.append(status, blockedToggle);
    update(status, { textContent: Search.status() });

    const blocked = Marks.keys("blocked").length;
    const text = `${Marks.showBlocked() ? "Hide" : "Show"} blocked sellers (${blocked})`;
    update(blockedToggle, { textContent: text, hidden: !blocked });
  }

  // --- Dark mode button ------------------------------------------------------

  const MOON = "M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z";
  const SUN =
    "M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10zM11 1h2v3h-2zM11 20h2v3h-2zM1 11h3v2H1zM20 11h3v2h-3z" +
    "M3.5 4.9l1.4-1.4L7 5.6 5.6 7zM17 18.4l1.4-1.4 2.1 2.1-1.4 1.4zM3.5 19.1L5.6 17 7 18.4l-2.1 2.1zM17 5.6l2.1-2.1 1.4 1.4L18.4 7z";
  let darkToggle;

  function placeDarkToggle() {
    const cart = document.querySelector("a[data-aid=header-cart]");
    if (!cart) return;
    darkToggle ??= createDarkToggle();
    if (cart.previousElementSibling !== darkToggle) cart.before(darkToggle);

    const title = Dark.isOn() ? "Light mode" : "Dark mode";
    if (darkToggle.title === title) return;
    darkToggle.title = title;
    darkToggle.setAttribute("aria-label", title);
    darkToggle.querySelector("path").setAttribute("d", Dark.isOn() ? SUN : MOON);
  }

  function createDarkToggle() {
    const node = button(
      "",
      "tcg-button tcg-button--md tcg-standard-button tcg-standard-button--flat tsi-dark-toggle",
      Dark.toggle
    );
    node.innerHTML =
      '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path/></svg>';
    return node;
  }

  // --- Chat assistant -------------------------------------------------------

  // The site's help links open the same chat, so only its closed state, the button, is hidden.
  let isChatOpen = false;

  function showChat() {
    document.documentElement.toggleAttribute("data-tsi-hide-chat", HideChat.get() && !isChatOpen);
  }

  window.addEventListener("message", ({ origin, data }) => {
    if (origin !== "https://solve-widget.forethought.ai") return;
    if (data?.event === "forethoughtWidgetOpened") isChatOpen = true;
    else if (data?.event === "forethoughtWidgetClosed") isChatOpen = false;
    else return;
    showChat();
  });

  // --- Startup -------------------------------------------------------------

  async function start() {
    await Promise.all([Filters.ready, CardConditions.ready, Marks.ready, Watchlists.ready, Orders.ready, Panel.ready, HideChat.ready]);
    showChat();
    PageFilters.onChange(onFiltersChanged);
    // The panel's offers follow these too.
    for (const { onChange } of [Filters, CardConditions]) {
      onChange(() => {
        onFiltersChanged();
        schedulePanel();
      });
    }
    Search.onStatus(scheduleRender);
    Sellers.onChange(scheduleRender);
    Market.onChange(scheduleRender);
    Marks.onChange(() => {
      controls.forEach((show) => show()); // Favorites can only be picked once there are some
      schedulePanel();
    });
    Dark.onChange(scheduleRender);
    HideChat.onChange(() => {
      showChat();
      schedulePanel(); // the settings can be open in another tab
    });
    Watchlists.onChange(() => {
      schedulePanel();
      WatchMenu.update();
    });
    Cards.onChange(() => {
      schedulePanel();
      About.update();
    });
    Orders.onChange(schedulePanel);
    Cart.onChange(schedulePanel);
    Panel.draw();

    // Our own panel redraws often, and nothing in it or the settings needs a render.
    const isOnPage = ({ target }) => !target.closest(".tsi-panel, .tsi-settings");
    new MutationObserver((records) => records.some(isOnPage) && scheduleRender()).observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["href"],
    });
    scheduleRender();
  }

  start();
})();
