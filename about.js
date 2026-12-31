// A dialog with more about a card than its listings say.
const About = (() => {
  const title = el("h2", "");
  title.id = "tsi-about-title";
  const body = el("div", "");
  const head = el("div", "tsi-settings__head", title, setIcon(iconButton("remove", () => dialog.close()), "Close"));
  const art = el("div", "tsi-about__art");
  const info = el("div", "tsi-about__info", head, body);
  const dialog = el("dialog", "tsi-settings tsi-about", art, info);
  dialog.setAttribute("aria-labelledby", title.id);
  closeOnBackdrop(dialog);

  let shown; // { id, name, wiki?, lore?, status? }, with the status of the last two

  let drawn; // what the dialog shows now

  function open(id, name) {
    shown = { id, name };
    drawn = undefined;
    art.replaceChildren(cardImage(id, "", 1000));
    update();
    if (!dialog.isConnected) document.body.append(dialog);
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop = info.scrollTop = 0;
  }

  // Brings the dialog up to date with what has loaded.
  function update() {
    if (!shown) return;
    const { status, details } = Cards.get(shown.id);
    if (details && !shown.status) loadWiki(shown, details);
    // Other cards load too. Drawing again would close what was opened.
    const now = [shown.id, details ? "ready" : status, shown.status].join();
    if (now === drawn) return;
    drawn = now;
    title.textContent = details?.productName ?? shown.name;
    body.replaceChildren(...draw(status, details, shown));
  }

  async function loadWiki(card, details) {
    if (!/^Pokemon/.test(details.productLineName)) return (card.status = "none");
    card.status = "loading";
    try {
      card.wiki = await Bulbapedia.find(details);
      if (card.wiki.species) {
        card.status = "loading more";
        if (card === shown) update();
        card.lore = await Pokemon.find(card.wiki.species.name);
      }
      card.status = "ready";
    } catch (err) {
      console.warn("[Better TCGPlayer] Bulbapedia", card.id, err);
      card.status = "error";
    }
    if (card === shown) update();
  }

  function draw(status, details, { name, wiki, lore, status: wikiStatus }) {
    if (!details) return [el("p", "", status === "loading" ? "Loading…" : "Could not load this card."), ...drawPrices(name)];
    const attributes = details.formattedAttributes ?? {};
    const { number, releaseDate } = details.customAttributes ?? {};
    const { card, set, species } = wiki ?? {};
    const print = card?.print;
    // The site gives every card in these the date that the series began.
    const isSeries = /Promos?( Cards)?$|^Prize Pack/.test(details.setName);
    const facts = [
      ["Set", details.setName],
      ["Number", number],
      ["Rarity", details.rarityName],
      ["Print", print?.isSameSet && print.kind],
      ["Artist", attributes.Artist ?? (print?.isSameSet && print.artist)],
      ["Released", releaseDate && !isSeries && MONTH.format(new Date(releaseDate))],
      ["Original", print && !print.isSameSet && `${print.set} ${print.number}`],
      [/Japan/.test(details.productLineName) ? "In English" : "In Japanese", print?.isSameSet && print.other],
    ].filter(([, value]) => value);
    const list = el("dl", "", ...facts.flatMap(([label, value]) => [el("dt", "", label), el("dd", "", value)]));

    const nodes = [list, ...drawPrices(toSearch(details, print))];
    const tip = toText(attributes["TCGplayer Tip"]);
    if (tip) nodes.push(...drawSection("From TCGplayer", [tip]));
    if (set?.paragraphs.length) nodes.push(...drawSection("The set", set.paragraphs));
    if (species) {
      nodes.push(...drawSection("The Pokémon", species.paragraphs));
      nodes.push(...drawSection("Pokédex", (lore?.entries ?? []).map(({ text, game }) => [text, el("cite", "", game)])));
      nodes.push(...drawSection("Reception and cultural influence", lore?.culture?.paragraphs ?? []));
      nodes.push(...drawSection("Design origin", species.origin));
      nodes.push(...drawSection("Name origin", species.nameOrigin));
      nodes.push(...drawSection("Biology", species.biology, 1));
    }
    if (/^loading/.test(wikiStatus)) nodes.push(el("p", "tsi-about__note", "Loading more…"));
    if (wikiStatus === "error") nodes.push(el("p", "tsi-about__note", "Could not load Bulbapedia."));
    nodes.push(...drawSources(wiki, lore));
    if (card || set || species) {
      const license = externalLink("CC BY-NC-SA 2.5", "https://creativecommons.org/licenses/by-nc-sa/2.5/");
      const credit = el("p", "tsi-about__note", "Print, set and Pokémon information is from Bulbapedia, ", license, ".");
      if (lore?.entries.length) credit.append(" Pokédex entries are from the games, through PokéAPI.");
      if (lore?.culture) credit.append(" Reception is from Wikipedia, ", externalLink("CC BY-SA 4.0", "https://creativecommons.org/licenses/by-sa/4.0/"), ".");
      nodes.push(credit);
    }
    return nodes;
  }

  const drawMore = (label, paragraphs) => el("details", "", el("summary", "", label), ...paragraphs.map(drawText));

  // Text, or a list of text and elements.
  const drawText = (content) => el("p", "", ...[content].flat());

  // Only the start of a long text is shown at first.
  function drawSection(heading, paragraphs, count = 2) {
    if (!paragraphs.length) return [];
    const rest = paragraphs.slice(count);
    const lines = paragraphs.slice(0, count).map(drawText);
    return [el("h3", "", heading), ...lines, ...(rest.length ? [drawMore(`${rest.length} more`, rest)] : [])];
  }

  // Such as "Charizard 4/102". Bulbapedia has the number as it is on the card, where the site may add zeros.
  function toSearch({ productName, setName, customAttributes }, print) {
    const number = print?.number || customAttributes?.number;
    if (!number) return productName.replace(/[()[\]]/g, "");
    return [Bulbapedia.plainName(productName), number, /Promo/.test(setName) && "promo"].filter(Boolean).join(" ");
  }

  function drawPrices(words) {
    // Not its sold listings, since eBay asks you to sign in for those.
    const ebay = externalLink("eBay", `https://www.ebay.com/sch/i.html?${new URLSearchParams({ _nkw: words })}`);
    const past = externalLink("PriceCharting", `https://www.pricecharting.com/search-products?${new URLSearchParams({ type: "prices", q: words })}`);
    return [el("h3", "", "Prices elsewhere"), el("nav", "tsi-about__links", ebay, past)];
  }

  function drawSources({ card, set, species } = {}, { culture } = {}) {
    const links = [];
    if (set) links.push(externalLink("Set", set.url));
    if (species) links.push(externalLink("Pokémon", species.url));
    if (culture) links.push(externalLink("Wikipedia", culture.url));
    if (card) links.push(externalLink("All prints", card.url));
    return links.length ? [el("h3", "", "Read more"), el("nav", "tsi-about__links", ...links)] : [];
  }

  const toText = (html) => new DOMParser().parseFromString(html ?? "", "text/html").body.textContent.trim();

  dialog.addEventListener("close", () => (shown = undefined));

  return { open, update };
})();
