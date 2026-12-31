// What the user has chosen. Shared by every card and every open tab, except for PageFilters.

// One saved value. normalize turns what was saved, or undefined, into the value to use.
// oldKey: where part of it used to be saved, if anywhere. normalize gets that too when the value is first loaded.
function stored(key, normalize, oldKey) {
  let value = normalize();
  let onChange = () => {};

  const ready = chrome.storage.local.get(oldKey ? [key, oldKey] : key).then((all) => {
    value = normalize(all[key], all[oldKey]);
  });

  // Fires in every tab, including the one that made the change.
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || !changes[key]) return;
    value = normalize(changes[key].newValue);
    onChange();
  });

  return {
    ready,
    get: () => value,
    set(next) {
      value = next; // at once, so quick changes build on each other
      chrome.storage.local.set({ [key]: next });
    },
    onChange: (fn) => (onChange = fn),
  };
}

const CONDITIONS = ["Near Mint", "Lightly Played", "Moderately Played", "Heavily Played", "Damaged"]; // best first
const best = (count) => ["Unopened", ...CONDITIONS.slice(0, count)]; // Unopened is for sealed products

// The least condition to show. names: the site's names for it and all better ones, or null for any.
const MIN_CONDITIONS = {
  mint: { text: "Near Mint", short: "NM", names: best(1) },
  light: { text: "Lightly Played or better", short: "LP+", names: best(2) },
  moderate: { text: "Moderately Played or better", short: "MP+", names: best(3) },
  heavy: { text: "Heavily Played or better", short: "HP+", names: best(4) },
  any: { text: "Any", short: "Any", names: null },
};

// Which listings to show, by default.
const Filters = (() => {
  // sellers: "anyone", "minimums" (sellers who meet minSales, minYears and verified, and favorites) or "favorites".
  // condition: one of MIN_CONDITIONS, for cards without their own.
  const DEFAULTS = { sellers: "anyone", condition: "mint", minSales: 0, minYears: 0, verified: false, inCart: false, hideOtherVersions: false };
  const normalize = (saved = {}, panel) => {
    const { favorites, ...others } = saved; // from before "sellers"
    const sellers = favorites ? "favorites" : others.minSales || others.minYears ? "minimums" : "anyone";
    const condition = panel?.condition ?? DEFAULTS.condition; // used to be a setting of the panel
    return { ...DEFAULTS, sellers, condition, ...others, inCart: false }; // only a page can turn this on
  };
  const { ready, get, set, onChange } = stored("filters", normalize, "panel");

  return {
    DEFAULTS,
    ready,
    get,
    set(patch) {
      PageFilters.forget(Object.keys(patch));
      set({ ...get(), ...patch });
    },
    onChange,
  };
})();

// The least condition for cards that have their own, by card id. The others follow the default.
const CardConditions = (() => {
  const { ready, get, set, onChange } = stored("cardConditions", (saved) => saved ?? {});

  return {
    ready,
    own: (id) => get()[id] ?? "", // "" if it follows the default
    get: (id) => get()[id] ?? Filters.get().condition,
    set(id, condition) {
      const { [id]: old, ...others } = get();
      set(condition ? { ...others, [id]: condition } : others);
    },
    onChange,
  };
})();

// The filters for the listings on this card's page: the defaults, and what was changed on the page.
// Those changes last until another card is opened in this tab, except for the condition, which is saved for the card.
const PageFilters = (() => {
  const KEY = "tsi-page-filters";
  let page = JSON.parse(sessionStorage.getItem(KEY)) ?? { id: null, changes: {} };
  let merged = {}; // { defaults, page, own, filters }
  let onChange = () => {};

  function save(next) {
    page = next;
    sessionStorage.setItem(KEY, JSON.stringify(page));
  }

  // The same object until something changes.
  function get() {
    const id = /^\/product\/(\d+)/.exec(location.pathname)?.[1];
    if (id && page.id !== id) save({ id, changes: {} });
    const defaults = Filters.get();
    const own = CardConditions.own(id);
    if (merged.defaults !== defaults || merged.page !== page || merged.own !== own) {
      merged = { defaults, page, own, filters: { ...defaults, ...(own && { condition: own }), ...page.changes } };
    }
    return merged.filters;
  }

  function set(patch) {
    get(); // for this card
    save({ ...page, changes: { ...page.changes, ...patch } });
    onChange();
  }

  // For defaults that were changed just now in this tab, which should show on its page.
  function forget(names) {
    const changes = Object.fromEntries(Object.entries(page.changes).filter(([name]) => !names.includes(name)));
    save({ ...page, changes });
  }

  // Saves the condition for this card. "" to follow the default.
  function setCondition(condition) {
    get(); // for this card
    forget(["condition"]);
    if (CardConditions.own(page.id) === condition) onChange(); // only the page's own change is gone
    else CardConditions.set(page.id, condition);
  }

  return {
    get,
    set,
    setCondition,
    // As in CardConditions.own, or "any" if the filters were cleared.
    ownCondition: () => (get(), page.changes.condition ?? CardConditions.own(page.id)),
    // Any condition is only for now: what was saved for the card stays.
    clear: () => set({ ...Filters.DEFAULTS, condition: "any" }),
    active: () => get().sellers !== "anyone" || get().condition !== "any" || get().inCart || get().hideOtherVersions,
    forget,
    onChange: (fn) => (onChange = fn),
  };
})();

// Sellers marked as "favorite" or "blocked", by seller key.
const Marks = (() => {
  const { ready, get, set, onChange } = stored("marks", (saved) => saved ?? {});
  let showBlocked = false; // only for this page, until it is reloaded

  return {
    ready,
    get: (key) => get()[key],
    keys: (mark) => Object.keys(get()).filter((key) => get()[key] === mark),
    // Marking a seller the same way twice removes the mark.
    toggle(key, mark) {
      const { [key]: old, ...others } = get();
      set(old === mark ? others : { ...others, [key]: mark });
    },
    showBlocked: () => showBlocked,
    toggleBlocked: () => (showBlocked = !showBlocked),
    onChange,
  };
})();

// Whether to hide the button of the site's chat assistant.
const HideChat = stored("hideChat", (saved) => Boolean(saved));
