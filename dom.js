// Shared helpers for building the added elements.
const USD = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const MONTH = new Intl.DateTimeFormat("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
const DAY = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });
const DAY_MS = 24 * 60 * 60 * 1000;

// The id in the address of a card's page, or NaN.
const productId = (path) => Number(/\/product\/(\d+)/.exec(path)?.[1]);

function el(tag, className, ...children) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children);
  return node;
}

function button(text, className, onClick) {
  const node = el("button", className, text);
  node.type = "button";
  node.addEventListener("click", onClick);
  return node;
}

function link(content, href, className) {
  const node = el("a", className, content);
  node.href = href;
  return node;
}

// Opens in a new tab.
const externalLink = (content, href, className) => Object.assign(link(content, href, className), { target: "_blank", rel: "noreferrer" });

// The site's picture of a card. It has them in 200, 400 and 1000 pixels, among others.
function cardImage(id, alt, size) {
  const node = el("img", "");
  node.src = `https://tcgplayer-cdn.tcgplayer.com/product/${id}_in_${size}x${size}.jpg`;
  node.alt = alt;
  return node;
}

const ICONS = {
  heart:
    "M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54z",
  star: "M12 2.5l2.9 6.2 6.8.8-5 4.6 1.3 6.7-6-3.3-6 3.3 1.3-6.7-5-4.6 6.8-.8z",
  block:
    "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zM4 12a8 8 0 0 1 12.9-6.3L5.7 16.9A7.9 7.9 0 0 1 4 12zm8 8a7.9 7.9 0 0 1-4.9-1.7L18.3 7.1A8 8 0 0 1 12 20z",
  gear:
    "M19.4 13a7.6 7.6 0 0 0 0-2l2.1-1.6a.5.5 0 0 0 .1-.7l-2-3.4a.5.5 0 0 0-.6-.2l-2.5 1a7.3 7.3 0 0 0-1.7-1l-.4-2.7a.5.5 0 0 0-.5-.4h-4a.5.5 0 0 0-.5.4L9 5.1a7.7 7.7 0 0 0-1.7 1l-2.5-1a.5.5 0 0 0-.6.2l-2 3.4a.5.5 0 0 0 .1.7L4.6 11a7.6 7.6 0 0 0 0 2l-2.1 1.6a.5.5 0 0 0-.1.7l2 3.4c.1.2.4.3.6.2l2.5-1a7.3 7.3 0 0 0 1.7 1l.4 2.7c0 .2.2.4.5.4h4c.3 0 .5-.2.5-.4l.4-2.7a7.7 7.7 0 0 0 1.7-1l2.5 1c.2.1.5 0 .6-.2l2-3.4a.5.5 0 0 0-.1-.7zM12 8.5a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7z",
  cart:
    "M7 18a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM1 2v2h2l3.6 7.6-1.4 2.4C4.5 15.4 5.5 17 7 17h12v-2H7.4a.2.2 0 0 1-.2-.3L8.1 13h7.5c.7 0 1.4-.4 1.7-1L20.9 5.5A1 1 0 0 0 20 4H5.2L4.3 2zM17 18a2 2 0 1 0 0 4 2 2 0 0 0 0-4z",
  check: "M9 16.2L4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4z",
  info: "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 2a8 8 0 1 1 0 16 8 8 0 0 1 0-16zM11 7v2h2V7zM11 11v6h2v-6z",
  up: "M12 7.6l7 7-1.4 1.4-5.6-5.6L6.4 16 5 14.6z",
  down: "M12 16.4l-7-7L6.4 8l5.6 5.6L17.6 8 19 9.4z",
  remove: "M5 6.4L6.4 5 12 10.6 17.6 5 19 6.4 13.4 12 19 17.6 17.6 19 12 13.4 6.4 19 5 17.6 10.6 12z",
};

const iconSvg = (icon) =>
  `<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[icon]}"/></svg>`;

// A button that is only an icon. Hearts and stars are outlined until pressed.
function iconButton(icon, onClick) {
  const node = button("", `tsi-icon tsi-icon--${icon}`, onClick);
  node.innerHTML = iconSvg(icon);
  return node;
}

// Only writes changes, since a change on the page leads to another render.
function setIcon(node, label, pressed) {
  if (node.title !== label) {
    node.title = label;
    node.setAttribute("aria-label", label);
  }
  if (pressed !== undefined && node.getAttribute("aria-pressed") !== String(pressed)) {
    node.setAttribute("aria-pressed", String(pressed));
  }
  return node;
}

// Such as "+$1.84", or "−$0.30" when a listing makes shipping free.
const signed = (amount) => `${amount < 0 ? "−" : "+"}${USD.format(Math.abs(amount))}`;

function dropdown(options, onPick) {
  const select = el("select", "", ...Object.entries(options).map(([value, text]) => new Option(text, value)));
  select.addEventListener("change", () => onPick(select.value));
  return select;
}

// Picks which sellers to include. filters: Filters or PageFilters. show() brings it up to date.
function sellerSelect(filters) {
  const options = { anyone: "Anyone", minimums: "My minimums", favorites: "Favorites" };
  const select = dropdown(options, (sellers) => filters.set({ sellers }));
  select.name = "sellers";
  const show = () => {
    select.value = filters.get().sellers;
    select.options[2].disabled = select.value !== "favorites" && !Marks.keys("favorite").length;
  };
  return { select, show };
}

const CONDITION_TEXTS = Object.fromEntries(Object.entries(MIN_CONDITIONS).map(([value, { text }]) => [value, text]));

// Picks the least condition for all cards that do not have their own. show() brings it up to date.
function defaultConditionSelect() {
  const select = dropdown(CONDITION_TEXTS, (condition) => Filters.set({ condition }));
  select.name = "condition";
  return { select, show: () => (select.value = Filters.get().condition) };
}

// Picks the least condition for one card. get: its own, or "" for the default. show() brings it up to date.
function cardConditionSelect(get, onPick) {
  const select = dropdown({ "": "", ...CONDITION_TEXTS }, onPick);
  select.name = "condition";
  const show = () => {
    const condition = Filters.get().condition;
    select.options[0].text = `Default (${MIN_CONDITIONS[condition].short})`;
    select.value = get();
    select.classList.toggle("tsi-differs", Boolean(select.value) && select.value !== condition);
  };
  return { select, show };
}

// Closes a dialog on a click outside it. Both ends count, so that selecting text does not.
function closeOnBackdrop(dialog) {
  let startedOutside = false;
  const isOutside = ({ target, clientX: x, clientY: y }) => {
    const box = dialog.getBoundingClientRect();
    return target === dialog && (x < box.left || x > box.right || y < box.top || y > box.bottom);
  };
  dialog.addEventListener("pointerdown", (event) => (startedOutside = isOutside(event)));
  dialog.addEventListener("click", (event) => {
    if (startedOutside && isOutside(event)) dialog.close();
  });
}

// get: whether it is checked. show() brings it up to date.
function checkbox(text, name, get, onPick) {
  const input = el("input", "");
  Object.assign(input, { type: "checkbox", name });
  input.addEventListener("change", () => onPick(input.checked));
  return { node: el("label", "tsi-checkbox", input, text), show: () => (input.checked = Boolean(get())) };
}

// A number that sellers must reach. show() brings it up to date.
function minimumInput(filters, name, step) {
  const input = el("input", "");
  Object.assign(input, { type: "number", min: "0", step, placeholder: "Any", name });

  // Each change searches again, so wait for a pause in typing.
  let timer;
  const save = () => {
    clearTimeout(timer);
    const value = Math.max(0, Number(input.value) || 0);
    if (value !== filters.get()[name]) filters.set({ [name]: value });
  };
  input.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(save, 500);
  });
  input.addEventListener("change", save);

  const show = () => {
    if (document.activeElement !== input) input.value = filters.get()[name] || "";
  };
  return { input, show };
}
