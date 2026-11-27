// A performance readout (F3), to find out where a slow frame goes on the player's own machine. Shift+F3 switches
// the torches' shadows off and on, to compare. Off, it costs nothing: it only wraps the frame while shown.
//  fps / worst:   from the browser's frame clock (what you see)
//  js:            the frame's own work (world.frame), median and 95th percentile
//  +gpu:          the same with the GPU made to finish its drawing (gl.finish), so the difference is the GPU's
//  calls / tris:  draw calls and triangles in a frame (shadow passes included)
//  shadows:       lights drawing shadow maps (6 passes each), of them torches'
//  compiles:      shaders linked in the last 10 s (each can hold a frame up)

export function togglePerfHud(world) {
  const H = world.perfHud ||= make(world);
  H.on = !H.on; H.el.hidden = !H.on;
  const R = world.renderer;
  R.info.autoReset = !H.on;
  if (H.on) { H.ft = []; H.fg = []; H.iv = []; H.calls = []; H.tris = []; H.last = 0; }
}

export function toggleFixShadows(world) {
  world.noFixShadow = !world.noFixShadow;
  world.fixShadow?.forEach((s) => { s.L.castShadow = !world.noFixShadow && world.look?.fixtures !== false; });
  return world.noFixShadow;
}

function make(world) {
  const el = document.createElement("div"); el.id = "perfhud";
  el.style.cssText = "position:fixed;left:10px;bottom:10px;z-index:99;font:11px/1.45 ui-monospace,Menlo,monospace;color:#cfd3cf;background:rgba(0,0,0,.72);padding:6px 9px;white-space:pre;pointer-events:none";
  el.hidden = true; document.body.appendChild(el);
  const H = { el, on: false, ft: [], fg: [], iv: [], calls: [], tris: [], links: [], last: 0 };
  const R = world.renderer, gl = R.getContext();
  const link = gl.linkProgram.bind(gl);
  gl.linkProgram = (p) => { H.links.push(performance.now()); return link(p); };
  const f0 = world.frame.bind(world);
  world.frame = function () {
    if (!H.on) return f0();
    const t0 = performance.now();
    if (H.last) H.iv.push(t0 - H.last); H.last = t0;
    R.info.reset();
    f0();
    const t1 = performance.now(); gl.finish(); const t2 = performance.now();
    H.ft.push(t1 - t0); H.fg.push(t2 - t0); H.calls.push(R.info.render.calls); H.tris.push(R.info.render.triangles);
    for (const a of [H.ft, H.fg, H.iv, H.calls, H.tris]) if (a.length > 120) a.shift();
    if (!(t2 - (H.shown || 0) < 250)) { H.shown = t2; show(world, H); }
  };
  return H;
}

const q = (a, p) => { if (!a.length) return 0; const s = a.slice().sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(s.length * p))]; };

function show(world, H) {
  const now = performance.now(); H.links = H.links.filter((t) => now - t < 10000);
  const ivMed = q(H.iv, .5), fps = ivMed ? 1000 / ivMed : 0;
  let sh = 0, shFix = 0; world.scene.traverse((o) => { if (o.isLight && o.castShadow && o.intensity > 0) { sh++; if (world.fixShadow?.some((s) => s.L === o)) shFix++; } });
  let burn = 0, seen = 0; for (const c of world.chunks) for (const f of c.fixtures || []) { if (f.on > .5) { burn++; if (f.v > .3) seen++; } }
  const mem = performance.memory ? (performance.memory.usedJSHeapSize / 1048576).toFixed(0) + " MB" : "-";
  H.el.textContent =
    `fps ${fps.toFixed(0)}   worst ${q(H.iv, 1).toFixed(0)} ms\n` +
    `js ${q(H.ft, .5).toFixed(1)} / ${q(H.ft, .95).toFixed(1)} ms   +gpu ${q(H.fg, .5).toFixed(1)} / ${q(H.fg, .95).toFixed(1)} ms\n` +
    `calls ${q(H.calls, .5)}   tris ${(q(H.tris, .5) / 1000).toFixed(0)}k   view ${world.rt?.width}x${world.rt?.height}\n` +
    `shadows ${sh} (torches ${shFix}${world.noFixShadow ? ", off: Shift+F3" : ""})   torches lit ${burn}, in view ${seen}\n` +
    `compiles ${H.links.length} in 10 s   floors waiting ${world.floorJobs?.size || 0}   heap ${mem}`;
}
