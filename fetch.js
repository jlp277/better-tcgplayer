// All of the extension's own requests go through here, so that it stays easy on the site's
// servers: only a few at once, not too many in a row, and none for a while after a server says it is
// too busy. All open tabs share these limits. They keep count in the extension's storage, under a lock.
const Servers = (() => {
  const MAX_CONCURRENT = 3; // for each server
  const INTERVAL_MS = 400; // between requests to a server, on average
  const BURST = 10; // this many can go at once after a quiet time
  const MAX_WAIT_MS = 60 * 1000; // a longer wait means that the clock was changed
  const MAX_FAILURES = 3; // in a row
  const MIN_PAUSE_MS = 60 * 1000;
  const MAX_PAUSE_MS = 15 * 60 * 1000;
  const MAX_ASKED_MS = 24 * 60 * 60 * 1000; // a server can ask for a longer pause, up to this

  // busyUntil: when the requests so far would be done at one each INTERVAL_MS. pauseMs: how long the
  // next pause is, or 0 if the server has answered since the last one.
  const HEALTHY = { busyUntil: 0, failures: 0, pausedUntil: 0, pauseMs: 0 };

  const read = async (host) => {
    const key = `server:${host}`;
    return { ...HEALTHY, ...(await chrome.storage.local.get(key))[key] };
  };

  // change gets the server's state, and returns what is different.
  const update = (host, change) =>
    navigator.locks.request(`tsi state ${host}`, async () => {
      const state = await read(host);
      await chrome.storage.local.set({ [`server:${host}`]: { ...state, ...change(state) } });
    });

  const isPaused = ({ pausedUntil }) => Date.now() < pausedUntil && pausedUntil <= Date.now() + MAX_ASKED_MS;

  function checkPause(state) {
    if (isPaused(state)) throw new Error("paused, since the server is busy");
  }

  // Waits until this request may go. Fails during a pause.
  async function takeTurn(host) {
    let at;
    await update(host, (state) => {
      checkPause(state);
      const now = Date.now();
      const busyUntil = state.busyUntil > now + MAX_WAIT_MS ? now : Math.max(now, state.busyUntil);
      at = busyUntil - (BURST - 1) * INTERVAL_MS;
      return { busyUntil: busyUntil + INTERVAL_MS };
    });
    const wait = at - Date.now();
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  }

  // Runs it once fewer than MAX_CONCURRENT others are running, in all tabs.
  async function inSlot(host, run) {
    const slot = (number) => `tsi slot ${host} ${number % MAX_CONCURRENT}`;
    const start = Math.floor(Math.random() * MAX_CONCURRENT);
    for (let i = 0; i < MAX_CONCURRENT; i++) {
      const done = await navigator.locks.request(slot(start + i), { ifAvailable: true }, async (lock) => lock && { result: await run() });
      if (done) return done.result;
    }
    return navigator.locks.request(slot(start), run);
  }

  // The first request after a pause goes alone, to see whether the server is well again.
  async function attempt(host, send) {
    const state = await read(host);
    checkPause(state);
    if (!state.pauseMs) return sendNow(host, send);
    return navigator.locks.request(`tsi test ${host}`, async () => {
      checkPause(await read(host));
      return sendNow(host, send);
    });
  }

  async function sendNow(host, send) {
    let reply;
    try {
      reply = await send();
    } catch (err) {
      await onFailure(host);
      throw err;
    }
    if (reply.ok) await onSuccess(host);
    else await onFailure(host, reply.status, reply.retryAfter);
    return reply;
  }

  // What the server asks for, as seconds or as a date.
  function askedMs(retryAfter) {
    if (!retryAfter) return 0;
    const ms = Number.isNaN(Number(retryAfter)) ? Date.parse(retryAfter) - Date.now() : Number(retryAfter) * 1000;
    return Math.min(MAX_ASKED_MS, Math.max(0, ms || 0));
  }

  // status is not a number if there was no response. A server that blocks us may look like that too.
  async function onFailure(host, status, retryAfter) {
    const isResponse = typeof status === "number";
    if (!isResponse && !navigator.onLine) return; // not the server's fault
    const isBusy = status === 429 || status === 503;
    if (isResponse && !isBusy && status !== 403 && status < 500) return;
    await update(host, (state) => {
      const asked = Date.now() + askedMs(retryAfter);
      // Another request, sent at the same time, may have started the pause.
      if (isPaused(state)) return { pausedUntil: Math.max(state.pausedUntil, asked) };
      const failures = state.failures + 1;
      if (!isBusy && !state.pauseMs && failures < MAX_FAILURES) return { failures };
      // Each pause is twice as long as the last, until a request works again.
      const length = state.pauseMs || MIN_PAUSE_MS;
      return { failures: 0, pausedUntil: Math.max(Date.now() + length, asked), pauseMs: Math.min(MAX_PAUSE_MS, length * 2) };
    });
  }

  async function onSuccess(host) {
    const { failures, pauseMs } = await read(host);
    if (!failures && !pauseMs) return;
    // During a pause, this was sent before it.
    await update(host, (state) => (isPaused(state) ? {} : { failures: 0, pauseMs: 0 }));
  }

  // This tab's requests wait here, so that the ones that matter most can go first.
  const tabs = new Map(); // host -> { active, queue }

  // Sends a request to the server of url. send resolves to { ok, status, retryAfter }, and what else it
  // likes. first: ahead of the others in this tab. During a pause it fails at once instead of waiting,
  // since the site's own list of listings can be waiting for the answer.
  async function run(url, send, first) {
    const { host } = new URL(url);
    if (!tabs.has(host)) tabs.set(host, { active: 0, queue: [] });
    const tab = tabs.get(host);
    if (tab.active < MAX_CONCURRENT) tab.active++;
    else await new Promise((resolve) => (first ? tab.queue.unshift(resolve) : tab.queue.push(resolve))); // takes over a finished request's place
    try {
      await takeTurn(host);
      return await inSlot(host, () => attempt(host, send));
    } finally {
      const next = tab.queue.shift();
      if (next) next();
      else tab.active--;
    }
  }

  return { run };
})();

// Fetches with a time limit, and fails unless the response is OK.
// options are passed on to fetch, except first: see Servers.run.
async function fetchOk(url, { first, ...options } = {}) {
  const send = async () => {
    const res = await fetch(url, { credentials: "omit", signal: AbortSignal.timeout(15000), ...options });
    return { ok: res.ok, status: res.status, retryAfter: res.headers.get("retry-after"), res };
  };
  const { ok, status, res } = await Servers.run(url, send, first);
  if (!ok) throw new Error(`HTTP ${status}`);
  return res;
}

// Loads JSON: GET, or POST when there is a body. options are as in fetchOk.
async function fetchJson(url, body, options) {
  const post = { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) };
  const res = await fetchOk(url, { ...(body && post), ...options });
  return res.json();
}
