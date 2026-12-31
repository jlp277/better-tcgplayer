// Finds a Pokemon card on Bulbapedia, and reads the facts about its print, and about its set and the Pokemon.
const Bulbapedia = (() => {
  const API = "https://bulbapedia.bulbagarden.net/w/api.php";
  const WIKI = "https://bulbapedia.bulbagarden.net/wiki/";

  // What Bulbapedia calls sets of promos.
  const PROMOS = [
    [/^SV: .*Promo/, "SVP Promo"],
    [/^SWSH: .*Promo/, "SWSH Promo"],
    [/^ME: .*Promo/, "MEP Promo"],
    [/^SM Promos/, "SM Promo"],
    [/^XY Promos/, "XY Promo"],
    [/^Black and White Promos/, "BW Promo"],
    [/^HGSS Promos/, "HGSS Promo"],
    [/^Diamond and Pearl Promos/, "DP Promo"],
    [/^Nintendo Promos/, "Nintendo Promo"],
    [/^WoTC Promo/, "Wizards Promo"],
  ];

  const known = new Map(); // product id -> promise

  // For a product's details from the site: { card?, set?, species? }, with card: { url, print? } and
  // the others: { url, paragraphs }, and species also { name, biology, origin, nameOrigin }. A card's page has text too, but that is about all of its prints at once.
  function find(details) {
    const id = details.productId;
    if (!known.has(id)) {
      const found = load(details);
      known.set(id, found);
      found.catch(() => known.delete(id)); // so that it can be tried again
    }
    return known.get(id);
  }

  async function load(details) {
    const names = toNames(details);
    const title = await findTitle(names);
    const page = title && (await parse({ page: title, prop: "wikitext" }));
    const wikitext = page?.wikitext ?? "";
    const species = /\|\s*species\s*=\s*([^|\n{}[\]]+)/.exec(wikitext)?.[1].trim();
    const print = findPrint(wikitext, names);
    const [set, pokemon] = await Promise.all([
      loadIntro(`${print?.set ?? names.set} (TCG)`, 1),
      species && loadSpecies(species),
    ]);
    const card = page && { url: urlOf(page.title), print };
    return { card, set, species: pokemon };
  }

  // A product's name without what the site adds, such as "(Alternate Art)" or "- 199/165".
  const plainName = (productName) => productName.replace(/\s*[([].*?[)\]]/g, "").replace(/\s+-\s*\S*\d\S*$/, "");

  // Bulbapedia's words for a product such as "Charizard ex - 199/165" in "SV: Scarlet & Violet 151".
  function toNames({ productName, productLineName, setName, customAttributes }) {
    const name = plainName(productName)
      .replace(/ Star$/, " ☆")
      .replace(/\bPoke(?=mon|gear|dex| |$)/g, "Poké")
      .replace(/ (GX|EX)$/, "-$1")
      .trim();
    const promo = PROMOS.find(([pattern]) => pattern.test(setName))?.[1];
    const set = setName
      .replace(/\s*\(.*?\)/g, "")
      .replace(/^\w{1,6}(:| -) /, "")
      .replace(/^High Class Pack: /, "")
      .replace(/^MEGA Expansion /, "")
      .replace(/^SM Base Set$/, "Sun & Moon")
      .replace(/^McDonald's Promos/, "McDonald's Collection")
      .replace(/^(Scarlet & Violet|Pokemon Card) 151$/, "151")
      .replace(/ and /, " & ");
    const [number = "", total = ""] = (customAttributes?.number ?? "").split("/").map((part) => part.trim());
    return { name, set: promo ?? set, number: promo ? number.replace(/^[A-Z]+(?=\d)/, "") : number, total, isPromo: Boolean(promo), isJapanese: /Japan/.test(productLineName) };
  }

  const unpadded = (number) => number.replace(/^0+(?=\w)/, "");

  // Each printing has a title that leads to its page, such as "Umbreon VMAX (Evolving Skies 215)".
  // Without one, looks for the number in the text of pages with the card's name.
  async function findTitle({ name, set, number, total, isJapanese }) {
    if (!name || !number) return;
    const titles = [...new Set([unpadded(number), number])].map((number) => `${name} (${set} ${number})`);
    const { query } = await request({ action: "query", titles: titles.join("|"), redirects: 1 });
    const page = query?.pages?.find((page) => !page.missing && !page.invalid);
    if (page) return page.title;
    if (!total) return;

    const words = name.replace(/[☆"-]/g, " ").trim();
    const field = isJapanese ? "jpcardno" : "cardno";
    const pad = (number) => number.padStart(3, "0");
    const numbers = new Set([
      `${number}/${total}`,
      `${unpadded(number)}/${total}`,
      `${unpadded(number)}/${unpadded(total)}`,
      `${pad(number)}/${pad(total)}`,
    ]);
    for (const number of numbers) {
      const srsearch = `intitle:"${words}" insource:"${field}=${number}"`;
      const { query } = await request({ action: "query", list: "search", srsearch, srlimit: 5 });
      // Pages can be found by their other names, so check that it is this card.
      const same = (query?.search ?? []).filter(({ title }) => toWords(title.replace(/ \([^(]*\)$/, "")) === toWords(name));
      if (same.length) return same.length === 1 ? same[0].title : undefined;
    }
  }

  const toWords = (name) => name.toLowerCase().replace(/[☆δ-]/g, " ").replace(/\s+/g, " ").trim();

  // --- Prints ----------------------------------------------------------------

  // A page covers every print with the same rules, in any set, but has a row of facts for each.
  // Finds the one with this number: { set, number, isSameSet, kind?, artist?, other? }, with other: the
  // same print in Japanese, or in English for a Japanese card.
  function findPrint(wikitext, { set, number, total, isJapanese, isPromo }) {
    const short = (number) => unpadded(isPromo ? number.replace(/^[A-Z]+(?=\d)/, "") : number);
    const rows = wikitext.split(/\{\{[^{}|]+Infobox\/Expansion/).slice(1).map((row) => {
      const read = (jp) => ({
        set: new RegExp(`\\|${jp}expansion=\\{\\{TCG\\|([^|}]+)`).exec(row)?.[1],
        cardno: new RegExp(`\\|${jp}cardno=([^|}\\n]+)`).exec(row)?.[1].trim() ?? "",
      });
      const [own, other] = isJapanese ? [read("jp"), read("")] : [read(""), read("jp")];
      const [number = "", total = ""] = own.cardno.split("/");
      return { ...own, number, total, other: other.set && `${other.set} ${other.cardno}`.trim() };
    });
    const isSameSet = (row) => (isPromo ? /Promo/.test(row.set) : toKey(set).includes(toKey(row.set)) || toKey(row.set).includes(toKey(set)));
    const matches = rows.filter(
      (row) => row.set && row.number && short(row.number) === short(number) && (isPromo ? isSameSet(row) : unpadded(row.total) === unpadded(total))
    );
    const row = matches.find(isSameSet) ?? (matches.length === 1 ? matches[0] : undefined);
    // Other products repeat a card from a set, with its number. These have their own cards each year.
    if (!row || (/^McDonald/.test(row.set) && !isSameSet(row))) return;

    const image = [`${set}${short(number)}`, `${row.set}${unpadded(row.number)}`].map(toKey);
    const { kind, artist } = readPictures(wikitext).find(({ file }) => image.some((end) => file.endsWith(end))) ?? {};
    return { set: row.set, number: row.cardno, isSameSet: isSameSet(row), kind, artist, other: row.other };
  }

  const toKey = (text) => text.normalize("NFD").toLowerCase().replace(/\band\b/g, "").replace(/[^\p{L}\p{N}]/gu, "");

  // The pictures at the top of a page, named after the print, such as "MimikyuSVPPromo75.jpg".
  // Each has a caption such as "{{TCG|Lost Origin}} Regular print<br>Illus. [[5ban Graphics]]".
  function readPictures(wikitext) {
    const fields = Object.fromEntries([...wikitext.split("Infobox/Expansion")[0].matchAll(/^\|(\w+)=(.*)$/gm)].map((field) => field.slice(1)));
    const toPlain = (text) => text.replace(/(?:\{\{|\[\[)(?:[^{}[\]]*\|)?([^{}[\]|]*)(?:\}\}|\]\])/g, "$1").replace(/<br ?\/?>/g, " ").replace(/\s+/g, " ").trim();
    return ["", ...Array.from({ length: 30 }, (_, i) => i + 1)].map((i) => {
      const [kind, artist] = toPlain(fields[i ? `recaption${i}` : "caption"] ?? "").split(/ ?Illus\. ?/);
      return { file: toKey((fields[i ? `reprint${i}` : "image"] ?? "").replace(/\.\w+$/, "")), kind, artist };
    });
  }

  // --- Reading pages ---------------------------------------------------------

  // Only the text is used, never the page's own elements.
  function toDocument(html) {
    const page = new DOMParser().parseFromString(html, "text/html");
    page.querySelectorAll("sup, style, script, rt, rp, .mw-editsection").forEach((node) => node.remove());
    return page.querySelector(".mw-parser-output") ?? page.body;
  }

  const textOf = (node) => node.textContent.replace(/\s+/g, " ").trim();

  // The first paragraphs of a page. Undefined if there is no such page.
  async function loadIntro(title, count) {
    const page = await parse({ page: title, section: 0, prop: "text" });
    if (!page) return;
    const paragraphs = [...toDocument(page.text).querySelectorAll(":scope > p")]
      .map(textOf)
      .filter((text) => text.length > 40)
      .slice(0, count);
    return { url: urlOf(page.title), paragraphs };
  }

  // What it is like, and what its design and name are based on.
  async function loadSpecies(name) {
    const page = `${name} (Pokémon)`;
    const [intro, contents] = await Promise.all([loadIntro(page, 3), parse({ page, prop: "sections" })]);
    if (!intro) return;
    const load = async (heading) => {
      const index = contents.sections.find(({ line }) => line === heading)?.index;
      return index ? readSections((await parse({ page, section: index, prop: "text" })).text) : {};
    };
    const [biology, origin] = await Promise.all([load("Biology"), load("Origin")]);
    return { ...intro, name, biology: biology.Biology ?? [], origin: origin.Origin ?? [], nameOrigin: origin["Name origin"] ?? [] };
  }

  // The paragraphs under each heading.
  function readSections(html) {
    const sections = {};
    let current = [];
    for (const node of toDocument(html).children) {
      const heading = node.matches("h2, h3, h4, h5") ? node : node.querySelector(":scope > :is(h2, h3, h4, h5)");
      if (heading) current = sections[textOf(heading)] ??= [];
      else if (node.matches("p") && textOf(node)) current.push(textOf(node));
    }
    return sections;
  }

  // --- Requests --------------------------------------------------------------

  const urlOf = (title) => WIKI + encodeURIComponent(title.replaceAll(" ", "_"));

  // Undefined if there is no such page.
  async function parse(params) {
    const { parse, error } = await request({ action: "parse", redirects: 1, ...params });
    if (error && !/^(missingtitle|invalidtitle)$/.test(error.code)) throw new Error(error.code);
    return parse;
  }

  const request = (params) => fetchJson(`${API}?${new URLSearchParams({ format: "json", formatversion: 2, origin: "*", ...params })}`);

  return { find, plainName };
})();
