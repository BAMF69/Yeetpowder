// ---------------------------------------------------------------------------
// mixamo_download.js (generated from tools/mixamo/download_template.js by tools/mixamo/grid.py: edit the template)
// Purpose : Downloads exactly the Mixamo clips data/animation_grid.json asks for, one by one, in your own signed-in
//           browser. Paste it into the console (F12) on mixamo.com's Animations tab. Not a library scraper: it
//           searches each listed clip and downloads only the card whose title AND description match ("Title ::
//           Description" in the grid: titles repeat on Mixamo).
// Usage   : paste, Enter. mixamoGrid.status(), mixamoGrid.misses(), mixamoGrid.stop(), mixamoGrid.reset()
// Notes   : Adapted from the approach of krazyjakee's gist 1e3592856dd636b8043cc359ad9d66fc (it clicks the page like
//           a person; no API calls, no tokens). Mixamo's page is undocumented and changes. Tested 2026-11-29 while
//           signed out: the search and card matching (find) for all the grid's clips. NOT tested: the preview, In
//           Place and download-dialog selectors (from the gist; downloading needs a signed-in account). If a step
//           fails, it logs which one, skips the clip and moves on. Export: FBX Binary, Without Skin, 30 fps, no keyframe reduction, In Place where the clip has it.
//           Progress survives a reload (localStorage "yeetpowder-mixamo-grid").
// Authored: Written with Claude (Opus 5.5, claude-opus-5-5), 2026-11-29
// ---------------------------------------------------------------------------
(() => {
  const WANTED = [
  {
    "names": [
      "Idle :: Standing Idle"
    ],
    "inPlace": true
  },
  {
    "names": [
      "Walking :: Male Standard Walk"
    ],
    "inPlace": true
  },
  {
    "names": [
      "Running :: Running Forward Quickly"
    ],
    "inPlace": true
  },
  {
    "names": [
      "Walking Backwards :: Male Walk Backwards"
    ],
    "inPlace": true
  },
  {
    "names": [
      "Left Strafe Walking :: Strafe Walking To The Left"
    ],
    "inPlace": true
  },
  {
    "names": [
      "Right Strafe Walking :: Strafe Walking To The Right"
    ],
    "inPlace": true
  },
  {
    "names": [
      "Pistol Idle :: Ready Alert Two Hand Pistol Grip"
    ],
    "inPlace": true
  },
  {
    "names": [
      "Pistol Idle :: Idle With Aimed Pistol"
    ],
    "inPlace": true
  },
  {
    "names": [
      "Pistol Walk :: Walking With An Aimed Pistol"
    ],
    "inPlace": true
  },
  {
    "names": [
      "Pistol Run :: Running With A Pistol"
    ],
    "inPlace": true
  },
  {
    "names": [
      "Pistol Run :: Running With Aimed Pistol"
    ],
    "inPlace": true
  },
  {
    "names": [
      "Pistol Walk Backward :: Walking Backward With An Aimed Pistol"
    ],
    "inPlace": true
  },
  {
    "names": [
      "Pistol Strafe :: Strafe Left With An Aimed Pistol"
    ],
    "inPlace": true
  },
  {
    "names": [
      "Pistol Strafe :: Strafe Right With An Aimed Pistol"
    ],
    "inPlace": true
  },
  {
    "names": [
      "Rifle Idle :: Two Hand Lowered Gun Rifle Idle"
    ],
    "inPlace": true
  },
  {
    "names": [
      "Rifle Aiming Idle :: Rifle Standing Aiming Idle"
    ],
    "inPlace": true
  },
  {
    "names": [
      "Rifle Walk :: Walking With Rifle Down"
    ],
    "inPlace": true
  },
  {
    "names": [
      "Walking :: Walking While Aiming Rifle"
    ],
    "inPlace": true
  },
  {
    "names": [
      "Rifle Run :: Running With Rifle Down"
    ],
    "inPlace": true
  },
  {
    "names": [
      "Rifle Run :: Running With Rifle Aimed"
    ],
    "inPlace": true
  },
  {
    "names": [
      "Backwards Rifle Walk :: Walking Backwards With Rifle Down"
    ],
    "inPlace": true
  },
  {
    "names": [
      "Walking Backwards :: Walking Backwards While Aiming Rifle"
    ],
    "inPlace": true
  },
  {
    "names": [
      "Strafe Left :: Rifle Walk Strafe Left"
    ],
    "inPlace": true
  },
  {
    "names": [
      "Strafe :: Strafe Left While Aiming Rifle"
    ],
    "inPlace": true
  },
  {
    "names": [
      "Strafe Right :: Rifle Walk Strafe Right"
    ],
    "inPlace": true
  },
  {
    "names": [
      "Strafe :: Strafe Right With Rifle"
    ],
    "inPlace": true
  },
  {
    "names": [
      "Sword And Shield Idle :: Sword And Shield Idle"
    ],
    "inPlace": true
  },
  {
    "names": [
      "Sword And Shield Walk :: Sword And Shield Walk"
    ],
    "inPlace": true
  },
  {
    "names": [
      "Run With Sword :: Running With A Sword In The Right Hand"
    ],
    "inPlace": true
  },
  {
    "names": [
      "Sword And Shield Walk :: Sword And Shield Backward Walk"
    ],
    "inPlace": true
  },
  {
    "names": [
      "Sword And Shield Strafe :: Sword And Shield Left Strafe Walk"
    ],
    "inPlace": true
  },
  {
    "names": [
      "Sword And Shield Strafe :: Sword And Shield Right Strafe Walk"
    ],
    "inPlace": true
  },
  {
    "names": [
      "Jump :: Jump In Place"
    ],
    "inPlace": true
  },
  {
    "names": [
      "Falling Idle :: Mid-Air Falling Idle"
    ],
    "inPlace": true
  },
  {
    "names": [
      "Falling To Landing :: Landing From Falling Idle"
    ],
    "inPlace": true
  },
  {
    "names": [
      "Hard Landing :: Mid-Air Falling To A Hard Landing"
    ],
    "inPlace": true
  },
  {
    "names": [
      "Flying :: Flying Idle"
    ],
    "inPlace": true
  },
  {
    "names": [
      "Falling :: Falling In The Air Idle"
    ],
    "inPlace": true
  },
  {
    "names": [
      "Stand To Roll :: Dive Roll From Standing",
      "Sprinting Forward Roll :: Sprint To Forward Roll To Sprinting"
    ],
    "inPlace": true
  },
  {
    "names": [
      "Knocked Down :: Knocked Down To Stomach",
      "Sweep Fall :: Getting Feet Swept Out From Underneath And Falling"
    ],
    "inPlace": true
  },
  {
    "names": [
      "Getting Up :: Getting Up From Back",
      "Stand Up :: Standing Up From Back"
    ],
    "inPlace": true
  },
  {
    "names": [
      "Getting Up :: Getting Up From Stomach",
      "Standing Up :: Standing Up From Lying On Stomach"
    ],
    "inPlace": true
  },
  {
    "names": [
      "Kip Up :: Male Kip Up To Standing"
    ],
    "inPlace": true
  },
  {
    "names": [
      "Falling Back Death :: Dying Falling Backward"
    ],
    "inPlace": true
  },
  {
    "names": [
      "Falling Forward Death :: Dying Falling Forward"
    ],
    "inPlace": true
  },
  {
    "names": [
      "Flying Back Death :: Dying Flying Backward",
      "Dying :: Explosion From Behind"
    ],
    "inPlace": true
  },
  {
    "names": [
      "Death From Front Headshot :: Rifle Death From Front Headshot"
    ],
    "inPlace": true
  },
  {
    "names": [
      "Hit Reaction :: Hit Reaction"
    ],
    "inPlace": true
  },
  {
    "names": [
      "Standing React Large From Back :: Large Hit Reaction From The Back",
      "Getting Hit :: Getting Hit From Back"
    ],
    "inPlace": true
  },
  {
    "names": [
      "Stable Sword Inward Slash :: Inward Slashing With A Sword Standing Stable",
      "Sword And Shield Slash :: Sword And Shield Cross Slash"
    ],
    "inPlace": true
  },
  {
    "names": [
      "Stable Sword Outward Slash :: Outward Slashing With A Sword Standing Stable"
    ],
    "inPlace": true
  },
  {
    "names": [
      "Great Sword Slash :: Great Sword Downward Slash",
      "Standing Melee Attack Downward :: Downward Attack With Axe"
    ],
    "inPlace": true
  },
  {
    "names": [
      "Great Sword Jump Attack :: Great Sword Jump Attack From Run",
      "Sword And Shield Attack :: Sword And Shield Jump Attack"
    ],
    "inPlace": true
  },
  {
    "names": [
      "Sword And Shield Block :: Sword And Shield Idle To Block",
      "Sword And Shield Block Idle :: Sword And Shield Block Idle"
    ],
    "inPlace": true
  },
  {
    "names": [
      "Backflip :: Standing Backflip"
    ],
    "inPlace": true
  },
  {
    "names": [
      "Front Flip :: Big Front Flip",
      "Running Forward Flip :: Doing A Forward Flip While Running"
    ],
    "inPlace": true
  },
  {
    "names": [
      "Flip Kick :: Flipping Backwards To Kick"
    ],
    "inPlace": true
  },
  {
    "names": [
      "Cartwheel :: Male Doing A Cartwheel",
      "Macaco Side :: Capoeira Side Step Flip Escape"
    ],
    "inPlace": true
  },
  {
    "names": [
      "Shooting Gun :: Shooting Handgun",
      "Shooting :: Firing A Gun"
    ],
    "inPlace": true
  },
  {
    "names": [
      "Firing Rifle :: Firing A Rifle While Standing"
    ],
    "inPlace": true
  },
  {
    "names": [
      "Throw :: Throwing An Object From A Standard Pose",
      "Run And Throw Grenade :: Throw Grenade While Running"
    ],
    "inPlace": true
  },
  {
    "names": [
      "Reloading :: Gun Reload While Walking"
    ],
    "inPlace": true
  },
  {
    "names": [
      "Reloading :: Reloading Rifle While Standing",
      "Reload :: Walk While Reloading Rifle"
    ],
    "inPlace": true
  },
  {
    "names": [
      "Drawing Gun :: Drawing Gun From Lower Back",
      "Rifle Pull Out :: Pulling Out Rifle"
    ],
    "inPlace": true
  },
  {
    "names": [
      "Victory :: Celebrating After A Win",
      "Taunt :: Flexing Muscles"
    ],
    "inPlace": true
  },
  {
    "names": [
      "Landing :: Landing From Jump"
    ],
    "inPlace": true
  }
];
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
  /** A card as "title :: description" (lower case), the way the grid writes a clip. */
  const cardKey = (card) => {
    const l = card.innerText.split("\n").map((x) => x.trim()).filter(Boolean);
    const d = l.find((x) => x.startsWith("Description:"));
    return norm(l[0]) + " :: " + norm(d ? d.slice(12) : "");
  };
  const previewTitle = () => norm(document.querySelector(".product-preview-holder .product-nav h2")?.textContent);

  /**
   * The first of the item's clips with a card whose title and description both match: [clip, card], or throws.
   * Searches by the description (checked 2026-11-29: it puts the clip on the first page, where a title like
   * "Walking" has 190 results).
   */
  async function find(item) {
    for (const clip of item.names) {
      const [title, desc] = clip.split(" :: ");
      location.hash = `#/?page=1&query=${encodeURIComponent(desc || title)}&type=Motion%2CMotionPack`;
      await sleep(WAIT.between);
      const card = await until(() => {
        const list = cards();
        return list.length ? (list.find((c) => cardKey(c) === norm(title) + " :: " + norm(desc)) || "none") : null;
      }, WAIT.results, "search results").catch(() => "none");
      if (card !== "none") return [clip, card];
    }
    throw new Error("no card with these titles and descriptions");
  }

  async function one(item) {
    const [clip, card] = await find(item);
    item.name = clip;
    const target = norm(clip.split(" :: ")[0]);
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
