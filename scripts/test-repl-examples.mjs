import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repl = resolve(root, 'public/labs/repl');
const examplesDir = resolve(repl, 'examples');

// Load the real tuning bank and parser. The bank reads its catalog with a
// synchronous XHR; answer it from the file on disk. Arrays the parser returns
// belong to the vm realm, so copy them before deepEqual.
function loadParser() {
  const context = { console };
  context.window = context;
  context.self = context;
  context.XMLHttpRequest = class {
    open(_method, url) { this.url = url; }
    send() {
      const path = String(this.url).replace(/^\.\//, '').replace(/\?.*$/, '');
      this.responseText = readFileSync(resolve(repl, path), 'utf8');
      this.status = 200;
    }
  };
  vm.createContext(context);
  for (const file of ['tunings/bank.js', 'dsl.js']) {
    vm.runInContext(readFileSync(resolve(repl, file), 'utf8'), context, { filename: file });
  }
  return context.ReplDSL;
}

const DSL = loadParser();
const voices = (src) => {
  const result = DSL.parse(src);
  assert.ok(result.ok, JSON.stringify(result.errors));
  return [...result.program.blocks].map((block) => block.voice + (block.drumSample ? `[pick ${block.drumSample.name}]` : ''));
};

test('every bundled example evaluates without parse errors', () => {
  const files = readdirSync(examplesDir).filter((file) => file.endsWith('.txt'));
  assert.ok(files.length > 100);
  const failures = [];
  for (const file of files) {
    const result = DSL.parse(readFileSync(resolve(examplesDir, file), 'utf8'));
    if (!result.ok) failures.push(`${file}: ${result.errors.map((e) => `line ${e.line}: ${e.message}`).join('; ')}`);
  }
  assert.deepEqual(failures, []);
});

test('a sample voice written under a drum block starts its own block', () => {
  assert.deepEqual(voices('drum k h s h\nkit rock\nsample snm-* . tub-* .'), ['drum', 'sample']);
  assert.deepEqual(voices('drum k h s h\nkit rock\nsample snm-*'), ['drum', 'sample']);
  assert.deepEqual(voices('drum k h s h\nkit rock\nsample tub-01'), ['drum', 'sample']);
});

test('only pick pins a drum hit to one sample', () => {
  assert.deepEqual(voices('drum k h s h\nkit 808\npick wa808-k-0001'), ['drum[pick wa808-k-0001]']);
  const stray = DSL.parse('sample tub-01\npick wa808-k-0001');
  assert.equal(stray.ok, false);
  assert.match(stray.errors[0].message, /pick is only valid inside drum blocks/);
});
