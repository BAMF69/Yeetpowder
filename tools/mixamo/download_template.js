// ---------------------------------------------------------------------------
// mixamo_download.js (generated from tools/mixamo/download_template.js by tools/mixamo/grid.py: edit the template)
// Purpose : Downloads exactly the Mixamo clips data/animation_grid.json asks for, one by one, in your own signed-in
//           browser. Paste it into the console (F12) on mixamo.com's Animations tab. Not a library scraper: it
//           searches each listed name and downloads only a card whose title matches it exactly.
// Usage   : paste, Enter. mixamoGrid.status(), mixamoGrid.misses(), mixamoGrid.stop(), mixamoGrid.reset()
// Notes   : Adapted from the approach of krazyjakee's gist 1e3592856dd636b8043cc359ad9d66fc (it clicks the page like
//           a person; no API calls, no tokens). Mixamo's page is undocumented and changes: the selectors below were
//           taken from that gist and are NOT tested here. If a step fails, it logs which one, skips the clip and moves
//           on. Export: FBX Binary, Without Skin, 30 fps, no keyframe reduction, In Place where the clip has it.
//           Progress survives a reload (localStorage "yeetpowder-mixamo-grid").
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5), 2026-11-29
// ---------------------------------------------------------------------------
(() => {
  const WANTED = /*__WANTED__*/[];
  const KEY = "yeetpowder-mixamo-grid";
  const WAIT = { results: 20000, preview: 20000, modal: 15000, afterDownload: 9000, between: 1500 };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const norm = (s) => (s || "").trim().replace(/\s+/g, " ").toLowerCase();
  const state = (() => {
    try { return JSON.parse(localStorage.getItem(KEY)) || { done: [], misses: [] }; } catch { return { done: [], misses: [] }; }
  })();
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* private window */ } };
  let stopped = false;

  async function until(test, ms, what) {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (stopped) throw new Error("stopped");
      const v = test();
      if (v) return v;
      await sleep(200);
    }
    throw new Error(`timed out waiting for ${what}`);
  }
  function click(el) {
    for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]) {
      el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window }));
    }
  }
  function pick(select, patterns) {
    const opt = [...select.options].find((o) => patterns.some((p) => p.test(o.textContent)));
    if (!opt) return false;
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(select, opt.value);
    select.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  }
  const cards = () => [...document.querySelectorAll(".product-results-holder .product-list .product-animation")];
  const cardTitle = (card) => norm(card.innerText.split("\n").find((l) => l.trim()) || "");
  const previewTitle = () => norm(document.querySelector(".product-preview-holder .product-nav h2")?.textContent);

  /** The first of the item's names with a card of exactly that title: [name, card], or throws. */
  async function find(item) {
    for (const name of item.names) {
      location.hash = `#/?page=1&query=${encodeURIComponent(name)}&type=Motion%2CMotionPack`;
      await sleep(WAIT.between);
      const card = await until(() => {
        const list = cards();
        return list.length ? (list.find((c) => cardTitle(c) === norm(name)) || "none") : null;
      }, WAIT.results, "search results").catch(() => "none");
      if (card !== "none") return [name, card];
    }
    throw new Error("no card with any of these exact titles");
  }

  async function one(item) {
    const [name, card] = await find(item);
    item.name = name;
    const target = norm(name);
    click(card.querySelector("img") || card);
    await until(() => previewTitle() === target, WAIT.preview, "the preview");
    const inplace = document.querySelector('input[name="inplace"]');
    if (inplace && inplace.checked !== item.inPlace) { click(inplace); await sleep(600); }
    const download = [...document.querySelectorAll(".product-preview-holder .editor-sidebar .sidebar-header button")]
      .find((b) => /download/i.test(b.textContent));
    if (!download) throw new Error("no Download button in the preview");
    click(download);
    const modal = await until(() => document.querySelector(".modal-dialog, [role=dialog]"), WAIT.modal, "the download dialog");
    const selects = [...modal.querySelectorAll("select")];
    const want = [[/fbx binary/i], [/without skin/i], [/^\s*30\b/], [/^\s*none\s*$/i, /no keyframe reduction/i]];
    for (const patterns of want) {
      if (!selects.some((s) => pick(s, patterns))) console.warn(`[mixamoGrid] ${item.name}: option ${patterns[0]} not found, kept Mixamo's`);
    }
    await sleep(600);
    const go = [...modal.querySelectorAll("button")].find((b) => /download/i.test(b.textContent));
    if (!go) throw new Error("no Download button in the dialog");
    click(go);
    await until(() => !document.querySelector(".modal-dialog, [role=dialog]"), WAIT.modal, "the dialog to close").catch(() => {});
    await sleep(WAIT.afterDownload);
  }

  async function run() {
    const todo = WANTED.filter((w) => !w.names.some((n) => state.done.includes(n)));
    console.log(`[mixamoGrid] ${todo.length} to go (${state.done.length} done). mixamoGrid.stop() stops.`);
    for (const item of todo) {
      if (stopped) break;
      try {
        await one(item);
        state.done.push(item.name);
        state.misses = state.misses.filter((m) => m.name !== item.names[0]);
        console.log(`[mixamoGrid] got ${item.name}`);
      } catch (err) {
        if (stopped) break;
        state.misses = state.misses.filter((m) => m.name !== item.names[0]).concat({ name: item.names[0], tried: item.names.join(" / "), why: String(err.message || err) });
        console.warn(`[mixamoGrid] missed ${item.names.join(" / ")}: ${err.message || err}`);
      }
      save();
    }
    console.log(`[mixamoGrid] finished: ${state.done.length} downloaded, ${state.misses.length} missed. mixamoGrid.misses() lists them.`);
  }

  window.mixamoGrid = {
    status: () => ({ wanted: WANTED.length, done: state.done.length, missed: state.misses.length }),
    misses: () => { console.table(state.misses); return state.misses; },
    stop: () => { stopped = true; },
    reset: () => { state.done = []; state.misses = []; save(); },
  };
  run();
})();
