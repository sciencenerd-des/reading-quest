const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
const read = name => fs.readFileSync(path.join(root, name), "utf8");
const engine = read("assets/engine.js");
const visitor = read("assets/visitor.js");
const KEY = "reading-quest-device-log:v1";
const PENDING = "reading-quest-pending";

function boot({ values = new Map(), confirm = true, failSave = false } = {}) {
  const nodes = new Map();
  const accesses = [];
  let fields = {};
  const node = () => ({
    listeners: {}, children: [], textContent: "", hidden: false,
    addEventListener(name, cb) { this.listeners[name] = cb; },
    replaceChildren() { this.children = []; },
    append(child) { this.children.push(child); },
    reset() {},
    set innerHTML(_) { throw Error("User content must be written as text"); },
  });
  const get = id => {
    if (!nodes.has(id)) nodes.set(id, node());
    return nodes.get(id);
  };
  const context = vm.createContext({
    window: { addEventListener() {}, confirm: () => confirm },
    document: { getElementById: get, createElement: node },
    FormData: class { get(name) { return fields[name]; } },
    localStorage: {
      getItem(key) { accesses.push(key); return values.get(key) ?? null; },
      setItem(key, value) {
        accesses.push(key);
        if (failSave) throw Error("Quota exceeded");
        values.set(key, value);
      },
      removeItem(key) { accesses.push(key); values.delete(key); },
    },
    fetch() { throw Error("Visitor mode must not fetch data"); },
  });
  vm.runInContext(engine, context);
  vm.runInContext(visitor, context);
  return {
    get, accesses,
    submit(form) {
      fields = form;
      get("device-form").listeners.submit({ preventDefault() {} });
    },
    clear() { get("device-clear").listeners.click(); },
  };
}

test("explicit visitor entry point has no network or public-data dependencies", () => {
  assert.match(read("index.html"), /href="visitor\.html"/);
  const html = read("visitor.html");
  assert.match(html, /connect-src 'none'; form-action 'none'/);
  assert.doesNotMatch(html, /data\/reading\.json|https?:\/\/|assets\/app\.js/);
});

test("visitor starts empty even if the published owner's pending queue exists", () => {
  const values = new Map([[PENDING, '[{"pages":999}]']]);
  const page = boot({ values });
  assert.match(page.get("device-progress").textContent, /^0 pages · 0 minutes/);
  assert.equal(page.get("device-inputs").disabled, false);
  assert.equal(values.has(KEY), false);
  assert.deepEqual([...new Set(page.accesses)], [KEY]);
});

test("valid entry is kept local, restored on reload and displayed literally", () => {
  const values = new Map();
  const title = "<b>Example title</b>";
  const page = boot({ values });
  page.submit({ title, pages: "12", minutes: "20" });
  assert.match(page.get("device-status").textContent, /saved on this device/i);
  assert.equal(JSON.parse(values.get(KEY))[0].title, title);
  const next = boot({ values });
  assert.match(next.get("device-progress").textContent, /^12 pages · 20 minutes · 1-day streak/);
  assert.ok(next.get("device-history").children[0].textContent.includes(title));
});

test("invalid input and failed storage writes do not record a session", () => {
  const values = new Map();
  const page = boot({ values });
  for (const fields of [{ pages: 0 }, { pages: -1 }, { minutes: "1.5" }, { pages: 10001 }]) page.submit(fields);
  assert.equal(values.has(KEY), false);
  const failing = boot({ values, failSave: true });
  failing.submit({ pages: 1 });
  assert.match(failing.get("device-status").textContent, /Could not save/);
  assert.equal(values.has(KEY), false);
});

test("confirmed deletion clears only the visitor key", () => {
  const values = new Map([[PENDING, "owner-pending"], ["other-app", "other"]]);
  const page = boot({ values, confirm: false });
  page.submit({ minutes: 20 });
  page.clear();
  assert.ok(values.has(KEY));
  boot({ values }).clear();
  assert.deepEqual([...values], [[PENDING, "owner-pending"], ["other-app", "other"]]);
});

test("unreadable local storage is not overwritten on load or submit", () => {
  const values = new Map([[KEY, "{broken"]]);
  const page = boot({ values });
  assert.ok(page.get("device-inputs").disabled);
  page.submit({ pages: 1 });
  assert.equal(values.get(KEY), "{broken");
});
