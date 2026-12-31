// The versions of the card on this page: its printings, then the same card in other sets.
const Printings = (() => {
  const strip = el("div", "tsi-printings");
  let shown = "";

  function render() {
    const header = document.querySelector(".product-details__header");
    const id = productId(location.pathname);
    if (!header || !id) return strip.remove();
    // The site's "All versions" link has the names that its search uses.
    const site = new URL(header.querySelector(".product-details__all-versions__link a")?.href ?? location.href).searchParams;
    const name = site.get("productName");
    const line = site.get("productLineName");
    const printings = (Cards.get(id).versions ?? []).map(({ name, points }) => ({ id, label: name, price: points.at(-1)?.price }));
    const reprints = (name && line && Cards.getReprints(id, name, line)) || [];
    const all = [...printings, ...reprints.map(({ id, name, set, year, price }) => ({ id, name, label: set, year, price }))];
    if (all.length < 2) return strip.remove();

    if (strip.parentElement !== header) header.append(strip);
    const now = JSON.stringify(all);
    if (now === shown) return; // a change on the page leads to another render
    shown = now;
    strip.replaceChildren(...all.map((version) => drawVersion(version, id)));
  }

  function drawVersion({ id, name, label, year, price }, current) {
    const text = el("span", "", el("span", "", label), el("b", "", price ? USD.format(price) : "–"));
    if (id === current) return el("div", "tsi-printing", text); // the page already shows its picture
    const node = link("", `/product/${id}`, "tsi-printing");
    node.append(cardImage(id, "", 200), text);
    node.title = [name, year].filter(Boolean).join(", ");
    return node;
  }

  return { render };
})();
