// What the games and Wikipedia say about a Pokemon: its Pokedex entries, and its reception.
const Pokemon = (() => {
  const SPECIES = "https://pokeapi.co/api/v2/pokemon-species/";
  const WIKIPEDIA = "https://en.wikipedia.org/w/api.php";
  // Games whose names are not just their words with capitals.
  const GAMES = {
    firered: "FireRed",
    leafgreen: "LeafGreen",
    heartgold: "HeartGold",
    soulsilver: "SoulSilver",
    xd: "XD",
    "lets-go-pikachu": "Let's Go, Pikachu!",
    "lets-go-eevee": "Let's Go, Eevee!",
    "legends-arceus": "Legends: Arceus",
    "legends-za": "Legends: Z-A",
  };
  const known = new Map(); // name -> promise

  // { entries: [{ text, game }], culture?: { url, paragraphs } }. Either is empty if it could not be loaded.
  function find(name) {
    if (!known.has(name)) known.set(name, load(name));
    return known.get(name);
  }

  async function load(name) {
    const [entries, culture] = await Promise.allSettled([loadEntries(name), loadCulture(name)]);
    for (const { reason } of [entries, culture]) {
      if (!reason) continue;
      console.warn("[Better TCGPlayer] Pokemon", name, reason);
      known.delete(name); // so that it can be tried again
    }
    return { entries: entries.value ?? [], culture: culture.value };
  }

  // Newest first. Games often repeat an entry, so each is kept once.
  async function loadEntries(name) {
    const slug = name
      .replace("♀", "-f")
      .replace("♂", "-m")
      .normalize("NFD")
      .replace(/[^\w\s-]/g, "")
      .trim()
      .replace(/\s+/g, "-")
      .toLowerCase();
    const { flavor_text_entries: all } = await fetchJson(SPECIES + slug);
    const entries = new Map();
    for (const { flavor_text, language, version } of all.toReversed()) {
      if (language.name !== "en") continue;
      const text = flavor_text.replace(/\u00ad\s*/g, "").replace(/\s+/g, " ").trim(); // it has the line breaks of the game's screen
      const game = GAMES[version.name] ?? version.name.replace(/-/g, " ").replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
      if (!entries.has(text.toLowerCase())) entries.set(text.toLowerCase(), { text, game });
    }
    return [...entries.values()];
  }

  // Only famous Pokemon have an article. The names of others lead to a list, or to something else.
  async function loadCulture(name) {
    const { query } = await wikipedia({ titles: `${name} (Pokémon)|${name}`, prop: "categories", cllimit: "max" });
    const isPokemon = ({ title, categories = [] }) =>
      !title.startsWith("List") && categories.some((category) => /Pokémon (introduced|species|characters)/i.test(category.title));
    const page = query?.pages?.find(isPokemon);
    if (!page) return;
    const { query: found } = await wikipedia({ titles: page.title, prop: "extracts", explaintext: 1, exsectionformat: "wiki" });
    const [, ...sections] = (found.pages[0].extract ?? "").split(/^== (?=[^=])/m);
    const paragraphs = sections
      .filter((section) => /^[^\n]*(reception|response|legacy|influence|impact|popular culture|merchandise)/i.test(section))
      .flatMap((section) => section.split("\n").slice(1))
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith("="));
    const url = `https://en.wikipedia.org/wiki/${encodeURIComponent(page.title.replaceAll(" ", "_"))}`;
    return { url, paragraphs };
  }

  const wikipedia = (params) =>
    fetchJson(`${WIKIPEDIA}?${new URLSearchParams({ action: "query", format: "json", formatversion: 2, origin: "*", redirects: 1, ...params })}`);

  return { find };
})();
