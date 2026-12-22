// The desktop bridge against a stand-in shell: what a reload, an open and a
// quit do to the project. Needs no browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const SOURCE = readFileSync(new URL('../src/native.js', import.meta.url), 'utf8');
const KEY = 'northstar-project';
const tick = () => new Promise(done => setTimeout(done, 10));

class Storage {
  data = new Map();
  getItem(key) { return this.data.has(key) ? this.data.get(key) : null; }
  setItem(key, value) { this.data.set(key, String(value)); }
  removeItem(key) { this.data.delete(key); }
  key(index) { return [...this.data.keys()][index] ?? null; }
  get length() { return this.data.size; }
}

const BOOT = {
  projects: [], settings: { keys: {} }, projectPath: '/p/old.northstar.json',
  project: { workspaceName: 'Old', points: [] }, openPath: ''
};

/** Load the bridge into one "page". Pass the same storage to model a reload. */
function load({ local = new Storage(), session = new Storage(), answers = {} } = {}) {
  class Page extends Storage {}
  Object.setPrototypeOf(local, Page.prototype);
  const calls = [];
  const page = {
    calls, local, session, reloads: 0,
    window: {
      __NORTHSTAR_BOOT__: structuredClone(BOOT),
      addEventListener() {},
      fetch: async () => null,
      __TAURI_INTERNALS__: {
        invoke: async (command, args) => {
          calls.push([command, args]);
          if (answers[command]) return answers[command](args);
          if (command === 'project_save') return { entry: { id: 'old', name: 'Old', path: BOOT.projectPath } };
          return null;
        }
      }
    }
  };
  page.window.localStorage = local;
  vm.runInNewContext(SOURCE, {
    window: page.window, localStorage: local, sessionStorage: session, Storage: Page,
    location: { reload: () => { page.reloads += 1; } },
    document: { readyState: 'complete', documentElement: { classList: { add() {} } }, getElementById: () => null },
    setTimeout, clearTimeout, console
  });
  return page;
}

const stored = page => JSON.parse(page.local.getItem(KEY));
const names = page => page.calls.map(([command]) => command);

test('a reload keeps the browser copy instead of replaying the startup project', () => {
  const first = load();
  first.local.setItem(KEY, JSON.stringify({ workspaceName: 'Newer', points: [] }));
  const second = load(first);
  assert.equal(stored(second).workspaceName, 'Newer');
});

test('New project stays empty after its reload', async () => {
  const first = load();
  first.window.northstarMenu('file.new');
  await tick();
  assert.equal(first.reloads, 1);
  assert.equal(load(first).local.getItem(KEY), null);
});

test('opening a file keeps every field', async () => {
  const project = {
    workspaceName: 'Lot', crsProject: 'EPSG:2226', boundaryName: 'North lot',
    points: [{ id: 1, name: 'Pin', lat: 38, lon: -121, symbol: 'flag', showLabel: true }]
  };
  const page = load({ answers: {
    project_open_path: () => ({ path: '/x.northstar', text: JSON.stringify({ format: 'NorthStar Project', project }) })
  } });
  page.window.northstarOpenPath('/x.northstar');
  await tick();
  assert.equal(page.reloads, 1);
  assert.deepEqual(stored(page), { ...project, points: [{ ...project.points[0], id: '1' }] });
});

test('a pending edit is written before another file is opened', async () => {
  const page = load({ answers: { project_open_path: () => ({ path: '/x.northstar', text: '{"points":[]}' }) } });
  page.window.localStorage.setItem(KEY, JSON.stringify({ workspaceName: 'Edited', points: [] }));
  page.window.northstarOpenPath('/x.northstar');
  await tick();
  const order = names(page);
  assert.ok(order.indexOf('project_save') > -1);
  assert.ok(order.indexOf('project_save') < order.indexOf('project_open_path'));
});

test('closing writes the pending edit, then quits', async () => {
  const page = load();
  page.window.localStorage.setItem(KEY, JSON.stringify({ workspaceName: 'Edited', points: [] }));
  await page.window.northstarClose();
  const order = names(page);
  assert.equal(page.calls.find(([c]) => c === 'project_save')[1].document.workspaceName, 'Edited');
  assert.ok(order.indexOf('project_save') < order.indexOf('app_quit'));
});

const restored = () => ({ path: BOOT.projectPath, text: '{"workspaceName":"Earlier","points":[]}' });

test('restoring the open project saves it first, then shows the old version', async () => {
  const page = load({ answers: { project_restore: restored } });
  await page.window.northstarFiles.restore(BOOT.projectPath, '123');
  const order = names(page);
  assert.ok(order.indexOf('project_save') > -1);
  assert.ok(order.indexOf('project_save') < order.indexOf('project_restore'));
  assert.equal(stored(page).workspaceName, 'Earlier');
  assert.equal(page.reloads, 1);
});

test('nothing is restored when the current version cannot be saved', async () => {
  const page = load({ answers: {
    project_save: () => { throw new Error('disk full'); },
    project_restore: restored
  } });
  await page.window.northstarFiles.restore(BOOT.projectPath, '123');
  assert.ok(!names(page).includes('project_restore'));
  assert.equal(page.reloads, 0);
});

test('an edit made while a restore runs does not overwrite it', async () => {
  let page;
  page = load({ answers: { project_restore: () => {
    page.window.localStorage.setItem(KEY, JSON.stringify({ workspaceName: 'Late', points: [] }));
    return restored();
  } } });
  await page.window.northstarFiles.restore(BOOT.projectPath, '123');
  await new Promise(done => setTimeout(done, 500));
  assert.equal(names(page).filter(name => name === 'project_save').length, 1);
  assert.equal(stored(page).workspaceName, 'Earlier');
});
