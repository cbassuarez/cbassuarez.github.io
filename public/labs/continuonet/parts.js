// What the player is made of. The worker fetches these, and the rest of the site can fetch them ahead (early.js).
export const PYODIDE = 'https://cdn.jsdelivr.net/pyodide/v314.0.8/full/', NUMPY = 'numpy-2.4.6-cp314-cp314-pyemscripten_2026_0_wasm32.whl';
export const WORKER = './worker.js?v=e2d43e880efc';
// [bytes on the way, bytes once unpacked]. These go with the release of Pyodide above, and with player.zip.
export const SIZES = { 'pyodide.asm.wasm': [3439687, 9597892], 'python_stdlib.zip': [2505155, 2545550], [NUMPY]: [2929885, 2960568], 'player.zip': [2716899, 2716899] };
export const SMALL = ['pyodide.mjs', 'pyodide.asm.mjs', 'pyodide-lock.json'];
