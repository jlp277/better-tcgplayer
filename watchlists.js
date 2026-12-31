// The cards the user watches, and the lists they are in.
const Watchlists = (() => {
  const DEFAULT = "default"; // the id of the list that is always there
  const MAX_NAME = 40;

  // lists: { id, name }, the default one first.
  // cards: { id, name, added, lists, copies, again? }, newest first. lists has the ids of one or more lists.
  // again: the number of the order after which the user wants to buy another.
  // copies: { sku, sellerKey }, the sellers' copies that were saved.
  const saved = stored("watchlists", (value) => value ?? { lists: [{ id: DEFAULT, name: "Watchlist" }], cards: [] });
  const save = (patch) => saved.set({ ...saved.get(), ...patch });
  const lists = () => saved.get().lists;
  const cards = () => saved.get().cards;

  const ready = saved.ready.then(async () => {
    if (cards().length) return;
    const { watchlists, compare } = await chrome.storage.local.get(["watchlists", "compare"]);
    if (!watchlists && compare?.length) save({ cards: fromLikes(compare) });
  });

  // Cards used to be liked: { id, name, copy? }, newest first, with one for each copy.
  function fromLikes(likes) {
    const now = Date.now();
    return [...Map.groupBy(likes, ({ id }) => id)].map(([id, same], i) => ({
      id,
      name: same[0].name,
      added: now - i,
      lists: [DEFAULT],
      copies: same.flatMap(({ copy }) => copy ?? []),
    }));
  }

  // --- Cards -----------------------------------------------------------------

  const get = (id) => cards().find((card) => card.id === id);

  // Adds or replaces a card. One that was removed goes back to its old place.
  const put = (card) => save({ cards: [card, ...cards().filter(({ id }) => id !== card.id)].sort((a, b) => b.added - a.added) });

  const add = (id, name, copies = [], again) => put({ id, name, added: Date.now(), lists: [DEFAULT], copies, again });
  const remove = (id) => save({ cards: cards().filter((card) => card.id !== id) });

  const isSame = (a, b) => a.sku === b.sku && a.sellerKey === b.sellerKey;
  const hasCopy = (id, copy) => Boolean(get(id)?.copies.some((other) => isSame(other, copy)));

  // Saving a copy also watches the card. Removing it does not undo that.
  // order: the one that has the card already, if any. Saving a copy then means that the user wants another.
  function toggleCopy(id, name, copy, order) {
    const card = get(id);
    if (!card) return add(id, name, [copy], order?.number);
    const others = card.copies.filter((other) => !isSame(other, copy));
    if (others.length < card.copies.length) put({ ...card, copies: others });
    else put({ ...card, copies: [...others, copy], again: order?.number ?? card.again });
  }

  // order: the one that has the card already, or undefined to not buy another after all.
  function buyAnother(id, order) {
    const card = get(id);
    if (card) put({ ...card, again: order?.number });
  }

  // --- Lists -----------------------------------------------------------------

  // Why a list cannot have this name, or "". id: the list that is renamed, if any.
  function problem(name, id) {
    if (!name.trim()) return "Enter a name";
    const isTaken = lists().some((list) => list.id !== id && list.name.toLowerCase() === name.trim().toLowerCase());
    return isTaken ? "You already have a list with this name" : "";
  }

  // Returns the id of the new list.
  function create(name) {
    const id = crypto.randomUUID();
    save({ lists: [...lists(), { id, name: name.trim() }] });
    return id;
  }

  const rename = (id, name) => save({ lists: lists().map((list) => (list.id === id ? { ...list, name: name.trim() } : list)) });

  // Cards that were in no other list go to the default one.
  function removeList(id) {
    if (id === DEFAULT) return;
    const without = (card) => {
      const others = card.lists.filter((list) => list !== id);
      return { ...card, lists: others.length ? others : [DEFAULT] };
    };
    save({ lists: lists().filter((list) => list.id !== id), cards: cards().map(without) });
  }

  // by: -1 for up, 1 for down. The default list stays first.
  function move(id, by) {
    const next = [...lists()];
    const from = next.findIndex((list) => list.id === id);
    const to = from + by;
    if (from < 1 || to < 1 || to >= next.length) return;
    [next[from], next[to]] = [next[to], next[from]];
    save({ lists: next });
  }

  return {
    DEFAULT,
    MAX_NAME,
    ready,
    lists,
    all: cards,
    get,
    put,
    add,
    remove,
    hasCopy,
    toggleCopy,
    buyAnother,
    problem,
    create,
    rename,
    removeList,
    move,
    onChange: saved.onChange,
  };
})();
