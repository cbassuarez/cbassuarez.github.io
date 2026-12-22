// Runs the Python player away from the page so typing never waits for it.
const PYODIDE = 'https://cdn.jsdelivr.net/pyodide/v314.0.8/full/';

const ready = (async () => {
  const { loadPyodide } = await import(PYODIDE + 'pyodide.mjs');
  const archive = fetch(new URL('./player.zip', import.meta.url));
  const bridge = fetch(new URL('./bridge.py', import.meta.url));
  const py = await loadPyodide({ indexURL: PYODIDE });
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
