// The settings that apply everywhere, in tabs: which listings to include and what each card in the panel shows, the
// watchlists, and the rest. fields: the checkboxes for what each card shows. show() brings the dialog up to date if it is open.
function settingsDialog(fields) {
  const sellers = sellerSelect(Filters);
  const condition = defaultConditionSelect();
  const sales = minimumInput(Filters, "minSales", "1");
  const years = minimumInput(Filters, "minYears", "any");
  const verified = checkbox("Verified stores only", "verified", () => Filters.get().verified, (on) => Filters.set({ verified: on }));
  verified.node.title = "Certified Hobby Shops";
  const versions = checkbox("Hide other versions", "hideOtherVersions", () => Filters.get().hideOtherVersions, (on) => Filters.set({ hideOtherVersions: on }));
  const chat = checkbox("Hide chat assistant", "hideChat", HideChat.get, HideChat.set);

  const lists = watchlistEditor();

  const row = (text, control) => el("label", "tsi-settings__row", text, control);
  const minimums = el("div", "", row("Min sales", sales.input), row("Min years", years.input), verified.node);
  const tabs = tabbed({
    preferences: [
      "Preferences",
      row("Sellers", sellers.select),
      minimums,
      row("Condition", condition.select),
      versions.node,
      el("h3", "", "Show on cards"),
      el("div", "tsi-settings__fields", ...fields.map(({ node }) => node)),
    ],
    watchlists: ["Watchlists", lists.node],
    other: ["Other", chat.node],
  });
  const title = el("h2", "", "Settings");
  title.id = "tsi-settings-title";
  const close = setIcon(iconButton("remove", () => dialog.close()), "Close");
  const dialog = el(
    "dialog",
    "tsi-settings tsi-settings--tabbed",
    el("div", "tsi-settings__head", title, close),
    tabs.list,
    ...tabs.panels
  );
  dialog.setAttribute("aria-labelledby", title.id);
  closeOnBackdrop(dialog);

  function show() {
    for (const control of [sellers, condition, sales, years, verified, versions, chat, lists, ...fields]) control.show();
    minimums.hidden = Filters.get().sellers !== "minimums";
  }

  // tab: the one to show, or undefined for the one that was shown last.
  function open(tab) {
    show();
    if (tab) tabs.pick(tab);
    if (!dialog.isConnected) document.body.append(dialog);
    if (!dialog.open) dialog.showModal();
  }

  return { open, show: () => dialog.open && show() };
}

// Shows one of several panels at a time. tabs: { id: [label, ...content] }. Starts with the first one.
function tabbed(tabs) {
  const list = el("div", "tsi-tabs");
  list.setAttribute("role", "tablist");
  const items = Object.entries(tabs).map(([id, [label, ...content]]) => {
    const tab = button(label, "tsi-tabs__tab", () => pick(id));
    const panel = el("div", "", ...content);
    tab.id = `tsi-tab-${id}`;
    panel.id = `tsi-tab-panel-${id}`;
    tab.setAttribute("role", "tab");
    tab.setAttribute("aria-controls", panel.id);
    panel.setAttribute("role", "tabpanel");
    panel.setAttribute("aria-labelledby", tab.id);
    return { id, tab, panel };
  });
  list.append(...items.map(({ tab }) => tab));

  function pick(id) {
    for (const { id: other, tab, panel } of items) {
      const isPicked = other === id;
      tab.setAttribute("aria-selected", String(isPicked));
      tab.tabIndex = isPicked ? 0 : -1; // the arrow keys go to the others
      panel.hidden = !isPicked;
    }
  }

  list.addEventListener("keydown", (event) => {
    const from = items.findIndex(({ tab }) => tab === event.target);
    const last = items.length - 1;
    const to = { ArrowLeft: from ? from - 1 : last, ArrowRight: from < last ? from + 1 : 0, Home: 0, End: last }[event.key];
    if (from < 0 || to === undefined) return;
    event.preventDefault();
    pick(items[to].id);
    items[to].tab.focus();
  });

  pick(items[0].id);
  return { list, panels: items.map(({ panel }) => panel), pick };
}
