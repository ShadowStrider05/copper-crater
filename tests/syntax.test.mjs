// Every game file must load as a module in a browser. A name declared twice at the top of a file (two merges both
// adding a SUPPORT, say) is a syntax error that stops the whole game at the loading screen, and the other tests,
// which import only some files, can miss it. This parses every file the way the browser does.
import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const dirs = ['public/js', 'lobby'];
test('every game file parses as a module', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ccsyn-')), bad = [];
  for (const d of dirs) for (const f of fs.readdirSync(path.join(root, d)).filter(f => f.endsWith('.js'))) {
    const t = path.join(tmp, f.replace(/\.js$/, '.mjs')); fs.copyFileSync(path.join(root, d, f), t);
    try { execFileSync(process.execPath, ['--check', t], { stdio: 'pipe' }); }
    catch (e) { bad.push(`${d}/${f}: ${String(e.stderr).split('\n').filter(l => /Error/.test(l))[0] || 'failed'}`); }
  }
  fs.rmSync(tmp, { recursive: true, force: true });
  assert.deepStrictEqual(bad, []);
});
