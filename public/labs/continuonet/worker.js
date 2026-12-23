// Runs the Python player away from the page so typing never waits for it.
import { NUMPY, PYODIDE, SIZES } from './parts.js';

const sum = Object.values(SIZES).reduce((all, [bytes]) => all + bytes, 0), got = {};
let told = 0;
function tell(step) {
  told = performance.now();
  postMessage({ got: Object.values(got).reduce((all, bytes) => all + bytes, 0), sum, step });
}
async function count(body, name) {
  const [bytes, whole] = SIZES[name];
  let read = 0;
  for (const reader = body.getReader(); ;) {
    const { done, value } = await reader.read();
    if (done) break;
    read += value.length;
    got[name] = bytes * Math.min(1, read / whole);
    if (performance.now() - told > 200) tell(0);
  }
  got[name] = bytes;
  tell(0);
}
// Python can wait for ever for a part that will not come, so that is said here. Numpy has another chance, when Python asks for it.
const lost = (name, why) => { if (SIZES[name] && name !== NUMPY) postMessage({ failed: `${name}: ${why}` }); };
// Python fetches its own parts, and a copy of each is counted as it comes in.
const plain = self.fetch.bind(self);
self.fetch = async (...request) => {
  const name = String(request[0]?.url ?? request[0]).split('/').pop(), answer = await plain(...request).catch((error) => { lost(name, error); throw error; });
  if (!answer.ok) lost(name, answer.status);
  if (answer.ok && answer.body && SIZES[name] && !(name in got)) { got[name] = 0; count(answer.clone().body, name).catch(() => {}); }
  return answer;
};

const ready = (async () => {
  // Pyodide would ask for numpy last, and hand it over in one piece. Fetched now, it comes with the rest and is in the cache by then.
  const numpy = fetch(PYODIDE + NUMPY).then((answer) => answer.arrayBuffer()).catch(() => {});
  const { loadPyodide } = await import(PYODIDE + 'pyodide.mjs');
  const archive = fetch(new URL('./player.zip', import.meta.url));
  const bridge = fetch(new URL('./bridge.py', import.meta.url));
  const py = await loadPyodide({ indexURL: PYODIDE });
  tell(1);
  await numpy;
  await py.loadPackage('numpy');
  for (const r of [await archive, await bridge]) if (!r.ok) throw new Error(`${r.url} ${r.status}`);
  py.unpackArchive(await (await archive).arrayBuffer(), 'zip', { extractDir: '/player' });
  py.FS.writeFile('/player/bridge.py', await (await bridge).text());
  py.runPython("import sys,os\nsys.path.insert(0,'/player')\nos.chdir('/player')\nimport bridge");
  return py.pyimport('bridge');
})();

ready.then(() => postMessage({ ready: true }), (e) => postMessage({ failed: String(e) }));

onmessage = async ({ data }) => {
  try {
    const bridge = await ready;
    let result;
    if (data.kind === 'read') {
      const flags = bridge.readable(data.text, data.key);
      result = flags.toJs();
      flags.destroy();
    } else result = JSON.parse(bridge.realize(JSON.stringify(data.config)));
    postMessage({ id: data.id, result });
  } catch (e) {
    postMessage({ id: data.id, result: { error: String(e) } });
  }
};
