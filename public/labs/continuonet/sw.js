// Keeps the player on this device, so that another visit starts without the network.
const STORE = 'continuo-1', PYODIDE = 'https://cdn.jsdelivr.net/pyodide/v314.0.8/full/';
const PARTS = ['pyodide.mjs', 'pyodide.asm.mjs', 'pyodide.asm.wasm', 'python_stdlib.zip', 'pyodide-lock.json'];

// The page is asked for as it is now, and kept for when there is no network. A numbered release of Python never changes,
// and a recorded key hardly ever does: it plays as kept, and is brought up to date for the next visit.
async function current(request, store) {
  try {
    const answer = await fetch(request, { cache: 'no-cache' });
    if (answer.ok) await store.put(request, answer.clone());
    return answer;
  } catch (error) {
    const kept = await store.match(request, { ignoreSearch: request.mode === 'navigate' });
    if (kept) return kept;
    throw error;
  }
}
async function keep(request, store) {
  const answer = await fetch(request);
  if (answer.ok) await store.put(request, answer.clone());
  return answer;
}
addEventListener('fetch', (event) => {
  const { request } = event, python = request.url.startsWith(PYODIDE);
  if (request.method !== 'GET' || !(python || request.url.startsWith(registration.scope))) return;
  event.respondWith((async () => {
    const store = await caches.open(STORE);
    const slow = /\/samples\//.test(request.url), kept = (python || slow) && await store.match(request.url);
    if (!kept) return python || slow ? keep(request, store) : current(request, store);
    if (slow) event.waitUntil(fetch(request.url, { cache: 'no-cache' }).then((answer) => answer.ok && store.put(request.url, answer)).catch(() => {}));
    return kept;
  })());
});

addEventListener('install', () => skipWaiting());
addEventListener('activate', (event) => event.waitUntil((async () => {
  for (const name of await caches.keys()) if (name.startsWith('continuo-') && name !== STORE) await caches.delete(name);
  await clients.claim();
})()));

// Once the page is playing, it asks for the rest. Most of this is in the browser's cache by then.
addEventListener('message', (event) => event.waitUntil((async () => {
  const store = await caches.open(STORE), get = async (url) => { if (!await store.match(url)) await keep(url, store).catch(() => {}); };
  await Promise.all([...event.data, ...PARTS.map((part) => PYODIDE + part)].map(get));
  const lock = await (await store.match(PYODIDE + 'pyodide-lock.json')).json(), wanted = new Set(['numpy']);
  for (const name of wanted) for (const other of lock.packages[name].depends) wanted.add(other);
  await Promise.all([...wanted].map((name) => get(PYODIDE + lock.packages[name].file_name)));
  const { keys } = await (await store.match(new URL('instrument.json', registration.scope).href)).json(), names = new Set(['room.flac']);
  for (const ranks of Object.values(keys)) for (const value of Object.values(ranks)) if (Array.isArray(value)) names.add(`${value[0]}.mp3`);
  // A few at a time, behind anything the page is doing.
  const list = [...names];
  await Promise.all([0, 1, 2].map(async () => { while (list.length) await get(new URL(`samples/${list.shift()}`, registration.scope).href); }));
})()));
