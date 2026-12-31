// Shows one node for each watchlist, and keeps the nodes, so that typing and focus are not lost.
function listRows(container, create) {
  const rows = new Map(); // list id -> { node, show }
  return () => {
    const lists = Watchlists.lists();
    for (const id of rows.keys()) if (!lists.some((list) => list.id === id)) rows.delete(id);
    const nodes = lists.map((list, i) => {
      if (!rows.has(list.id)) rows.set(list.id, create(list.id));
      rows.get(list.id).show(list, i);
      return rows.get(list.id).node;
    });
    if (nodes.length === container.children.length && nodes.every((node, i) => node === container.children[i])) return;
    const focused = container.contains(document.activeElement) && document.activeElement;
    container.replaceChildren(...nodes);
    if (focused) focused.focus();
  };
}

// The field for the name of a watchlist. id: the list, unless it is a new one.
function listNameInput(label, id) {
  const input = el("input", "");
  Object.assign(input, { type: "text", maxLength: Watchlists.MAX_NAME, autocomplete: "off" });
  input.setAttribute("aria-label", label);
  input.addEventListener("input", () => {
    input.setCustomValidity(input.value.trim() ? Watchlists.problem(input.value, id) : "");
    if (!input.checkValidity()) input.reportValidity();
  });
  return input;
}

// onCreate gets the id of the new list.
function newListForm(onCreate) {
  const input = listNameInput("Name of the new list");
  input.placeholder = "New list";
  const submit = el("button", "tsi-offer__button", "Create");
  const form = el("form", "tsi-lists__new", input, submit);
  form.noValidate = true; // or an error that was shown would stop the submit event
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    input.setCustomValidity(Watchlists.problem(input.value));
    if (!input.reportValidity()) return;
    const id = Watchlists.create(input.value);
    input.value = "";
    onCreate(id);
  });
  return form;
}

// The menu under a card's heart: which watchlists the card is in.
const WatchMenu = (() => {
  const MARGIN = 8; // to the edges of the window

  let shown; // { id, name, card, anchor, box, beforeRemove, refocus }. card: how it was when last watched
  let closed = {}; // { id, time } of the last time it closed

  const title = el("h2", "");
  const rows = el("div", "tsi-watch__lists");
  const stop = button("Stop watching", "tsi-watch__stop", () => {
    change([]);
    menu.hidePopover();
  });
  const form = newListForm((id) => toggle(id, true));
  const menu = el("div", "tsi-settings tsi-watch", title, rows, form, stop);
  menu.popover = "auto";
  menu.tabIndex = -1;
  menu.setAttribute("role", "dialog");

  const showRows = listRows(rows, (id) => {
    const isIn = () => Watchlists.get(shown.id)?.lists.includes(id);
    const row = checkbox("", "watchlist", isIn, (on) => toggle(id, on));
    const name = el("span", "");
    row.node.append(name);
    return {
      node: row.node,
      show(list) {
        row.show();
        name.textContent = list.name;
      },
    };
  });

  function toggle(listId, on) {
    const others = (Watchlists.get(shown.id)?.lists ?? []).filter((id) => id !== listId);
    change(on ? [...others, listId] : others);
  }

  // A card in no list is not watched. It keeps its copies and its place if a list is picked again.
  function change(lists) {
    shown.beforeRemove?.();
    shown.card = Watchlists.get(shown.id) ?? shown.card;
    if (lists.length) Watchlists.put({ ...shown.card, lists });
    else Watchlists.remove(shown.id);
    update();
  }

  // Opens the menu for a card. Watches the card first if needed.
  // was: how to watch it, if it was unwatched just now. beforeRemove: called before its lists change.
  // refocus: gives the focus back to the heart if it was drawn again since.
  function open(anchor, { id, name, was, beforeRemove, refocus }) {
    // A click on the heart while the menu is open has closed it already.
    if (closed.id === id && performance.now() - closed.time < 100) return;
    if (!Watchlists.get(id)) was ? Watchlists.put(was) : Watchlists.add(id, name);
    shown = { id, name, card: Watchlists.get(id), anchor, box: anchor.getBoundingClientRect(), beforeRemove, refocus };
    if (!menu.isConnected) document.body.append(menu);
    if (!menu.matches(":popover-open")) menu.showPopover();
    update();
    menu.focus({ preventScroll: true });
  }

  // Brings the menu up to date with the watchlists.
  function update() {
    if (!shown) return;
    const isWatched = Boolean(Watchlists.get(shown.id));
    title.textContent = isWatched ? "Watching" : "Not watching";
    menu.setAttribute("aria-label", `Watchlists for ${shown.name}`);
    stop.hidden = !isWatched;
    showRows();
    place();
  }

  // Under the heart, or above it if there is no room.
  function place() {
    const { left, top, bottom } = shown.box;
    const { offsetWidth: width, offsetHeight: height } = menu;
    const below = bottom + 4;
    const y = below + height + MARGIN <= window.innerHeight ? below : top - 4 - height;
    const clamp = (value, max) => Math.max(MARGIN, Math.min(value, max - MARGIN));
    menu.style.left = `${clamp(left, document.documentElement.clientWidth - width)}px`;
    menu.style.top = `${clamp(y, window.innerHeight - height)}px`;
  }

  menu.addEventListener("beforetoggle", ({ newState }) => {
    if (newState === "closed" && shown) closed = { id: shown.id, time: performance.now() };
  });
  menu.addEventListener("toggle", ({ newState }) => {
    if (newState !== "closed" || !shown || menu.matches(":popover-open")) return;
    const { anchor, refocus } = shown;
    shown = undefined;
    // The browser cannot give the focus back to a heart that is gone.
    if (document.activeElement === document.body && !anchor.isConnected) refocus?.();
  });
  // It would no longer be beside the heart.
  const close = () => shown && menu.hidePopover();
  document.addEventListener("scroll", close, { passive: true });
  window.addEventListener("resize", close);

  // What a card's heart says.
  const label = (id, name) => (Watchlists.get(id) ? `Watching ${name}. Change its lists` : `Watch ${name}`);

  return { open, update, label };
})();

// The part of the settings that changes the watchlists. show() brings it up to date.
function watchlistEditor() {
  const rows = el("div", "");
  const show = listRows(rows, (id) => {
    const input = listNameInput("Name of the list", id);
    const current = () => Watchlists.lists().find((list) => list.id === id)?.name ?? "";
    input.addEventListener("change", () => {
      if (!Watchlists.problem(input.value, id)) Watchlists.rename(id, input.value);
      input.value = current();
      input.setCustomValidity("");
    });
    const move = (by) => () => {
      Watchlists.move(id, by);
      show();
    };
    const up = iconButton("up", move(-1));
    const down = iconButton("down", move(1));
    const remove = iconButton("remove", () => {
      if (!confirmRemove(id, current())) return;
      Watchlists.removeList(id);
      show();
    });
    const isDefault = id === Watchlists.DEFAULT;
    const count = el("span", "tsi-lists__count");
    const extra = isDefault ? el("span", "", "Default") : el("div", "tsi-lists__actions", up, down, remove);
    const node = el("div", "tsi-lists__row", input, extra, count);
    return {
      node,
      show({ name }, i) {
        if (document.activeElement !== input) input.value = name;
        const cards = cardsIn(id).length;
        count.textContent = cards;
        count.title = cards === 1 ? "1 card" : `${cards} cards`;
        const last = Watchlists.lists().length - 1;
        up.hidden = down.hidden = last < 2; // the default list stays first, so there is nothing to reorder
        up.disabled = i <= 1;
        down.disabled = i === last;
        setIcon(up, `Move ${name} up`);
        setIcon(down, `Move ${name} down`);
        setIcon(remove, `Delete ${name}`);
      },
    };
  });
  return { node: el("div", "tsi-lists", rows, newListForm(() => show())), show };
}

const cardsIn = (id) => Watchlists.all().filter(({ lists }) => lists.includes(id));

function confirmRemove(id, name) {
  const cards = cardsIn(id);
  if (!cards.length) return true;
  const only = cards.filter(({ lists }) => lists.length === 1).length;
  const target = Watchlists.lists()[0].name;
  const moved = only ? `Cards that are in no other list (${only}) move to "${target}".` : "Its cards are all in other lists too.";
  return confirm(`Delete "${name}"? ${moved}`);
}
