// Loaded data that is kept for a while in the extension's storage, for every tab.
const Saved = (() => {
  const PREFIX = "cache:";
  const VERSION = `${PREFIX}${chrome.runtime.getManifest().version}:`; // an update can change what is kept
  const MAX_BYTES = 6 * 1024 * 1024; // of 10 MB, so that there is always room for the user's own data
  const TIDY_MS = 60 * 60 * 1000;
  const TIDY_EVERY = 50; // times that something is saved

  const loading = new Map(); // key -> promise
  let count = 0;

  // The value, or undefined if there is none or it is too old.
  async function get(key) {
    const name = VERSION + key;
    const saved = (await chrome.storage.local.get(name))[name];
    return saved && Date.now() < saved.expires ? saved.value : undefined;
  }

  async function set(key, value, expires) {
    try {
      if (count++ % TIDY_EVERY === 0) await tidy();
      await chrome.storage.local.set({ [VERSION + key]: { value, expires } });
    } catch (err) {
      console.warn("[Better TCGPlayer] cache", err); // it works without
    }
  }

  // The saved value, or else what fetchValue resolves to, which is then saved.
  function load(key, ttl, fetchValue) {
    if (!loading.has(key)) {
      const run = async () => {
        const saved = await get(key);
        if (saved !== undefined) return saved;
        const value = await fetchValue();
        await set(key, value, Date.now() + ttl);
        return value;
      };
      loading.set(key, run().finally(() => loading.delete(key)));
    }
    return loading.get(key);
  }

  // Clears out what is too old, or everything if it takes too much space.
  async function tidy() {
    const { tidied = 0 } = await chrome.storage.local.get("tidied");
    const isFull = (await chrome.storage.local.getBytesInUse(null)) > MAX_BYTES;
    if (!isFull && Date.now() - tidied < TIDY_MS) return;
    await chrome.storage.local.set({ tidied: Date.now() });
    const all = Object.entries(await chrome.storage.local.get(null)).filter(([key]) => key.startsWith(PREFIX));
    const old = all.filter(([key, { expires }]) => isFull || !key.startsWith(VERSION) || Date.now() >= expires);
    await chrome.storage.local.remove(old.map(([key]) => key));
  }

  return { get, set, load };
})();
