// The players. Each is a worker with a Python of its own, so that one can go on with a piece while another starts the next.
// They come up one after another, and only the first has to be waited for.
// Another player takes about 120 MB, so a phone has one unless it is known to have room.
const cores = navigator.hardwareConcurrency || 2, memory = navigator.deviceMemory, small = matchMedia('(pointer: coarse)').matches;
const MOST = cores < 4 || (memory ?? 4) < 4 || (small && !(memory >= 8)) ? 1 : cores < 8 || small ? 2 : 3;
const crew = [], queue = [];
let nextId = 0, tell = () => {};

function bring() {
  const player = { worker: new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }), ready: false, job: null };
  crew.push(player);
  const fail = () => {
    dismiss(player);
    player.job?.settle({ error: 'offline' });
    if (crew.some(({ ready }) => ready)) return hand();
    for (const job of queue.splice(0)) job.settle({ error: 'offline' });
    return tell('failed');
  };
  player.worker.onerror = fail;
  player.worker.onmessage = ({ data }) => {
    if (data.failed) return fail();
    if (data.ready) {
      player.ready = true;
      tell('ready');
      if (crew.length < MOST) bring();
    } else if (data.id === player.job?.id) {
      const { job } = player;
      player.job = null;
      job.settle(data.result);
    }
    return hand();
  };
}
function dismiss(player) {
  player.worker.terminate();
  if (crew.includes(player)) crew.splice(crew.indexOf(player), 1);
}
// Work goes to whoever is free. If everyone is busy, what someone is waiting for takes the place of work nobody wants any more.
function hand() {
  while (queue.length) {
    const free = crew.find(({ ready, job }) => ready && !job);
    if (free) {
      const job = free.job = queue.shift();
      free.worker.postMessage({ id: job.id, ...job.message });
      job.begun = Date.now();
      job.onBegin?.();
      continue;
    }
    const idle = queue[0].first && crew.every(({ ready }) => ready) && crew.find(({ job }) => job.dropped);
    if (idle) { dismiss(idle); bring(); }
    return;
  }
}
// `first` is for what someone is waiting for. The rest can wait until the players are free.
export function request(message, { first = false, onBegin } = {}) {
  const job = { id: nextId += 1, message, first, onBegin };
  job.result = new Promise((resolve) => { job.settle = (result) => { job.settled = true; job.took = Date.now() - job.begun; resolve(result); }; });
  enqueue(job);
  return job;
}
function enqueue(job) {
  const at = job.first ? queue.findIndex((other) => !other.first) : -1;
  queue.splice(at < 0 ? queue.length : at, 0, job);
  hand();
}
export function hurry(job) {
  if (job.first) return;
  job.first = true;
  if (queue.includes(job)) { queue.splice(queue.indexOf(job), 1); enqueue(job); }
}
export function drop(job) {
  if (job.settled) return;
  job.dropped = true;
  if (queue.includes(job)) queue.splice(queue.indexOf(job), 1);
  job.settle({ error: 'dropped' });
}
export const spare = () => crew.some(({ ready, job }) => ready && !job);
export const ask = (message, options) => request(message, options).result;
export function start(listener) { tell = listener; if (!crew.length) bring(); }
