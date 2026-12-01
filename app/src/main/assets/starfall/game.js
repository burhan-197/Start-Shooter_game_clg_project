// STARFALL - canvas space shooter
// one file, no libraries. pools for bullets/particles, sprites pre-rendered.
"use strict";

// utils
const TAU = Math.PI * 2;
let R = Math.random; // gameplay RNG
const rand = (a, b) => a + R() * (b - a);
// cosmetic rand: particles, trails, dust, stars, sky-baking and scenery
// placement. Deliberately NOT on the seeded stream - in Daily mode the
// seeded stream belongs to gameplay (spawns, drops) alone, so every
// player gets the same run no matter how many particles their frame
// rate happened to spawn.
const mrand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const $ = (id) => document.getElementById(id);
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// safe storage (never throws, private-mode safe)
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v === null || v === undefined ? d : v; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} },
};

// dom
const canvas = $("game");
const ctx = canvas.getContext("2d");
const scoreEl = $("score"), bestEl = $("best"), livesEl = $("lives");
const waveEl = $("wave"), waveFill = $("waveFill");
const bossBar = $("bossBar"), bossFill = $("bossFill"), bossNameEl = $("bossName");
const banner = $("banner"), bannerTitle = $("bannerTitle"), bannerSub = $("bannerSub");
const healthWrap = $("healthWrap"), healthFill = $("healthFill");
const hud = $("hud"), bombBtn = $("bombBtn");
const chipsEl = $("chips"), wpipsEl = $("wpips");
const startScreen = $("startScreen"), pauseScreen = $("pauseScreen"), overScreen = $("gameOverScreen");
const btnStart = $("btnStart"), btnRestart = $("btnRestart"), btnResume = $("btnResume");
const btnRestartP = $("btnRestartP"), btnQuit = $("btnQuit");
const btnMute = $("btnMute"), btnPause = $("btnPause");
const volSlider = $("volSlider"), motionChk = $("motionChk");
const sprintChipEl = $("sprintChip");

// viewport (css px; ctx scaled by dpr)
let W = 0, H = 0, DPR = 1;
let PART_SCALE = 1; // particle budget: trimmed on small screens (set in resize)
let skyCv = null, skyPrevCv = null, vigCv = null;

function resize() {
  W = window.innerWidth; H = window.innerHeight;
  const smallScreen = Math.min(W, H) < 560;
  // phones: 1.5x backing store instead of 2x - ~44% fewer pixels to
  // shade per frame, indistinguishable at game speed
  DPR = Math.min(window.devicePixelRatio || 1, smallScreen ? 1.5 : 2);
  PART_SCALE = smallScreen ? 0.6 : 1;
  canvas.width = Math.round(W * DPR);
  canvas.height = Math.round(H * DPR);
  canvas.style.width = W + "px";
  canvas.style.height = H + "px";
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  buildBackdrops();
  initStars();
  initDust();
  // the moon-planet is placed here, not at script load: at load W is
  // still 0, which used to pin its first position to the top-left
  if (!moonBody.init) { resetMoonBody(false); moonBody.init = true; }
  else moonBody.x = clamp(moonBody.x, moonBody.size, Math.max(moonBody.size + 1, W - moonBody.size));
  if (!S.running) { initGalaxies(); } // mid-run resizes must not reshuffle the sky
  player.x = clamp(player.x || W / 2, 24, W - 24);
  player.y = clamp(player.y || H - 110, H * 0.22, H - 60);
}

// audio (all synthesized, no files)
const AudioCtx = window.AudioContext || window.webkitAudioContext;
let AC = null, master = null, musicGain = null;
let muted = store.get("sfMuted", "0") === "1";
const savedVol = parseFloat(store.get("sfVol", "1"));
let volume = Number.isFinite(savedVol) ? Math.min(1, Math.max(0, savedVol)) : 1; // 0 is a real setting
let reduceMotion = store.get("sfMotion", "0") === "1";

function initAudio() {
  if (AC || !AudioCtx) return;
  try {
    AC = new AudioCtx();
    master = AC.createGain();
    master.gain.value = muted ? 0 : 0.28 * volume;
    master.connect(AC.destination);
    musicGain = AC.createGain();
    musicGain.gain.value = 0.5;
    musicGain.connect(master);
  } catch (e) { AC = null; }
}
function tone(freq, dur, type, vol, slideTo, dest) {
  if (!AC || muted) return;
  const t = AC.currentTime;
  const o = AC.createOscillator(), g = AC.createGain();
  o.type = type || "square";
  o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t + dur);
  g.gain.setValueAtTime(vol || 0.12, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g); g.connect(dest || master);
  o.start(t); o.stop(t + dur + 0.02);
}
function noise(dur, vol, freq, q, dest) {
  if (!AC || muted) return;
  const n = Math.floor(AC.sampleRate * dur);
  const buf = AC.createBuffer(1, n, AC.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
  const src = AC.createBufferSource(); src.buffer = buf;
  const f = AC.createBiquadFilter(); f.type = "bandpass";
  f.frequency.value = freq || 1000; f.Q.value = q || 1;
  const g = AC.createGain();
  const t = AC.currentTime;
  g.gain.setValueAtTime(vol || 0.1, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  src.connect(f); f.connect(g); g.connect(dest || master);
  src.start(t);
}
const sfx = {
  shoot()      { tone(880, 0.07, "square", 0.05); tone(1320, 0.05, "sawtooth", 0.03); },
  shootUp()    { tone(1050, 0.05, "square", 0.05); tone(1600, 0.04, "sawtooth", 0.03); },
  laser()      { tone(180, 0.16, "sawtooth", 0.07, 1400); },
  spread()     { noise(0.08, 0.06, 1600); tone(520, 0.06, "square", 0.04, 300); },
  missile()    { noise(0.16, 0.05, 900); tone(300, 0.14, "sawtooth", 0.03, 720); },
  pick()       { tone(660, 0.08, "sine", 0.07); setTimeout(() => tone(990, 0.1, "sine", 0.07), 60); },
  evolve()     { if (!AC || muted) return; [392, 523, 659, 784, 1047].forEach((f, i) => setTimeout(() => tone(f, 0.16, "triangle", 0.09), i * 70)); },
  hit()        { tone(320, 0.08, "square", 0.09); noise(0.05, 0.05, 2200); },
  kill(streak) { const p = 300 + Math.min(streak, 24) * 22; tone(p, 0.09, "square", 0.055, p * 1.6); },
  boomS()      { noise(0.25, 0.13, 900); tone(160, 0.18, "sawtooth", 0.09, 60); },
  boomB()      { noise(0.55, 0.18, 480); tone(90, 0.45, "sawtooth", 0.13, 35); },
  bomb()       { noise(0.9, 0.22, 300); tone(70, 0.8, "sawtooth", 0.16, 30); tone(1200, 0.3, "sine", 0.08, 200); },
  hurt()       { noise(0.2, 0.14, 1400); tone(220, 0.16, "square", 0.11, 90); },
  power()      { if (!AC || muted) return; const t = AC.currentTime;
                 [440, 660, 990].forEach((f, i) => setTimeout(() => tone(f, 0.12, "sine", 0.1), i * 70)); },
  life()       { if (!AC || muted) return; [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => tone(f, 0.14, "sine", 0.09), i * 80)); },
  graze()      { tone(2400, 0.05, "sine", 0.06, 3200); },
  comboUp(m)   { tone(500 + m * 90, 0.09, "triangle", 0.09, 900 + m * 120); },
  eshoot()     { tone(210, 0.09, "sawtooth", 0.035, 140); },
  warn()       { if (!AC || muted) return; for (let i = 0; i < 3; i++) setTimeout(() => { tone(110, 0.22, "sawtooth", 0.12, 70); }, i * 280); },
  waveClear()  { if (!AC || muted) return; [523, 659, 784, 1047, 1319].forEach((f, i) => setTimeout(() => tone(f, 0.18, "sine", 0.08), i * 90)); },
  over()       { if (!AC || muted) return; [400, 340, 280, 180].forEach((f, i) => setTimeout(() => tone(f, 0.28, "sawtooth", 0.1, f * 0.7), i * 160)); },
  start()      { if (!AC || muted) return; [262, 392, 523, 784].forEach((f, i) => setTimeout(() => tone(f, 0.12, "square", 0.07), i * 70)); },
  pause()      { tone(500, 0.08, "sine", 0.07, 300); },
  click()      { tone(700, 0.05, "sine", 0.06); },
};

// adaptive procedural music: intensity follows combo + boss
const music = { step: 0 };
const BASSLINE = [55, 55, 65.41, 55, 49, 49, 58.27, 73.42]; // A F G-ish movement
const ARPNOTES = [220, 261.63, 329.63, 440, 523.25, 440, 329.63, 261.63];
function musicStep() {
  if (!AC || muted || !S.running || S.paused) return;
  const inten = clamp(S.mult / 8 * 0.45 + (S.boss ? 0.45 : 0) + Math.min(0.22, S.wave * 0.014), 0.1, 1);
  const st = music.step % 16;
  const bar = Math.floor(music.step / 16) % BASSLINE.length;
  // bass pulse every 4 steps
  if (st % 4 === 0) tone(BASSLINE[bar], 0.5, "triangle", 0.05 + inten * 0.03, BASSLINE[bar] * 0.99, musicGain);
  // hats on off-beats once things heat up
  if (inten > 0.35 && st % 2 === 1) noise(0.03, 0.018, 8000, 2, musicGain);
  // arp when combo is rolling
  if (inten > 0.6 && st % 2 === 0) {
    const n = ARPNOTES[(st / 2 + bar * 3) % ARPNOTES.length | 0];
    tone(n, 0.16, "sine", 0.028, undefined, musicGain);
  }
  // boss lead: urgent octave stabs
  if (S.boss && st % 8 === 6) {
    const n = ARPNOTES[(bar * 5 + 2) % ARPNOTES.length | 0] * 2;
    tone(n, 0.22, "square", 0.03, n * 0.97, musicGain);
  }
  music.step++;
}
setInterval(musicStep, 190);

// haptics + wake lock (guarded)
function buzz(p) {
  try { const n = typeof navigator !== "undefined" ? navigator : null; if (n && n.vibrate) n.vibrate(p); } catch (e) {}
}
let wakeLock = null;
async function lockScreen() {
  try {
    const n = typeof navigator !== "undefined" ? navigator : null;
    if (n && "wakeLock" in n && !wakeLock) {
      wakeLock = await n.wakeLock.request("screen");
      wakeLock.addEventListener("release", () => { wakeLock = null; });
    }
  } catch (e) {}
}
function unlockScreen() { try { if (wakeLock) { wakeLock.release(); wakeLock = null; } } catch (e) {} }

// sprites (pre-rendered once; blitted per frame)
const SS = 2; // supersample for crispness
function makeSprite(w, h, drawFn, flash) {
  const c = document.createElement("canvas");
  c.width = Math.ceil(w * SS); c.height = Math.ceil(h * SS);
  const g = c.getContext("2d");
  g.scale(SS, SS); g.translate(w / 2, h / 2);
  drawFn(g);
  if (flash) {
    g.globalCompositeOperation = "source-in";
    g.fillStyle = "#ffffff";
    g.fillRect(-w / 2, -h / 2, w, h);
  }
  return { c, w, h };
}
function blit(s, x, y, rot) {
  if (rot) { ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.drawImage(s.c, -s.w / 2, -s.h / 2, s.w, s.h); ctx.restore(); }
  else ctx.drawImage(s.c, x - s.w / 2, y - s.h / 2, s.w, s.h);
}
function blitS(s, x, y, sc, rot) { // scaled blit (mini-bosses)
  ctx.save(); ctx.translate(x, y); ctx.scale(sc, sc);
  if (rot) ctx.rotate(rot);
  ctx.drawImage(s.c, -s.w / 2, -s.h / 2, s.w, s.h);
  ctx.restore();
}
function glowSprite(size, color, core) {
  return makeSprite(size, size, (g) => {
    const gr = g.createRadialGradient(0, 0, 0, 0, 0, size / 2);
    gr.addColorStop(0, core || "#ffffff");
    gr.addColorStop(0.35, color);
    gr.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = gr;
    g.fillRect(-size / 2, -size / 2, size, size);
  });
}

const SPR = {};

// sprite images (PNGs in ./sprites/). w/h = draw size on screen.
// if a file is missing the canvas-drawn sprite from buildSprites() is used instead.
const IMG_SPRITES = {
  player:    { file: "sprites/player.png",      w: 50,  h: 47,  glow: "rgba(34,211,238,0.55)" },
  drone:     { file: "sprites/drone.png",       w: 22,  h: 26,  glow: "rgba(192,132,252,0.50)" },
  basic:     { file: "sprites/basic.png",       w: 40,  h: 43,  glow: "rgba(255,0,255,0.45)" },
  fast:      { file: "sprites/fast.png",        w: 48,  h: 37,  glow: "rgba(163,230,53,0.45)" },
  tank:      { file: "sprites/tank.png",        w: 46,  h: 49,  glow: "rgba(251,146,60,0.45)" },
  diver:     { file: "sprites/diver.png",       w: 34,  h: 39,  glow: "rgba(251,113,133,0.45)" },
  sniper:    { file: "sprites/sniper.png",      w: 26,  h: 38,  glow: "rgba(125,211,252,0.55)" },
  splitter:  { file: "sprites/splitter.png",    w: 40,  h: 40,  glow: "rgba(253,186,116,0.45)" },
  minelayer: { file: "sprites/minelayer.png",   w: 54,  h: 46,  glow: "rgba(192,132,252,0.45)" },
  mine:      { file: "sprites/mine.png",        w: 32,  h: 32,  glow: "rgba(248,113,113,0.50)" },
  bossWarden:{ file: "sprites/boss-warden.png", w: 138, h: 136, glow: "rgba(248,113,113,0.50)" },
  bossLancer:{ file: "sprites/boss-lancer.png", w: 124, h: 124, glow: "rgba(192,132,252,0.50)" },
  bossHive:  { file: "sprites/boss-hive.png",   w: 102, h: 140, glow: "rgba(74,222,128,0.50)" },
  // projectiles: the art already carries its own glow, so no halo is
  // baked under these (art: true) - sizes match each art's proportions
  bullet:    { file: "sprites/bullet.png",      w: 9,   h: 27,  art: true },
  laser:     { file: "sprites/laser.png",       w: 17,  h: 36,  art: true },
  ebR:       { file: "sprites/eb-red.png",      w: 21,  h: 21,  art: true },
  ebM:       { file: "sprites/eb-magenta.png",  w: 25,  h: 25,  art: true },
  ebD:       { file: "sprites/eb-heavy.png",    w: 13,  h: 25,  art: true },
  ebT:       { file: "sprites/eb-rocket.png",   w: 13,  h: 29,  art: true },
  // hangar ships + their guns (player-facing art, points up)
  shipDart:    { file: "sprites/ship-dart.png",    w: 40, h: 52, glow: "rgba(103,232,249,0.50)" },
  shipBulwark: { file: "sprites/ship-bulwark.png", w: 44, h: 58, glow: "rgba(251,146,60,0.50)" },
  shipPhantom: { file: "sprites/ship-phantom.png", w: 44, h: 52, glow: "rgba(167,139,250,0.50)" },
  bulletDart:    { file: "sprites/bullet-dart.png",    w: 7,  h: 30, art: true },
  bulletBulwark: { file: "sprites/bullet-bulwark.png", w: 13, h: 30, art: true },
  bulletPhantom: { file: "sprites/bullet-phantom.png", w: 13, h: 26, art: true },
  bulletSpread:    { file: "sprites/bullet-spread.png",     w: 15, h: 15, art: true },
  bulletHoming:    { file: "sprites/bullet-homing.png",     w: 15, h: 42, art: true },
  bulletCannonEvo: { file: "sprites/bullet-cannon-evo.png", w: 21, h: 32, art: true },
  bulletSpreadEvo: { file: "sprites/bullet-spread-evo.png", w: 21, h: 21, art: true },
  bulletHomingEvo: { file: "sprites/bullet-homing-evo.png", w: 19, h: 50, art: true },
  shipLance:       { file: "sprites/ship-lance.png",        w: 52, h: 62, art: true },
  // carrier family (points down)
  carrier:   { file: "sprites/carrier.png",       w: 118, h: 162, glow: "rgba(239,68,68,0.40)" },
  cdrone:    { file: "sprites/carrier-drone.png", w: 30,  h: 30,  glow: "rgba(239,68,68,0.50)" },
  ebC:       { file: "sprites/bullet-carrier.png", w: 30, h: 30,  art: true },
};
const imgSpriteImgs = {};
function imageSprite(key) {
  const def = IMG_SPRITES[key], img = imgSpriteImgs[key];
  if (!def || !img || !img.complete || !img.naturalWidth) return null;
  // a soft coloured halo is baked UNDER the art, so each model sits in
  // the game's neon world instead of looking pasted on top of it
  // (projectile art already glows on its own - art: true skips the halo)
  const pad = def.art ? 2 : Math.round(Math.max(def.w, def.h) * 0.16);
  const W = def.w + pad * 2, H = def.h + pad * 2;
  const c = document.createElement("canvas");
  c.width = Math.ceil(W * SS); c.height = Math.ceil(H * SS);
  const g = c.getContext("2d");
  g.scale(SS, SS);
  if (!def.art) { g.shadowColor = def.glow; g.shadowBlur = pad * 0.9; }
  g.drawImage(img, pad, pad, def.w, def.h);
  g.drawImage(img, pad, pad, def.w, def.h); // second pass: stronger halo
  if (def.art) {
    // projectile art carries its own glow, but in the source files the
    // glow runs right up to the image edge and is cut off flat there.
    // Fade alpha out at the borders so every glow ends softly.
    g.globalCompositeOperation = "destination-out";
    const f = Math.min(def.w, def.h) * 0.22;
    const fade = (x0, y0, x1, y1) => {
      const gr = g.createLinearGradient(x0, y0, x1, y1);
      gr.addColorStop(0, "rgba(0,0,0,1)"); gr.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = gr; g.fillRect(pad, pad, def.w, def.h);
    };
    fade(pad, pad, pad + f, pad);
    fade(pad + def.w, pad, pad + def.w - f, pad);
    fade(pad, pad, pad, pad + f);
    fade(pad, pad + def.h, pad, pad + def.h - f);
    g.globalCompositeOperation = "source-over";
  }
  return { c, w: W, h: H };
}
function applyImageSprites(onlyKey) {
  // on image load, only that one sprite is (re)built; a full pass runs
  // only when buildSprites() rebuilds everything (e.g. after fonts)
  const keys = onlyKey ? [onlyKey] : Object.keys(IMG_SPRITES);
  for (const key of keys) {
    const s = imageSprite(key);
    if (!s) continue;
    SPR[key] = s;
    if (SPR[key + "F"]) { // ships only: refresh the white hit-flash copy
      // build the flash from the BARE art, not the halo-baked sprite:
      // the flash must hug the hull itself, not bloom out into the
      // glow halo baked around it
      const def = IMG_SPRITES[key], img = imgSpriteImgs[key];
      SPR[key + "F"] = makeSprite(s.w, s.h, (g) => {
        g.drawImage(img, -def.w / 2, -def.h / 2, def.w, def.h);
      }, true);
    }
  }
}
if (typeof Image !== "undefined") {
  for (const key of Object.keys(IMG_SPRITES)) {
    const img = new Image();
    img.onload = () => { try { applyImageSprites(key); } catch (e) {} };
    img.src = IMG_SPRITES[key].file;
    imgSpriteImgs[key] = img;
  }
}

function buildSprites() {
  // player ship (faces up)
  const ship = (g) => {
    const eg = g.createRadialGradient(0, 26, 2, 0, 34, 22);
    eg.addColorStop(0, "rgba(0,210,255,0.85)");
    eg.addColorStop(0.5, "rgba(0,110,255,0.3)");
    eg.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = eg; g.fillRect(-13, 18, 26, 34);
    g.fillStyle = "#16233d"; g.strokeStyle = "#22d3ee"; g.lineWidth = 2;
    g.beginPath();
    g.moveTo(0, -26); g.lineTo(-20, 18); g.lineTo(-14, 26); g.lineTo(-5, 20);
    g.lineTo(5, 20); g.lineTo(14, 26); g.lineTo(20, 18); g.lineTo(0, -26);
    g.closePath(); g.fill(); g.stroke();
    const cg = g.createLinearGradient(0, -16, 0, 6);
    cg.addColorStop(0, "#a5f3fc"); cg.addColorStop(1, "#0369a1");
    g.fillStyle = cg;
    g.beginPath(); g.ellipse(0, -5, 6, 12, 0, 0, TAU); g.fill();
    g.strokeStyle = "#f0f"; g.lineWidth = 1.4;
    g.beginPath(); g.moveTo(-8, 4); g.lineTo(-18, 18); g.moveTo(8, 4); g.lineTo(18, 18); g.stroke();
  };
  SPR.player = makeSprite(46, 58, ship);
  // hangar ships share the canvas fallback until their art loads
  SPR.shipDart = makeSprite(40, 52, ship);
  SPR.shipBulwark = makeSprite(44, 58, ship);
  SPR.shipPhantom = makeSprite(44, 52, ship);
  // carrier + its drone (face down, crimson trim)
  SPR.carrier = makeSprite(118, 162, (g) => {
    g.fillStyle = "#1c1f26"; g.strokeStyle = "#ef4444"; g.lineWidth = 3;
    g.beginPath();
    g.moveTo(-52, -70); g.lineTo(52, -70); g.lineTo(58, 30); g.lineTo(34, 74);
    g.lineTo(-34, 74); g.lineTo(-58, 30); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = "#ef4444";
    for (const bx of [-30, 0, 30]) g.fillRect(bx - 9, 52, 18, 12);
    g.beginPath(); g.arc(0, -30, 9, 0, TAU); g.fill();
  });
  SPR.cdrone = makeSprite(30, 30, (g) => {
    g.fillStyle = "#23262e"; g.strokeStyle = "#ef4444"; g.lineWidth = 2;
    g.beginPath(); g.arc(0, 0, 12, 0, TAU); g.fill(); g.stroke();
    g.fillStyle = "#ef4444"; g.beginPath(); g.arc(0, 0, 5, 0, TAU); g.fill();
  });

  // enemies (face down)
  SPR.basic = makeSprite(40, 34, (g) => {
    g.fillStyle = "#2a0a3a"; g.strokeStyle = "#f0f"; g.lineWidth = 2;
    g.beginPath(); g.moveTo(0, 15); g.lineTo(-18, -10); g.lineTo(-8, -15); g.lineTo(8, -15); g.lineTo(18, -10);
    g.closePath(); g.fill(); g.stroke();
    g.fillStyle = "#f87171"; g.beginPath(); g.arc(0, 0, 4.5, 0, TAU); g.fill();
  });
  SPR.fast = makeSprite(48, 26, (g) => {
    g.fillStyle = "#0a2a1a"; g.strokeStyle = "#a3e635"; g.lineWidth = 2;
    g.beginPath(); g.moveTo(0, 12); g.lineTo(-22, -8); g.lineTo(0, -3); g.lineTo(22, -8);
    g.closePath(); g.fill(); g.stroke();
    g.fillStyle = "#a3e635"; g.beginPath(); g.arc(0, 2, 3.2, 0, TAU); g.fill();
  });
  SPR.tank = makeSprite(46, 46, (g) => {
    g.fillStyle = "#2a1a0a"; g.strokeStyle = "#fb923c"; g.lineWidth = 3;
    g.beginPath(); g.arc(0, 0, 20, 0, TAU); g.fill(); g.stroke();
    g.strokeStyle = "#fde68a"; g.lineWidth = 1.4;
    g.beginPath(); g.arc(0, 0, 12, 0, TAU); g.stroke();
    g.fillStyle = "#f87171"; g.beginPath(); g.arc(0, 0, 5, 0, TAU); g.fill();
  });
  SPR.diver = makeSprite(34, 34, (g) => {
    g.fillStyle = "#3a0a2a"; g.strokeStyle = "#fb7185"; g.lineWidth = 2;
    g.beginPath(); g.moveTo(0, 16); g.lineTo(-14, -6); g.lineTo(0, -14); g.lineTo(14, -6);
    g.closePath(); g.fill(); g.stroke();
    g.fillStyle = "#fb7185"; g.beginPath(); g.arc(0, 0, 3.5, 0, TAU); g.fill();
  });
  SPR.sniper = makeSprite(38, 30, (g) => {
    g.fillStyle = "#0a1a3a"; g.strokeStyle = "#7dd3fc"; g.lineWidth = 2;
    g.beginPath(); g.moveTo(0, 14); g.lineTo(-17, -8); g.lineTo(-6, -12); g.lineTo(6, -12); g.lineTo(17, -8);
    g.closePath(); g.fill(); g.stroke();
    g.fillStyle = "#7dd3fc"; g.fillRect(-2, -2, 4, 12);
  });
  // splitter: cracked orange diamond - bursts into 2 fasts
  SPR.splitter = makeSprite(40, 40, (g) => {
    g.fillStyle = "#2a1503"; g.strokeStyle = "#fdba74"; g.lineWidth = 2.4;
    g.beginPath(); g.moveTo(0, -18); g.lineTo(16, 0); g.lineTo(0, 18); g.lineTo(-16, 0);
    g.closePath(); g.fill(); g.stroke();
    g.strokeStyle = "#fff7ed"; g.lineWidth = 1.2;
    g.beginPath(); g.moveTo(-8, -10); g.lineTo(2, -2); g.lineTo(-4, 8); g.moveTo(6, -12); g.lineTo(10, 2); g.stroke();
    g.fillStyle = "#fdba74"; g.beginPath(); g.arc(0, 0, 3.4, 0, TAU); g.fill();
  });
  // mine-layer: wide purple barge
  SPR.minelayer = makeSprite(56, 30, (g) => {
    g.fillStyle = "#1c0f2e"; g.strokeStyle = "#c084fc"; g.lineWidth = 2.4;
    g.beginPath(); g.moveTo(-26, -6); g.lineTo(26, -6); g.lineTo(18, 12); g.lineTo(-18, 12);
    g.closePath(); g.fill(); g.stroke();
    g.fillStyle = "#c084fc";
    for (const px of [-14, 0, 14]) { g.beginPath(); g.arc(px, 0, 3.6, 0, TAU); g.fill(); }
  });
  // mine: pulsing spiked orb
  SPR.mine = makeSprite(30, 30, (g) => {
    g.strokeStyle = "#f87171"; g.lineWidth = 2;
    for (let k = 0; k < 8; k++) {
      const a = k / 8 * TAU;
      g.beginPath();
      g.moveTo(Math.cos(a) * 7, Math.sin(a) * 7);
      g.lineTo(Math.cos(a) * 13, Math.sin(a) * 13);
      g.stroke();
    }
    const mg = g.createRadialGradient(0, 0, 1, 0, 0, 8);
    mg.addColorStop(0, "#fff"); mg.addColorStop(0.5, "#f87171"); mg.addColorStop(1, "#7f1d1d");
    g.fillStyle = mg; g.beginPath(); g.arc(0, 0, 8, 0, TAU); g.fill();
  });
  // bosses: three visually distinct dreadnoughts
  // WARDEN - hexagonal fortress (wave 3): heavy, red
  SPR.bossWarden = makeSprite(140, 110, (g) => {
    g.fillStyle = "#20060a"; g.strokeStyle = "#f87171"; g.lineWidth = 3.5;
    g.beginPath();
    for (let k = 0; k < 6; k++) {
      const a = k / 6 * TAU - Math.PI / 2;
      const px = Math.cos(a) * 52, py = Math.sin(a) * 44;
      k ? g.lineTo(px, py) : g.moveTo(px, py);
    }
    g.closePath(); g.fill(); g.stroke();
    g.strokeStyle = "#fca5a5"; g.lineWidth = 1.6;
    g.beginPath();
    for (let k = 0; k < 6; k++) {
      const a = k / 6 * TAU - Math.PI / 2 + 0.3;
      const px = Math.cos(a) * 30, py = Math.sin(a) * 25;
      k ? g.lineTo(px, py) : g.moveTo(px, py);
    }
    g.closePath(); g.stroke();
    g.fillStyle = "#f87171";
    g.beginPath(); g.arc(-18, 6, 7, 0, TAU); g.arc(18, 6, 7, 0, TAU); g.fill();
    g.fillStyle = "#fff";
    g.beginPath(); g.arc(-18, 6, 2.8, 0, TAU); g.arc(18, 6, 2.8, 0, TAU); g.fill();
    g.fillStyle = "#7f1d1d"; g.fillRect(-4, 34, 8, 14);
  });
  // LANCER - sleek strike dart (wave 6): fast, purple
  SPR.bossLancer = makeSprite(120, 100, (g) => {
    g.fillStyle = "#150a2e"; g.strokeStyle = "#c084fc"; g.lineWidth = 3;
    g.beginPath();
    g.moveTo(0, 46); g.lineTo(-16, 6); g.lineTo(-44, -18); g.lineTo(-18, -10);
    g.lineTo(-10, -38); g.lineTo(0, -20); g.lineTo(10, -38); g.lineTo(18, -10);
    g.lineTo(44, -18); g.lineTo(16, 6);
    g.closePath(); g.fill(); g.stroke();
    const cg = g.createLinearGradient(0, -30, 0, 30);
    cg.addColorStop(0, "#e9d5ff"); cg.addColorStop(1, "#7c3aed");
    g.fillStyle = cg;
    g.beginPath(); g.ellipse(0, 2, 6, 20, 0, 0, TAU); g.fill();
    g.strokeStyle = "#e9d5ff"; g.lineWidth = 1.4;
    g.beginPath(); g.moveTo(-30, -8); g.lineTo(-12, 4); g.moveTo(30, -8); g.lineTo(12, 4); g.stroke();
  });
  // HIVE - pod carrier (wave 9): spawner, green
  SPR.bossHive = makeSprite(150, 120, (g) => {
    g.fillStyle = "#06240f"; g.strokeStyle = "#4ade80"; g.lineWidth = 3;
    g.beginPath(); g.ellipse(0, 0, 58, 40, 0, 0, TAU); g.fill(); g.stroke();
    g.strokeStyle = "#bbf7d0"; g.lineWidth = 1.5;
    g.beginPath(); g.ellipse(0, 0, 36, 24, 0, 0, TAU); g.stroke();
    for (const [px, py] of [[-44, -22], [44, -22], [-44, 22], [44, 22]]) {
      const pg = g.createRadialGradient(px, py, 1, px, py, 15);
      pg.addColorStop(0, "#ecfdf5"); pg.addColorStop(0.5, "#4ade80"); pg.addColorStop(1, "rgba(74,222,128,0)");
      g.fillStyle = pg; g.beginPath(); g.arc(px, py, 15, 0, TAU); g.fill();
      g.strokeStyle = "#4ade80"; g.lineWidth = 2;
      g.beginPath(); g.arc(px, py, 9, 0, TAU); g.stroke();
    }
    g.fillStyle = "#166534"; g.beginPath(); g.arc(0, 0, 10, 0, TAU); g.fill();
    g.fillStyle = "#bbf7d0"; g.beginPath(); g.arc(0, 0, 4, 0, TAU); g.fill();
  });
  // white hit-flash copies
  for (const k of ["basic", "fast", "tank", "diver", "sniper", "splitter", "minelayer", "mine",
                   "carrier", "cdrone",
                   "bossWarden", "bossLancer", "bossHive"]) {
    SPR[k + "F"] = makeSprite(SPR[k].w, SPR[k].h, (g) => {
      g.drawImage(SPR[k].c, -SPR[k].w / 2, -SPR[k].h / 2, SPR[k].w, SPR[k].h);
    }, true);
  }
  // player bullets
  SPR.bullet = makeSprite(10, 26, (g) => {
    const gr = g.createLinearGradient(0, -13, 0, 13);
    gr.addColorStop(0, "#ffffff"); gr.addColorStop(0.4, "#22d3ee"); gr.addColorStop(1, "rgba(34,211,238,0)");
    g.fillStyle = gr; g.fillRect(-2.5, -13, 5, 26);
  });
  SPR.laser = makeSprite(16, 40, (g) => { // overcharge piercing beam bolt
    const gr = g.createLinearGradient(0, -20, 0, 20);
    gr.addColorStop(0, "#ffffff"); gr.addColorStop(0.35, "#a5f3fc");
    gr.addColorStop(0.7, "#22d3ee"); gr.addColorStop(1, "rgba(34,211,238,0)");
    g.fillStyle = gr; g.fillRect(-4, -20, 8, 40);
    g.fillStyle = "rgba(255,255,255,0.85)"; g.fillRect(-1.5, -20, 3, 40);
  });
  SPR.drone = makeSprite(24, 24, (g) => { // orbiting gun drone
    g.fillStyle = "#083344"; g.strokeStyle = "#22d3ee"; g.lineWidth = 2;
    g.beginPath(); g.moveTo(0, -10); g.lineTo(8, 8); g.lineTo(-8, 8);
    g.closePath(); g.fill(); g.stroke();
    g.fillStyle = "#a5f3fc"; g.beginPath(); g.arc(0, 0, 3, 0, TAU); g.fill();
  });
  // enemy bullets: shape-coded by type
  SPR.ebR = glowSprite(20, "rgba(248,113,113,0.9)");          // normal: red orb
  SPR.ebM = glowSprite(24, "rgba(255,0,255,0.9)");             // boss: magenta orb
  SPR.ebD = makeSprite(24, 24, (g) => {                        // heavy: magenta diamond
    const gr = g.createRadialGradient(0, 0, 1, 0, 0, 12);
    gr.addColorStop(0, "#fff"); gr.addColorStop(0.45, "#f0f"); gr.addColorStop(1, "rgba(255,0,255,0)");
    g.fillStyle = gr;
    g.beginPath(); g.moveTo(0, -11); g.lineTo(9, 0); g.lineTo(0, 11); g.lineTo(-9, 0);
    g.closePath(); g.fill();
  });
  SPR.ebT = makeSprite(22, 26, (g) => {                        // homing missile: triangle
    const gr = g.createRadialGradient(0, 2, 1, 0, 2, 13);
    gr.addColorStop(0, "#fff"); gr.addColorStop(0.5, "#f0abfc"); gr.addColorStop(1, "rgba(240,171,252,0)");
    g.fillStyle = gr;
    g.beginPath(); g.moveTo(0, -12); g.lineTo(10, 10); g.lineTo(-10, 10);
    g.closePath(); g.fill();
  });
  SPR.dot = {};
  for (const [name, col] of [["cyan", "#22d3ee"], ["mag", "#f0f"], ["yel", "#fde047"], ["org", "#fb923c"],
                             ["red", "#f87171"], ["wht", "#ffffff"], ["lim", "#a3e635"], ["blu", "#7dd3fc"]]) {
    SPR.dot[name] = glowSprite(16, col, "#ffffff");
  }
  // powerup orbs
  const withAlpha = (hex, a) => {           // tolerate 3-digit hex before appending alpha
    let h = String(hex).replace("#", "");
    if (h.length === 3 || h.length === 4) h = h.split("").map((c) => c + c).join("");
    return "#" + h + a;
  };
  const orb = (color, letter) => makeSprite(44, 44, (g) => {
    const gr = g.createRadialGradient(0, 0, 2, 0, 0, 21);
    gr.addColorStop(0, "rgba(255,255,255,0.9)");
    gr.addColorStop(0.35, withAlpha(color, "55"));
    gr.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = gr; g.beginPath(); g.arc(0, 0, 21, 0, TAU); g.fill();
    g.strokeStyle = color; g.lineWidth = 2;
    g.beginPath(); g.arc(0, 0, 13, 0, TAU); g.stroke();
    g.fillStyle = "#fff"; g.font = "700 15px Orbitron, sans-serif";
    g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText(letter, 0, 1);
  });
  SPR.pow = {
    health: orb("#a3e635", "+"),
    weapon: orb("#fde047", "W"),
    life:   orb("#f87171", "+1"),
    shield: orb("#22d3ee", "S"),
    rapid:  orb("#f0f", "R"),
    drone:  orb("#c084fc", "D"),
  };
  SPR.shield = makeSprite(84, 84, (g) => {
    const gr = g.createRadialGradient(0, 0, 28, 0, 0, 41);
    gr.addColorStop(0, "rgba(34,211,238,0)");
    gr.addColorStop(0.8, "rgba(34,211,238,0.25)");
    gr.addColorStop(1, "rgba(34,211,238,0.75)");
    g.fillStyle = gr; g.beginPath(); g.arc(0, 0, 41, 0, TAU); g.fill();
  });
  SPR.eshield = makeSprite(64, 64, (g) => { // shielded-enemy ring
    g.strokeStyle = "rgba(34,211,238,0.9)"; g.lineWidth = 2.5;
    g.setLineDash([7, 5]);
    g.beginPath(); g.arc(0, 0, 28, 0, TAU); g.stroke();
  });
  applyImageSprites(); // PNG models replace the drawn ones once loaded
}
// rebuild once the display font arrives, so orb letters bake in with Orbitron
if (typeof document !== "undefined" && document.fonts && document.fonts.ready) {
  document.fonts.ready.then(() => { try { buildSprites(); } catch (e) {} });
}

// game state
const S = {
  running: false, paused: false,
  score: 0, best: parseInt(store.get("sfBest", "0"), 10) || 0,
  bestStart: 0, overAt: 0,
  wave: 1, lives: 3, hp: 75, maxHp: 75, runSalvage: 0, statsSettled: true, carrierT: 16,
  time: 0, kills: 0,
  streak: 0, comboT: 0, mult: 1, maxMult: 1,
  grazes: 0, grazeAcc: 0, shots: 0, hits: 0,
  spawned: 0, quota: 0, spawnT: 0,
  bossWave: false, bossWarn: 0, boss: null,
  sector: 0, sectorFade: 1,
  theme: null, lastTheme: null, bag: null, mods: [], rogue: false, rogueRoll: false, autoFire: false,
  waveBreak: 0, waveBonus: 0,
  bomb: 0,
  trauma: 0, redFlash: 0, hitStop: 0,
  bannerT: 0,
  shownScore: 0, letter: 0, slowmo: 0, whiteFlash: 0,
  wtype: "cannon", evolved: false, mode: "endless", diff: "rookie",
  sprintT: 0, timeUp: false,
  hazardT: 8, hazardWarn: 0, stormT: 0, flareT: 0,
};
const player = {
  x: 0, y: 0, r: 13, hitR: 6, speed: 370,
  fireT: 0, weapon: 1, inv: 0, shield: 0, rapid: 0,
  overcharge: 0, drones: 0, droneA: 0, droneT: 0,
};
const grazeAgg = { n: 0, pts: 0, f: null }; // aggregated graze floater

// hangar stuff: ships, upgrades, salvage. saved in localStorage.
const SHIPS = {
  vanguard: { name: "VANGUARD", spr: "player",      bullet: "bullet",        img: "sprites/player.png",        price: 0,    hull: 75,  speed: 1.00, fire: 1.00, dmg: 1, twin: false, blurb: "Balanced patrol fighter. The ship that held the line." },
  dart:     { name: "DART",     spr: "shipDart",    bullet: "bulletDart",    img: "sprites/ship-dart.png",    price: 600,  hull: 55,  speed: 1.30, fire: 1.35, dmg: 1, twin: false, blurb: "Interceptor. Fast ship, fast guns, thin hull." },
  bulwark:  { name: "BULWARK",  spr: "shipBulwark", bullet: "bulletBulwark", img: "sprites/ship-bulwark.png", price: 1200, hull: 150, speed: 0.85, fire: 0.75, dmg: 2, twin: false, blurb: "Gunship. Heavy shells, heavy plating, slow to turn." },
  phantom:  { name: "PHANTOM",  spr: "shipPhantom", bullet: "bulletPhantom", img: "sprites/ship-phantom.png", price: 3000, hull: 100, speed: 1.15, fire: 1.10, dmg: 1, twin: true,  blurb: "Stealth elite. Twin shard cannons, strong at everything." },
  lance:    { name: "LANCE",    spr: "shipLance",   bullet: "bulletCannonEvo",    img: "sprites/ship-lance.png",   price: 1800, hull: 95,  speed: 1.10, fire: 1.15, dmg: 1.25, twin: false, pierce: true, blurb: "Interceptor built around a piercing cannon. Fast, sharp, relentless." },
};
const UPGRADES = {
  hull:     { name: "Hull plating",  desc: "+20 max hull",        base: 150 },
  cannon:   { name: "Cannon tuning", desc: "+10% bullet damage",  base: 150 },
  cycler:   { name: "Rapid cycler",  desc: "+7% fire rate",       base: 150 },
  thruster: { name: "Thrusters",     desc: "+6% move speed",      base: 150 },
  bombbay:  { name: "Bomb bay",      desc: "+1 bomb capacity",    base: 120 },
};
const SALVAGE = { basic: 4, fast: 5, tank: 10, diver: 8, sniper: 12, splitter: 8, minelayer: 10, mine: 1, cdrone: 2, carrier: 60 };
let SAVE = { salvage: 0, ship: "vanguard", owned: ["vanguard"], upg: { hull: 0, cannon: 0, cycler: 0, thruster: 0, bombbay: 0 }, skins: ["stock"], skin: "stock", evolved: {} };
// ship skins: hue-shifted hull finishes + matching engine trails,
// bought with salvage in the hangar (toys, not power)
const SKINS = [
  { id: "stock",   name: "Stock",   price: 0,    hue: 0,   trail: null },
  { id: "crimson", name: "Crimson", price: 400,  hue: 140, trail: "red" },
  { id: "gold",    name: "Gold",    price: 700,  hue: 42,  trail: "yel" },
  { id: "void",    name: "Void",    price: 1000, hue: 215, trail: "mag" },
];
function skinDef() { return SKINS.find((s) => s.id === SAVE.skin) || SKINS[0]; }
const skinCache = {};
function skinSprite(baseKey) {
  const sk = skinDef();
  const base = SPR[baseKey] || SPR.player;
  if (!sk || !sk.hue || !base) return base;
  const key = baseKey + ":" + sk.id;
  if (skinCache[key]) return skinCache[key];
  try {
    const cv = document.createElement("canvas");
    cv.width = base.c.width; cv.height = base.c.height;
    const c2 = cv.getContext("2d");
    c2.filter = `hue-rotate(${sk.hue}deg) saturate(1.25)`;
    c2.drawImage(base.c, 0, 0);
    const out = { c: cv, w: base.w, h: base.h };
    skinCache[key] = out;
    return out;
  } catch (e) { return base; }
}
function loadSave() {
  try {
    const raw = store.get("sfSave", null);
    if (!raw) return;
    const p = JSON.parse(raw);
    if (!p || typeof p !== "object") return;
    if (typeof p.salvage === "number") SAVE.salvage = Math.max(0, Math.floor(p.salvage));
    if (Array.isArray(p.owned)) for (const id of p.owned) if (SHIPS[id] && !SAVE.owned.includes(id)) SAVE.owned.push(id);
    if (p.ship && SHIPS[p.ship] && SAVE.owned.includes(p.ship)) SAVE.ship = p.ship;
    if (p.upg) for (const k of Object.keys(UPGRADES)) if (typeof p.upg[k] === "number") SAVE.upg[k] = clamp(Math.floor(p.upg[k]), 0, UPG_MAX);
    if (Array.isArray(p.skins)) for (const id of p.skins) if (SKINS.some((s) => s.id === id) && !SAVE.skins.includes(id)) SAVE.skins.push(id);
    if (p.skin && SAVE.skins.includes(p.skin)) SAVE.skin = p.skin;
    if (p.evolved) for (const w of ["cannon", "spread", "homing"]) if (p.evolved[w]) SAVE.evolved[w] = true;
  } catch (e) {}
}
function storeSave() { try { store.set("sfSave", JSON.stringify(SAVE)); } catch (e) {} }
function shipDef() { return SHIPS[SAVE.ship] || SHIPS.vanguard; }
function cannonMult() { return 1 + 0.10 * SAVE.upg.cannon; }
function maxHull() { return shipDef().hull + SAVE.upg.hull * 20; }
function dmgMult() { return shipDef().dmg * cannonMult(); }
function fireMult() { return shipDef().fire * (1 + 0.07 * SAVE.upg.cycler); }
function speedMult() { return shipDef().speed * (1 + 0.06 * SAVE.upg.thruster); }
function bombCap() { return 100 * (1 + SAVE.upg.bombbay); }
const UPG_MAX = 7; // tiers per track (was 5: the ladder ran out too early)
function upgPrice(key) { return Math.round(UPGRADES[key].base * Math.pow(1.45, SAVE.upg[key]) / 5) * 5; }
// POWER rates what a ship actually does: hull for staying alive,
// effective damage output (dmg x fire rate x barrels, piercing
// counts extra), and speed for dodging
function shipPower(s) { return Math.round(s.hull / 7 + s.dmg * s.fire * (s.twin ? 2 : 1) * (s.pierce ? 1.25 : 1) * 14 + s.speed * 10); }
function bankSalvage() {
  if (S.runSalvage > 0) { SAVE.salvage += S.runSalvage; S.runSalvage = 0; storeSave(); }
}
// settle a finished or abandoned run exactly once: mission stats first
// (the Scavenger mission reads runSalvage), then bank the salvage.
// Called on game over, on quit-to-menu, and before a pause restart.
function settleRun() {
  if (S.statsSettled) return;
  S.statsSettled = true;
  updateMissionStats();
  bankSalvage();
}
loadSave();

// pools (fixed size, no per-frame allocation)
function makePool(n, factory) {
  const a = new Array(n);
  for (let i = 0; i < n; i++) { const o = factory(); o.active = false; a[i] = o; }
  return a;
}
const pbullets = makePool(220, () => ({ x: 0, y: 0, vx: 0, vy: 0, dmg: 1, pierce: 0, laser: false, rico: false, bspr: null, lastE: null, hitCd: 0, counted: false, hom: null, life: 0, turn: 0, spd: 0, top: 0, trailT: 0, bounces: 0 }));
const ebullets = makePool(420, () => ({ x: 0, y: 0, vx: 0, vy: 0, grazed: false, boss: false, dmg: 12, homing: false, life: 0, spd: 0, top: 0, trailT: 0 }));
const parts    = makePool(700, () => ({ x: 0, y: 0, vx: 0, vy: 0, life: 0, max: 1, size: 8, spr: null, drag: 1 }));
function alloc(pool) {
  for (let i = 0; i < pool.length; i++) if (!pool[i].active) { pool[i].active = true; return pool[i]; }
  return null; // pool exhausted - drop it (better than GC churn)
}
const enemies = [];   // small counts; swap-remove
const powerups = [];
const floaters = [];
const rings = [];

// asteroids: block your shots, big ones split when shot, hurt if you fly into one.
// enemies and their bullets pass over them.
const roids = [];
const gates = []; // derelict-sector laser gates: {y, gapX, gapW, t, active, hit}
let roidT = 3;
const ROID_DEFS = {
  big:   { r: 46, hp: 26, score: 150 },
  mid:   { r: 32, hp: 14, score: 100 },
  small: { r: 20, hp: 6,  score: 50 },
};
const ROID_ART = {
  rocky:   { file: "sprites/asteroid.png", img: null },
  crystal: { file: "sprites/crystal.png",  img: null },
};
function roidImg(variant) {
  const a = ROID_ART[variant];
  if (!a.img) {
    try { const im = new Image(); im.src = a.file; a.img = im; }
    catch (e) { a.img = { complete: false }; }
  }
  return a.img;
}
function spawnRoid(size, x, y, vx, vy) {
  if (!ROID_DEFS[size]) size = "small"; // an unknown size must never crash the frame
  const def = ROID_DEFS[size];
  const verts = [];
  const nv = 10 + ((Math.random() * 3) | 0);
  for (let i = 0; i < nv; i++) verts.push(mrand(0.72, 1.02));
  roids.push({
    size, r: def.r, hp: def.hp, score: def.score,
    x: x !== undefined ? x : rand(56, W - 56),
    y: y !== undefined ? y : -70,
    vx: vx !== undefined ? vx : rand(-14, 14),
    vy: vy !== undefined ? vy : rand(38, 60) + Math.min(16, S.wave * 1.2),
    rot: mrand(0, Math.PI * 2), vr: mrand(-0.7, 0.7),
    variant: S.sector === 2 ? "crystal" : "rocky",
    verts, flash: 0, dead: false,
  });
  return roids[roids.length - 1];
}
function destroyRoid(o, scored) {
  o.dead = true;
  const col = o.variant === "crystal" ? "cyan" : "org";
  burst(o.x, o.y, col, o.size === "big" ? 16 : 10, 240, 0.5, 12);
  ring(o.x, o.y, o.r * 1.7, o.variant === "crystal" ? "#5eead4" : "#fdba74", 3);
  if (scored) {
    addScore(o.score * S.mult);
    floater(o.x, o.y, "+" + o.score * S.mult, "#fdba74", false);
    if (o.size === "big") { // splits into two smalls that drift apart
      spawnRoid("small", o.x - 20, o.y, o.vx - 42, o.vy + 16);
      spawnRoid("small", o.x + 20, o.y, o.vx + 42, o.vy + 16);
    }
  }
  if (o.size === "small") sfx.boomS(); else sfx.boomB();
}
function damageRoid(o, dmg, bx, by) {
  o.hp -= dmg;
  o.flash = 0.08;
  burst(bx, by, o.variant === "crystal" ? "cyan" : "org", 3, 150, 0.3, 8);
  if (o.hp <= 0 && !o.dead) destroyRoid(o, true);
}
// white silhouette of the roid art, baked once per variant: the hit
// flash follows the rock's real outline instead of a round disc
const ROID_FLASH = {};
function roidFlashImg(variant) {
  if (ROID_FLASH[variant]) return ROID_FLASH[variant];
  const img = roidImg(variant);
  if (!img) return null;
  const cv = document.createElement("canvas");
  cv.width = img.naturalWidth; cv.height = img.naturalHeight;
  const g = cv.getContext("2d");
  g.drawImage(img, 0, 0);
  g.globalCompositeOperation = "source-in";
  g.fillStyle = "#ffffff"; g.fillRect(0, 0, cv.width, cv.height);
  ROID_FLASH[variant] = cv;
  return cv;
}
function drawRoid(o) {
  ctx.save();
  ctx.translate(o.x, o.y);
  ctx.rotate(o.rot);
  const img = roidImg(o.variant);
  if (img && img.complete && img.naturalWidth > 0) {
    const dw = o.r * 2.05, dh = dw / (img.naturalWidth / img.naturalHeight); // art matches the hitbox size
    ctx.drawImage(img, -dw / 2, -dh / 2, dw, dh);
    if (o.flash > 0) { // hit flash: the rock's own silhouette, flashing white
      const f = roidFlashImg(o.variant);
      if (f) {
        ctx.globalAlpha = Math.min(0.55, o.flash * 6);
        ctx.drawImage(f, -dw / 2, -dh / 2, dw, dh);
        ctx.globalAlpha = 1;
      }
    }
  }
  ctx.restore();
}

// starfield (3 parallax layers)
let stars = [];
function initStars() {
  stars = [];
  const small = W < 560; // phones: fewer stars, no glint crosses
  const layers = [
    { n: small ? 58 : 90, sp: 26, sz: 1.4, a: 0.35 },
    { n: small ? 36 : 55, sp: 60, sz: 2.0, a: 0.6 },
    { n: small ? 20 : 28, sp: 120, sz: 2.8, a: 0.9 },
  ];
  const cols = ["#ffffff"]; // plain white stars only - no tinted specks
  for (const L of layers)
    for (let i = 0; i < L.n; i++)
      stars.push({
        x: mrand(0, W), y: mrand(0, H), sp: L.sp * mrand(0.7, 1.3), sz: L.sz, a: L.a,
        col: cols[(Math.random() * cols.length) | 0],
        tw: mrand(0, TAU), tws: mrand(0.6, 2.2),
        twinkle: L.sz >= 2.0, // only the two bright layers pay for the sin()
        glint: !small && L.sz >= 2.8 && Math.random() < 0.35,
      });
}
// sectors: background changes every 3 waves (nebula, star colour, planet)
const SECTORS = [
  { name: "DEEP VOID", star: "#c8dcff", planetFile: "sprites/planet-void.png", ring: true,
    planet: ["#a78bfa", "#4c1d95", "#1e1b4b"],
    blobs: [[0.22, 0.30, 0.55, "rgba(124,58,237,0.24)"], [0.82, 0.62, 0.60, "rgba(37,99,235,0.22)"], [0.55, 0.10, 0.38, "rgba(219,39,119,0.13)"], [0.15, 0.85, 0.45, "rgba(76,29,149,0.20)"], [0.70, 0.28, 0.30, "rgba(147,197,253,0.09)"]] },
  { name: "CRIMSON NEBULA", star: "#ffd9c4", planetFile: "sprites/planet-crimson.png", ring: false,
    planet: ["#fdba74", "#c2410c", "#450a0a"],
    blobs: [[0.25, 0.28, 0.55, "rgba(220,38,38,0.24)"], [0.80, 0.60, 0.60, "rgba(234,88,12,0.20)"], [0.55, 0.12, 0.38, "rgba(153,27,27,0.22)"], [0.12, 0.82, 0.45, "rgba(127,29,29,0.20)"], [0.68, 0.30, 0.30, "rgba(251,191,36,0.09)"]] },
  { name: "EMERALD DRIFT", star: "#ccfbf1", planetFile: "sprites/planet-emerald.png", ring: false,
    planet: ["#6ee7b7", "#059669", "#022c22"],
    blobs: [[0.22, 0.30, 0.55, "rgba(5,150,105,0.24)"], [0.82, 0.62, 0.60, "rgba(20,184,166,0.20)"], [0.55, 0.10, 0.38, "rgba(6,95,70,0.22)"], [0.15, 0.85, 0.45, "rgba(4,120,87,0.18)"], [0.70, 0.28, 0.30, "rgba(167,243,208,0.08)"]] },
  { name: "AMBER EXPANSE", star: "#fde68a", planetFile: "sprites/planet-amber.png", ring: true,
    planet: ["#fcd34d", "#d97706", "#451a03"],
    blobs: [[0.22, 0.30, 0.55, "rgba(217,119,6,0.22)"], [0.82, 0.62, 0.60, "rgba(245,158,11,0.18)"], [0.55, 0.10, 0.38, "rgba(146,64,14,0.20)"], [0.15, 0.85, 0.45, "rgba(120,53,15,0.18)"], [0.85, 0.05, 0.42, "rgba(251,191,36,0.22)"]] },
  { name: "SINGULARITY", star: "#ffe9d6", planetFile: "sprites/blackhole.png", ring: false, hazard: "gravity",
    planet: ["#fdba74", "#9a3412", "#1c0a00"],
    blobs: [[0.22, 0.30, 0.55, "rgba(154,52,18,0.20)"], [0.82, 0.62, 0.60, "rgba(194,65,12,0.18)"], [0.55, 0.10, 0.38, "rgba(124,45,18,0.20)"], [0.15, 0.85, 0.45, "rgba(67,20,7,0.22)"], [0.70, 0.28, 0.30, "rgba(253,186,116,0.08)"]] },
  { name: "THE BELT", star: "#e7e5e4", planetFile: "sprites/planet-belt.png", ring: false, hazard: "meteors",
    planet: ["#d6d3d1", "#78716c", "#1c1917"],
    blobs: [[0.22, 0.30, 0.55, "rgba(120,113,108,0.20)"], [0.82, 0.62, 0.60, "rgba(168,162,158,0.16)"], [0.55, 0.10, 0.38, "rgba(87,83,78,0.20)"], [0.15, 0.85, 0.45, "rgba(41,37,36,0.22)"], [0.70, 0.28, 0.30, "rgba(214,211,209,0.07)"]] },
  { name: "SOLAR STORM", star: "#fff7cc", planetFile: "sprites/sun.png", ring: false, hazard: "flare",
    planet: ["#fde047", "#ea580c", "#431407"],
    blobs: [[0.22, 0.30, 0.55, "rgba(234,88,12,0.22)"], [0.82, 0.62, 0.60, "rgba(245,158,11,0.18)"], [0.55, 0.10, 0.38, "rgba(194,65,12,0.20)"], [0.15, 0.85, 0.45, "rgba(154,52,18,0.18)"], [0.85, 0.05, 0.42, "rgba(253,224,71,0.16)"]] },
  { name: "DERELICT", star: "#d4d4d8", planetFile: "sprites/planet-derelict.png", ring: false, hazard: "gates",
    planet: ["#a1a1aa", "#52525b", "#09090b"],
    blobs: [[0.22, 0.30, 0.55, "rgba(82,82,91,0.20)"], [0.82, 0.62, 0.60, "rgba(113,113,122,0.16)"], [0.55, 0.10, 0.38, "rgba(63,63,70,0.20)"], [0.15, 0.85, 0.45, "rgba(24,24,27,0.24)"], [0.70, 0.28, 0.30, "rgba(212,212,216,0.06)"]] },
];
function sectorForWave(n) { return Math.floor((n - 1) / 3) % SECTORS.length; }
const planetImgs = [];
function planetImg(idx) { // lazy: created on first use, art is optional
  if (!planetImgs[idx]) {
    try { const im = new Image(); im.src = SECTORS[idx].planetFile; planetImgs[idx] = im; }
    catch (e) { planetImgs[idx] = { complete: false }; }
  }
  return planetImgs[idx];
}
const planet = { x: 200, y: -300, size: 210, sway: 0 };
function sceneryScale() { return clamp(W / 620, 0.55, 1); } // scenery shrinks on phone-width screens
// drawn aspect (width/height) of each sector's planet art, measured
// from the files: the Void, Amber and black-hole art is much wider
// than it is tall, and placing by the round "size" alone let it spill
// past the screen edges
const PLANET_ASPECT = [1.556, 1, 1, 1.631, 1.776, 1, 1, 1];
function planetHalfDrawW() {
  // drawPlanet draws at height size*1.15, width scaled by aspect
  return planet.size * 1.15 * (PLANET_ASPECT[S.sector] || 1) / 2;
}
function resetPlanet() {
  planet.size = rand(170, 250) * sceneryScale();
  const hw = planetHalfDrawW() + 14; // + the sway room drawPlanet uses
  // wider than the screen: centre it, so the crop is symmetric and
  // deliberate instead of a random slice off one edge
  planet.x = hw * 2 >= W ? W / 2 : rand(hw, W - hw);
  planet.y = rand(-planet.size, H * 0.3);
}
const dust = [];
function initDust() {
  dust.length = 0;
  for (let i = 0; i < 22; i++) dust.push({ x: mrand(0, W), y: mrand(0, H), sp: mrand(150, 260), a: mrand(0.04, 0.09), sz: mrand(1, 2.4) });
}
// distant war: tiny ships fighting far in the background. keep it dim and small.
const warEvents = [];
let warT = 6;
function warHash(n) { const x = Math.sin(n) * 43758.5453; return x - Math.floor(x); }
function drawWar() {
  for (const ev of warEvents) {
    const p = ev.t / ev.dur;
    const env = Math.min(1, p / 0.18, (1 - p) / 0.18) * 0.5; // fade in/out, capped dim
    if (env <= 0.01) continue;
    const ships = [];
    for (let i = 0; i < 5; i++) {
      const ox = (warHash(ev.seed + i * 7.3) - 0.5) * 110;
      const oy = (warHash(ev.seed + i * 13.7) - 0.5) * 40;
      const bob = Math.sin(ev.t * 0.6 + ev.seed + i * 1.7) * 3;
      ships.push({ x: ev.x + ox, y: ev.y + oy + bob });
    }
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (let i = 0; i < ships.length; i++) {
      if (p > 0.82 && i === 2) continue; // this one is lost at the end
      const s = ships[i];
      ctx.globalAlpha = env * 0.45; // engine trail
      ctx.strokeStyle = "#7dd3fc"; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(s.x - ev.dir * 11, s.y); ctx.lineTo(s.x, s.y); ctx.stroke();
      ctx.globalAlpha = env; // tiny elongated hull, ~5x2 px
      ctx.fillStyle = i % 2 ? "#ffd9a0" : "#cfe8ff";
      ctx.beginPath();
      ctx.moveTo(s.x + ev.dir * 2.6, s.y);
      ctx.lineTo(s.x - ev.dir * 1.4, s.y - 1.1);
      ctx.lineTo(s.x - ev.dir * 2.6, s.y);
      ctx.lineTo(s.x - ev.dir * 1.4, s.y + 1.1);
      ctx.closePath(); ctx.fill();
    }
    // weapons fire: brief micro-flashes - a short dash from one ship
    // toward another, gone in ~0.13s, never a permanent line
    const step = Math.floor(ev.t / 0.45), age = ev.t - step * 0.45;
    if (age < 0.13) {
      for (let k = 0; k < 2; k++) {
        if (warHash(ev.seed * 3.1 + step * 17.7 + k * 29.3) > 0.6) continue;
        const from = ships[Math.floor(warHash(ev.seed + step + k * 5.1) * ships.length)];
        const to = ships[Math.floor(warHash(ev.seed + step * 2.3 + k * 11.9) * ships.length)];
        if (!from || !to || from === to) continue;
        ctx.globalAlpha = env * (1 - age / 0.13) * 0.55;
        ctx.strokeStyle = k ? "#ffd9a0" : "#bfe3ff"; ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(from.x, from.y);
        ctx.lineTo(from.x + (to.x - from.x) * 0.35, from.y + (to.y - from.y) * 0.35);
        ctx.stroke();
      }
    }
    // the end: one small soft flare where the lost ship was
    if (p > 0.82 && SPR.dot && SPR.dot.org && SPR.dot.org.c) {
      const f = (p - 0.82) / 0.18;
      ctx.globalAlpha = Math.sin(Math.PI * f) * 0.4;
      ctx.drawImage(SPR.dot.org.c, ships[2].x - 8, ships[2].y - 8, 16, 16);
    }
    ctx.restore();
  }
}
let warpF = 0; // sector-jump warp: stars stretch while a new sector fades in
function dimCol(col, f) { // scale the alpha of an rgba() string
  return col.replace(/[\d.]+\)$/, (a) => (parseFloat(a) * f).toFixed(3) + ")");
}
function buildNebulaFor(idx, far) {
  const cv = document.createElement("canvas");
  cv.width = Math.max(2, W >> 1); cv.height = Math.max(2, H >> 1);
  const g = cv.getContext("2d");
  g.scale(0.5, 0.5);
  for (const [fx, fy, fr, col] of SECTORS[idx].blobs) {
    const x = W * fx, y = H * fy, r = Math.min(W, H) * fr * (far ? 1.7 : 1);
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, far ? dimCol(col, 0.55) : col); gr.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  if (!far) {
    // texture: satellite puffs break the blobs into irregular clouds
    for (const [fx, fy, fr, col] of SECTORS[idx].blobs) {
      for (let i = 0; i < 4; i++) {
        const x = W * fx + mrand(-0.16, 0.16) * W, y = H * fy + mrand(-0.14, 0.14) * H;
        const r = Math.min(W, H) * fr * mrand(0.3, 0.55);
        const gr = g.createRadialGradient(x, y, 0, x, y, r);
        gr.addColorStop(0, dimCol(col, mrand(0.5, 0.85))); gr.addColorStop(1, "rgba(0,0,0,0)");
        g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
      }
    }
    // wispy streaks: elongated rotated gas filaments
    for (let i = 0; i < 5; i++) {
      const col = SECTORS[idx].blobs[i % SECTORS[idx].blobs.length][3];
      g.save();
      g.translate(mrand(0, W), mrand(0, H)); g.rotate(mrand(-0.7, 0.7)); g.scale(1, 0.16);
      const r = Math.min(W, H) * mrand(0.4, 0.7);
      const gr = g.createRadialGradient(0, 0, 0, 0, 0, r);
      gr.addColorStop(0, dimCol(col, 0.8)); gr.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = gr; g.fillRect(-r, -r, r * 2, r * 2);
      g.restore();
    }
    // dark dust lanes: near-black clouds carved between the bright gas
    for (let i = 0; i < 6; i++) {
      const x = mrand(0, W), y = mrand(0, H), r = Math.min(W, H) * mrand(0.18, 0.34);
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, "rgba(1,2,6," + mrand(0.10, 0.17).toFixed(2) + ")"); gr.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
    }
    // glowing cores: small bright hearts inside the clouds
    for (let i = 0; i < 3; i++) {
      const [fx, fy] = SECTORS[idx].blobs[i % SECTORS[idx].blobs.length];
      const x = W * fx + mrand(-30, 30), y = H * fy + mrand(-30, 30), r = Math.min(W, H) * mrand(0.08, 0.13);
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, "rgba(255,255,255,0.10)"); gr.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
    }
  }
  if (!far) {
    // Milky Way: a soft diagonal band of glow with dense star specks
    g.save();
    g.translate(W / 2, H / 2); g.rotate(-0.52);
    const mg = g.createLinearGradient(0, -H * 0.16, 0, H * 0.16);
    mg.addColorStop(0, "rgba(255,255,255,0)");
    mg.addColorStop(0.5, "rgba(230,238,255,0.055)");
    mg.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = mg; g.fillRect(-W, -H * 0.16, W * 2, H * 0.32);
    for (let i = 0; i < 300; i++) {
      const sx = mrand(-W * 0.75, W * 0.75);
      const sy = (Math.random() + Math.random() + Math.random() - 1.5) / 1.5 * H * 0.13;
      g.globalAlpha = Math.random() * 0.5 + 0.08;
      g.fillStyle = "#ffffff";
      const ss = Math.random() < 0.92 ? 1 : 2;
      g.fillRect(sx, sy, ss, ss);
    }
    g.restore(); g.globalAlpha = 1;
  }
  return cv;
}
function buildSky(idx) {
  // far + near nebula layers merged into ONE canvas, so each frame
  // paints the whole sky with a single image instead of two layers
  const far = buildNebulaFor(idx, true);
  const near = buildNebulaFor(idx, false);
  const cv = document.createElement("canvas");
  cv.width = far.width; cv.height = far.height;
  const g = cv.getContext("2d");
  g.drawImage(far, 0, 0);
  g.drawImage(near, 0, 0);
  return cv;
}
function setSector(idx, instant) {
  skyPrevCv = instant ? null : skyCv;
  S.sector = idx;
  skyCv = buildSky(idx);
  S.sectorFade = instant ? 1 : 0;
  resetPlanet();
  initGalaxies(); // the galaxy model rotates with the sector
}
let moonImgEl = null;
function moonImg() { // lazy art slot, same pattern as the planets
  if (typeof Image === "undefined") return null;
  if (!moonImgEl) { moonImgEl = new Image(); moonImgEl.src = "sprites/moon.png"; }
  return moonImgEl.complete && moonImgEl.naturalWidth > 0 ? moonImgEl : null;
}
// the moon art, used as a small distant planet of its own: it drifts
// slowly down the sky and wraps around - it does not orbit anything
const moonBody = { x: 0, y: 0, size: 64, sp: 2.2, init: false };
function resetMoonBody(fromTop) {
  moonBody.size = mrand(54, 84) * sceneryScale();
  moonBody.x = mrand(moonBody.size, Math.max(moonBody.size + 1, W - moonBody.size));
  moonBody.y = fromTop ? -moonBody.size : mrand(0, H * 0.35);
}
function drawMoonBody() {
  const img = moonImg();
  if (!img) return; // art only
  ctx.save();
  ctx.globalAlpha = 0.85;
  ctx.drawImage(img, moonBody.x - moonBody.size / 2, moonBody.y - moonBody.size / 2, moonBody.size, moonBody.size);
  ctx.restore();
}
// (first placement happens in resize(), once W/H are real)
const haloCvs = [];
function haloCv(idx) {
  if (!haloCvs[idx]) {
    const cv = document.createElement("canvas");
    cv.width = cv.height = 256;
    const g = cv.getContext("2d");
    const gr = g.createRadialGradient(128, 128, 58, 128, 128, 128);
    gr.addColorStop(0, SECTORS[idx].planet[0] + "2e"); gr.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
    haloCvs[idx] = cv;
  }
  return haloCvs[idx];
}
// the same on-screen test drawPlanet uses: scenery effects (gravity)
// must never act while the body itself is off-screen
function planetVisible() {
  const r = planet.size / 2;
  return planet.y + r > -10 && planet.y - r < H + 10;
}
function drawPlanet() {
  const sec = SECTORS[S.sector];
  const px = planet.x + Math.sin(planet.sway) * 14, py = planet.y, r = planet.size / 2;
  if (py + r < -10 || py - r > H + 10) return;
  // atmosphere: a soft halo of the planet's own light colour,
  // pre-rendered once per sector instead of a gradient every frame
  ctx.drawImage(haloCv(S.sector), px - r * 1.55, py - r * 1.55, r * 3.1, r * 3.1);
  const img = planetImg(S.sector);
  ctx.save();
  ctx.globalAlpha = 0.92;
  if (img && img.complete && img.naturalWidth > 0) {
    const dh = planet.size * 1.15, dw = dh * (img.naturalWidth / img.naturalHeight);
    ctx.drawImage(img, px - dw / 2, py - dh / 2, dw, dh);
  }
  ctx.restore();
}

// galaxies. images in sprites/galaxy-*.png, art only.
const GALAXY_ART = [
  { file: "sprites/galaxy-spiral.png", img: null },
  { file: "sprites/galaxy-ellip.png", img: null },
  { file: "sprites/galaxy-cluster.png", img: null },
  { file: "sprites/galaxy-barred.png", img: null },
  { file: "sprites/galaxy-ring.png", img: null },
  { file: "sprites/galaxy-starburst.png", img: null },
];
function galaxyImg(i) {
  const a = GALAXY_ART[i];
  if (!a.img) {
    try { const im = new Image(); im.src = a.file; a.img = im; }
    catch (e) { a.img = { complete: false }; }
  }
  return a.img;
}
const galaxies = [];
// drawn aspect of each galaxy model, measured from the files -
// placement keeps the wide ones from spilling far past the edges
const GALAXY_ASPECT = [1.753, 1.707, 1, 1.333, 1.323, 1.306];
function initGalaxies() {
  galaxies.length = 0;
  const gs = sceneryScale();
  // one galaxy only: the sky stays clean - but WHICH model it is
  // rotates by sector, so each sector's sky has its own galaxy
  const gtype = S.sector % GALAXY_ART.length;
  const gsize = mrand(110, 150) * gs;
  const hw = gsize * (GALAXY_ASPECT[gtype] || 1) / 2; // half the DRAWN width
  const defs = [{ type: gtype, size: gsize, yMax: 0.4, xMin: Math.min(hw * 0.8, W / 2), xMax: Math.max(W - hw * 0.8, W / 2) }];
  for (const d of defs) {
    // Galaxies are placed WIDE apart: pure random spots used to land
    // two of them on top of each other, which reads fake. Try for a
    // well-separated spot; if none comes up, take the far side of the
    // sky from the first galaxy.
    let x = mrand(d.xMin, d.xMax), y = mrand(50, H * d.yMax), placed = false;
    for (let t = 0; t < 24 && !placed; t++) {
      const cx = mrand(d.xMin, d.xMax), cy = mrand(50, H * d.yMax);
      if (galaxies.every(g => Math.hypot(g.x - cx, g.y - cy) > (g.size + d.size) * 0.95 + 60)) { x = cx; y = cy; placed = true; }
    }
    if (!placed && galaxies.length) { x = galaxies[0].x < W / 2 ? d.xMax : d.xMin; y = mrand(50, H * d.yMax); }
    // The spiral and elliptical art is much wider than tall, so they
    // only ever get a shallow tilt - a random roll could stand them
    // vertical, and they never spin (vr 0) so they can't drift there.
    galaxies.push({ type: d.type, x, y, size: d.size, rot: d.type === 2 ? 0 : mrand(-0.38, 0.38), vr: 0 });
  }
}
function drawGalaxies() {
  for (const gx of galaxies) {
    ctx.save();
    ctx.translate(gx.x, gx.y); ctx.rotate(gx.rot);
    ctx.globalAlpha = 0.58;
    const img = galaxyImg(gx.type);
    if (img && img.complete && img.naturalWidth > 0) {
      const dh = gx.size, dw = dh * (img.naturalWidth / img.naturalHeight);
      ctx.drawImage(img, -dw / 2, -dh / 2, dw, dh);
    }
    ctx.restore();
  }
  ctx.globalAlpha = 1;
}
// distant traffic: capital ship + station drifting by in the far background.
// only drawn if sprites/capital-ship.png / station.png exist.
const SHIP_ART = { file: "sprites/capital-ship.png", img: null };
const STATION_ART = { file: "sprites/station.png", img: null };
function bgImg(a) {
  if (!a.img) {
    try { const im = new Image(); im.src = a.file; a.img = im; }
    catch (e) { a.img = { complete: false }; }
  }
  return a.img;
}
function bgReady(a) { const im = bgImg(a); return im && im.complete && im.naturalWidth > 0; }
const bgShip = { active: false, x: 0, y: 0, dir: 1, t: 20 };
const bgStation = { active: false, x: 0, y: 0, dir: 1, t: 8, sway: 0, size: 110 };
function updateBgProps(dt) {
  if (!bgShip.active) {
    bgShip.t -= dt;
    if (bgShip.t <= 0 && bgReady(SHIP_ART)) {
      bgShip.dir = Math.random() < 0.5 ? 1 : -1;
      bgShip.x = bgShip.dir > 0 ? -390 : W + 390;
      bgShip.y = rand(H * 0.10, H * 0.30);
      bgShip.active = true;
    }
  } else {
    bgShip.x += bgShip.dir * 7 * dt; // a slow, stately crossing
    if (bgShip.x < -420 || bgShip.x > W + 420) { bgShip.active = false; bgShip.t = rand(45, 75); }
  }
  if (!bgStation.active) {
    bgStation.t -= dt;
    if (bgStation.t <= 0 && bgReady(STATION_ART)) {
      bgStation.dir = Math.random() < 0.5 ? 1 : -1;
      bgStation.x = bgStation.dir > 0 ? -90 : W + 90;
      bgStation.y = rand(H * 0.06, H * 0.20);
      bgStation.size = rand(96, 128);
      bgStation.active = true;
    }
  } else {
    bgStation.x += bgStation.dir * 2.2 * dt; // barely moving: it is parked far away
    bgStation.sway += dt;
    if (bgStation.x < -120 || bgStation.x > W + 120) { bgStation.active = false; bgStation.t = rand(50, 90); }
  }
}
function drawBgProps() {
  if (bgShip.active && bgReady(SHIP_ART)) {
    const im = SHIP_ART.img, dw = Math.min(W * 0.72, 360), dh = dw * (im.naturalHeight / im.naturalWidth);
    ctx.save();
    ctx.globalAlpha = 0.5;
    ctx.translate(bgShip.x, bgShip.y);
    if (bgShip.dir < 0) ctx.scale(-1, 1);
    ctx.drawImage(im, -dw / 2, -dh / 2, dw, dh);
    ctx.restore();
  }
  if (bgStation.active && bgReady(STATION_ART)) {
    const im = STATION_ART.img, dh = bgStation.size, dw = dh * (im.naturalWidth / im.naturalHeight);
    ctx.save();
    ctx.globalAlpha = 0.45;
    ctx.translate(bgStation.x, bgStation.y + Math.sin(bgStation.sway * 0.5) * 3);
    ctx.rotate(Math.sin(bgStation.sway * 0.21) * 0.06); // the ring turns, almost imperceptibly
    ctx.drawImage(im, -dw / 2, -dh / 2, dw, dh);
    ctx.restore();
  }
  ctx.globalAlpha = 1;
}

function buildBackdrops() {
  skyCv = buildSky(S.sector);
  skyPrevCv = null;
  S.sectorFade = 1;
  vigCv = document.createElement("canvas");
  vigCv.width = Math.max(2, W >> 1); vigCv.height = Math.max(2, H >> 1);
  const v = vigCv.getContext("2d");
  v.scale(0.5, 0.5);
  const vg = v.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.36, W / 2, H / 2, Math.max(W, H) * 0.72);
  vg.addColorStop(0, "rgba(0,0,0,0)"); vg.addColorStop(1, "rgba(0,0,5,0.55)");
  v.fillStyle = vg; v.fillRect(0, 0, W, H);
}

// input
const keys = {};
const padPrev = { b: false, start: false };
function pollPadPause() { // Start button toggles pause, even while paused
  try {
    const gp = navigator.getGamepads ? (navigator.getGamepads()[0] || navigator.getGamepads()[1]) : null;
    if (!gp) return;
    const sBtn = !!(gp.buttons[9] && gp.buttons[9].pressed);
    if (sBtn && !padPrev.start && (S.running || S.paused)) togglePause();
    padPrev.start = sBtn;
  } catch (e) {}
}
let lastInput = "mouse"; // whichever device acted last owns steering
const GAME_KEYS = ["Space", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "KeyW", "KeyA", "KeyS", "KeyD", "KeyP", "KeyM", "KeyB", "Escape"];
document.addEventListener("keydown", (e) => {
  // when a menu control (slider, button) has focus, the keyboard
  // belongs to it - don't swallow Space/arrows it needs
  const tag = e.target && e.target.tagName;
  if (tag === "INPUT" || tag === "BUTTON" || tag === "SELECT" || tag === "TEXTAREA") {
    if (e.code === "Escape") togglePause();
    return;
  }
  if (GAME_KEYS.includes(e.code)) e.preventDefault();
  if (e.repeat) return;
  keys[e.code] = true; lastInput = "kbd";
  if (e.code === "KeyP" || e.code === "Escape") togglePause();
  if (e.code === "KeyM") toggleMute();
  if (e.code === "KeyB") fireBomb();
  if (e.code === "Space" && !S.running) {
    if (Date.now() - S.overAt < 800) return; // don't skip the death screen by mashing fire
    startGame();
  }
});
document.addEventListener("keyup", (e) => { keys[e.code] = false; });

// touch steering: "drag" (relative, finger never covers the ship) or
// "follow" (ship eases toward the fingertip, mouse-style). mobile only.
let touchMode = "drag";
try { const sm = store.get("sfTouch", "drag"); touchMode = (sm === "follow") ? "follow" : "drag"; } catch (e) {}
let dragId = null, dragX = 0, dragY = 0;
let followId = null;
const followT = { x: 0, y: 0 };
function setFollow(t) {
  followT.x = clamp(t.clientX, 24, W - 24);
  followT.y = clamp(t.clientY - 80, H * 0.22, H - 56); // ship rides above the fingertip
}
function setTouchMode(m) {
  touchMode = (m === "follow") ? "follow" : "drag";
  followId = null; dragId = null;
  try { store.set("sfTouch", touchMode); } catch (e) {}
  if (document.querySelectorAll) {
    document.querySelectorAll("[data-tm]").forEach((b) =>
      b.classList.toggle("on", b.dataset.tm === touchMode));
  }
}
canvas.addEventListener("touchstart", (e) => {
  const t = e.changedTouches[0];
  if (touchMode === "follow") {
    if (followId === null) { followId = t.identifier; setFollow(t); }
  } else if (dragId === null) { dragId = t.identifier; dragX = t.clientX; dragY = t.clientY; }
  e.preventDefault();
}, { passive: false });
canvas.addEventListener("touchmove", (e) => {
  for (const t of e.changedTouches) {
    if (touchMode === "follow") { if (t.identifier === followId) setFollow(t); continue; }
    if (t.identifier !== dragId) continue;
    player.x = clamp(player.x + (t.clientX - dragX) * 1.25, 24, W - 24);
    player.y = clamp(player.y + (t.clientY - dragY) * 1.25, H * 0.25, H - 56);
    dragX = t.clientX; dragY = t.clientY;
  }
  e.preventDefault();
}, { passive: false });
const endTouch = (e) => {
  for (const t of e.changedTouches) {
    if (t.identifier === followId) followId = null;
    if (t.identifier === dragId) dragId = null;
  }
};
canvas.addEventListener("touchend", endTouch);
canvas.addEventListener("touchcancel", endTouch);

// mouse: move-to-follow + click/hold to fire (desktop)
const mouse = { x: 0, y: 0, t: 0, down: false };
canvas.addEventListener("mousemove", (e) => { mouse.x = e.clientX; mouse.y = e.clientY; mouse.t = performance.now(); lastInput = "mouse"; });
canvas.addEventListener("mousedown", (e) => { mouse.down = true; mouse.x = e.clientX; mouse.y = e.clientY; mouse.t = performance.now(); lastInput = "mouse"; });
window.addEventListener("mouseup", () => { mouse.down = false; });

bombBtn.addEventListener("click", (e) => { e.preventDefault(); fireBomb(); });

document.addEventListener("visibilitychange", () => { if (document.hidden) pauseGame(true); });
window.addEventListener("blur", () => pauseGame(true));
window.addEventListener("resize", () => { clearTimeout(window.__rzT); window.__rzT = setTimeout(resize, 120); });

// enemies
const ECFG = {
  basic:     { hp: 1, score: 100, r: 16, shotDmg: 10, shotSpd: 250 },
  fast:      { hp: 1, score: 150, r: 15, shotDmg: 8,  shotSpd: 300 },
  tank:      { hp: 5, score: 300, r: 20, shotDmg: 12, shotSpd: 240 },
  diver:     { hp: 2, score: 200, r: 14, shotDmg: 0,  shotSpd: 0 },
  sniper:    { hp: 2, score: 250, r: 15, shotDmg: 18, shotSpd: 340 },
  splitter:  { hp: 3, score: 250, r: 17, shotDmg: 10, shotSpd: 260 },
  minelayer: { hp: 2, score: 300, r: 18, shotDmg: 0,  shotSpd: 0 },
  mine:      { hp: 1, score: 50,  r: 10, shotDmg: 15, shotSpd: 0 },
  carrier:   { hp: 26, score: 800, r: 52, shotDmg: 16, shotSpd: 210 },
  cdrone:    { hp: 1, score: 40,  r: 13, shotDmg: 0,  shotSpd: 0 },
};
function spawnEnemy(type, x, y, side, shielded) {
  const c = ECFG[type];
  const e = {
    type, x: x !== undefined ? x : rand(40, W - 40), y: y !== undefined ? y : -40,
    vx: 0, vy: 0, hp: c.hp, maxHp: c.hp, score: c.score, r: c.r,
    t: rand(0, 10), fireT: rand(1.0, 2.2), flash: 0,
    phase: 0, phaseT: 0, tx: 0, ty: 0, sx: 0, burst: 0, burstT: 0,
    sh: 0, hist: null, follow: null, mineT: 0, droneT: 0, // shield charges / snake trail / mine + drone timers
    warped: false, warpT: 0, trailT: 0,
  };
  const w = S.wave;
  const aggro = Math.pow(0.96, w); // shoot more often on later waves
  if (shielded && (type === "tank" || type === "diver" || type === "sniper" || type === "splitter")) e.sh = 3;
  if (side) e.vx = (e.x < W / 2 ? 1 : -1) * rand(110, 160);
  if (type === "basic")    { e.hp = e.maxHp = 1; e.vy = 100 + w * 11; e.fireT = rand(2.2, 3.4) * aggro; }
  if (type === "fast")     { e.hp = e.maxHp = 1; e.vy = 180 + w * 14; e.sx = e.x; }
  if (type === "tank")     { e.hp = e.maxHp = 5 + Math.floor(w * 0.75); e.vy = 58; e.fireT = rand(1.1, 1.7) * aggro; }
  if (type === "diver")    { e.hp = e.maxHp = 2; e.vy = 130; }
  if (type === "sniper")   { e.hp = e.maxHp = 2; e.vy = 90; e.sx = e.x; e.fireT = rand(1.6, 2.6) * aggro; }
  if (type === "splitter") { e.hp = e.maxHp = 3; e.vy = 85 + w * 8; e.fireT = rand(2.4, 3.6) * aggro; }
  if (type === "minelayer"){ e.hp = e.maxHp = 2; e.vy = 95; e.mineT = rand(1.2, 2.0); }
  if (type === "mine")     { e.hp = e.maxHp = 1; e.vy = 32; e.fuse = 15; }
  if (type === "carrier")  { e.hp = e.maxHp = 26 + Math.floor(w * 1.5); e.vy = 46; e.droneT = 1.6; e.fireT = rand(2.2, 3.2); }
  if (type === "cdrone")   { e.hp = e.maxHp = 1; e.vy = 125 + w * 6; }
  const ehpK = diffDef().ehp; // difficulty scales enemy hull
  // wave scaling: enemy hulls grow every wave, faster after wave 9.
  // This is what makes hangar upgrades and better ships necessary
  // instead of optional - before this, most enemies had wave-1 HP
  // forever and a stock ship cruised to wave 13-14 untouched.
  // Mines and carrier drones are exempt: their threat is numbers
  // and speed, not hull.
  if (type !== "mine" && type !== "cdrone") {
    const wMul = 1 + 0.10 * (w - 1) + Math.max(0, w - 9) * 0.06;
    e.hp = e.maxHp = Math.max(1, Math.round(e.hp * wMul));
  }
  if (ehpK !== 1) { e.hp = e.maxHp = Math.max(1, Math.round(e.hp * ehpK)); }
  enemies.push(e);
  return e;
}
function mineCount() {
  let n = 0;
  for (const e of enemies) if (e.type === "mine") n++;
  return n;
}
function droneCount() {
  let n = 0;
  for (const e of enemies) if (e.type === "cdrone") n++;
  return n;
}
// V formation: 5 basics sweeping in together
function spawnV() {
  const cx = rand(W * 0.3, W * 0.7);
  const offs = [[0, 0], [-46, -44], [46, -44], [-92, -88], [92, -88]];
  for (const [ox, oy] of offs) spawnEnemy("basic", clamp(cx + ox, 30, W - 30), -40 + oy);
}
// snake formation: 4 fasts, followers trail the leader
function spawnSnake() {
  let prev = null;
  for (let k = 0; k < 4; k++) {
    const e = spawnEnemy("fast", rand(W * 0.3, W * 0.7), -40 - k * 46);
    e.follow = prev; e.hist = [];
    prev = e;
  }
}
// line sweep: a row of fasts crossing together, patrol anchors set so
// the row holds its shape as it descends
function spawnLine() {
  const cx = rand(W * 0.35, W * 0.65);
  for (let k = 0; k < 5; k++) {
    const x = clamp(cx + (k - 2) * 56, 30, W - 30);
    const e = spawnEnemy("fast", x, -40 - Math.abs(k - 2) * 8);
    e.sx = x;
  }
}
// pincer: two trios slide in from both top corners and converge
function spawnPincer() {
  for (let k = 0; k < 3; k++) {
    spawnEnemy("basic", -30, 60 + k * 55, true);
    spawnEnemy("basic", W + 30, 60 + k * 55, true);
  }
}
// escort: a tank screened by four guards flying at its pace
function spawnEscort() {
  const cx = rand(W * 0.35, W * 0.65);
  const lead = spawnEnemy("tank", cx, -60);
  for (const [ox, oy] of [[-58, -6], [58, -6], [-40, -64], [40, -64]]) {
    const g = spawnEnemy("basic", clamp(cx + ox, 30, W - 30), -60 + oy);
    g.vy = lead.vy; // guards keep station with the tank
  }
}
// dive squad: three divers entering in sequence, so their dives
// come one after another instead of all at once
function spawnDiveSquad() {
  const cx = rand(W * 0.3, W * 0.7);
  for (let k = 0; k < 3; k++) spawnEnemy("diver", clamp(cx + (k - 1) * 64, 30, W - 30), -40 - k * 130);
}

// bosses: 3 distinct dreadnoughts, scaling tiers
const BOSS_DEFS = [
  { id: "warden", name: "WARDEN", spr: "bossWarden", color: "#f87171",
    hp: 168, score: 2000, r: 48, attacks: ["spread", "rings", "summon"], tierAttacks: ["burst"] },
  { id: "lancer", name: "LANCER", spr: "bossLancer", color: "#c084fc",
    hp: 140, score: 2500, r: 40, attacks: ["burst", "sweep", "dash"], tierAttacks: ["rings"] },
  { id: "hive",   name: "HIVE",   spr: "bossHive",   color: "#4ade80",
    hp: 224, score: 3000, r: 52, attacks: ["spiral", "missiles", "hatch"], tierAttacks: ["spread"] },
];
function bossForWave(w) { // w % 3 === 0
  const idx = Math.round(w / 3) - 1;
  return { def: BOSS_DEFS[idx % 3], tier: Math.floor(idx / 3) };
}
function spawnBoss(defId, tier, mini, x, y) {
  const def = BOSS_DEFS.find((d) => d.id === defId) || BOSS_DEFS[0];
  tier = tier || 0;
  const hpMul = (mini ? 0.30 : 1) * (1 + 0.55 * tier) * (mini ? 1 : 1 + 0.06 * Math.max(0, S.wave - 3));
  const atk = def.attacks.slice(0, mini ? 2 : 3);
  if (!mini && tier >= 1) atk.push(...def.tierAttacks); // higher tiers: extra weapons
  const hp = Math.round(def.hp * hpMul);
  const e = {
    type: "boss", def, tier, mini: !!mini,
    x: x !== undefined ? x : W / 2, y: y !== undefined ? y : -80,
    vx: 0, vy: 70, hp, maxHp: hp,
    score: mini ? 800 : Math.round(def.score * (1 + 0.5 * tier)),
    r: mini ? Math.round(def.r * 0.55) : def.r,
    t: rand(0, 10), fireT: 1.2, flash: 0,
    atk: atk[0], atkIdx: 0, atkT: 1.8, attacks: atk,
    phase: 0, phaseT: 0, tx: 0, ty: 0, sx: 0, burst: 0, burstT: 0,
    sweepA: 0, dash: 0, dashT: 0,
    enraged: false, enrageT: 0, erT: 0,
    compT: mini ? 0 : 12, compN: 0, // companion timer (main bosses only)
  };
  enemies.push(e);
  return e;
}
function minisAlive() {
  for (const e of enemies) if (e.type === "boss" && e.mini) return true;
  return false;
}
function spawnCompanion(boss) {
  // a demoted earlier boss joins the fight as a companion - rare, not common
  if (minisAlive()) return;
  const idx = BOSS_DEFS.indexOf(boss.def);
  const prev = BOSS_DEFS[(idx + BOSS_DEFS.length - 1) % BOSS_DEFS.length];
  const m = spawnBoss(prev.id, 0, true, rand(W * 0.25, W * 0.75), -60);
  floater(m.x, 130, prev.name + " ASSIST", prev.color, true);
  sfx.warn(); buzz([40, 40, 40]);
}

// wave themes: every wave feels different
const THEMES = [
  { id: "first",   label: "FIRST CONTACT",  bag: [["basic", 1]], int: 1.05 },
  { id: "swarm",   label: "SWARM",          bag: [["fast", 13], ["basic", 8], ["diver", 5]], int: 0.72 },
  { id: "armored", label: "ARMORED COLUMN", bag: [["tank", 10], ["diver", 6], ["basic", 6]], int: 1.0 },
  { id: "ambush",  label: "AMBUSH",         bag: [["sniper", 8], ["diver", 8], ["fast", 7]], int: 0.85, sides: true },
  { id: "cross",   label: "CROSSFIRE",      bag: [["basic", 8], ["sniper", 7], ["tank", 6], ["diver", 5]], int: 0.85 },
  { id: "surge",   label: "SURGE",          bag: [["basic", 9], ["fast", 8], ["tank", 6], ["diver", 5], ["sniper", 5]], int: 0.62, qmul: 1.3 },
];
const MOD_LABEL = { shielded: "SHIELDED", fast: "FAST ROUNDS", formation: "FORMATIONS" };
function pickType() {
  if (S.wave === 1) return "basic";
  const bag = S.bag || S.theme.bag;
  let total = 0;
  for (const [, wt] of bag) total += wt;
  let r = R() * total;
  for (const [t, wt] of bag) { r -= wt; if (r <= 0) return t; }
  return "basic";
}

// waves
function startWave(n) {
  S.wave = n;
  const secChanged = sectorForWave(n) !== S.sector;
  if (secChanged) { setSector(sectorForWave(n), n === 1); S.hazardT = 6; S.hazardWarn = 0; S.stormT = 0; S.flareT = 0; gates.length = 0; }
  S.spawned = 0; S.spawnT = 1.0; S.rogue = false;
  if (S.running && n > 1) { // wave-clear salvage bonus
    const bonus = 25 + n * 2;
    S.runSalvage = (S.runSalvage || 0) + bonus;
    floater(W / 2, H * 0.22, "SALVAGE +" + bonus, "#aeb9c6", false);
  }
  S.rogueRoll = n >= 6 && n % 3 !== 0 && R() < 0.25; // ~1 wave in 4, from wave 6
  S.bossWave = S.mode === "bossrush" ? true : (n % 3 === 0); // boss rush: every wave is a boss
  S.mods = [];
  waveEl.textContent = n;
  if (S.bossWave) {
    const { def, tier } = bossForWave(S.mode === "bossrush" ? n * 3 : n); // rush cycles bosses + tiers
    S.bossWarn = 2.4;
    showBanner("WARNING", def.name + (tier > 0 ? " - TIER " + (tier + 1) : "") + " approaching", "warn", 2.4);
    sfx.warn(); buzz([50, 60, 50]);
  } else {
    let theme;
    if (n === 1) { theme = THEMES[0]; }
    else {
      const pool = THEMES.slice(1);
      do { theme = pool[(R() * pool.length) | 0]; } while (theme.id === S.lastTheme);
    }
    S.theme = theme; S.lastTheme = theme.id;
    // wave-scaled bag: new enemy types join as waves climb
    const bag = theme.bag.map(([t, w]) => [t, w]);
    if (n >= 3) bag.push(["splitter", 4]);
    if (n >= 4) bag.push(["minelayer", 3]);
    if (n >= 5) { const tk = bag.find((b) => b[0] === "tank"); if (tk) tk[1] += 3; }
    S.bag = bag;
    // wave modifiers: new rules on later waves
    if (n >= 4 && R() < 0.45) {
      const mods = ["shielded", "fast", "formation"];
      S.mods.push(mods[(R() * mods.length) | 0]);
      if (n >= 7 && R() < 0.35) {
        const m2 = mods[(R() * mods.length) | 0];
        if (!S.mods.includes(m2)) S.mods.push(m2);
      }
    }
    S.quota = n === 1 ? 8 : Math.round((8 + n * 2.2) * (theme.qmul || 1));
    const modTxt = S.mods.length ? " · " + S.mods.map((m) => MOD_LABEL[m]).join(" · ") : "";
    if (secChanged && n > 1) showBanner(SECTORS[S.sector].name, "WAVE " + n + " · " + theme.label + modTxt, "sector", 2.2);
    else showBanner("WAVE " + n, theme.label + modTxt, "", 1.8);
  }
}
function waveProgress() {
  if (S.bossWave) {
    if (S.boss) return 1 - S.boss.hp / S.boss.maxHp;
    if (S.bossWarn > 0) return 0; // warning phase: bar starts empty
    return minisAlive() ? 0.99 : 1;
  }
  return clamp(S.spawned / Math.max(1, S.quota), 0, 1);
}
// between-wave upgrade picks: after each wave, choose 1 of 3. The
// world freezes while the cards are up (frame() renders only).

// sector hazards: each of the four new sectors has one, telegraphed
// before it bites. Gravity is ambient (the black hole is right there).
function sectorHazard() { return SECTORS[S.sector].hazard || null; }
function updateHazards(dt) {
  // laser gates tick down and bite in any wave state once spawned
  for (let i = gates.length - 1; i >= 0; i--) {
    const g = gates[i];
    g.t -= dt;
    if (g.t <= 0) { gates.splice(i, 1); continue; }
    if (g.t <= g.active && !g.hit &&
        Math.abs(player.y - g.y) < 9 && (player.x < g.gapX - g.gapW / 2 || player.x > g.gapX + g.gapW / 2)) {
      g.hit = true;
      hurtPlayer(12);
    }
  }
  if (S.flareT > 0) S.flareT -= dt;
  const hz = sectorHazard();
  if (!hz || hz === "gravity" || S.boss || S.bossWave || S.bossWarn > 0) return;
  if (S.hazardWarn > 0) { // telegraph running: count down to the event
    S.hazardWarn -= dt;
    if (S.hazardWarn <= 0) {
      if (hz === "meteors") { S.stormT = 3.6; S.hazardT = 0; }
      else if (hz === "flare") { S.flareT = 6; S.hazardT = rand(10, 14); }
    }
    return;
  }
  if (hz === "meteors" && S.stormT > 0) {
    S.stormT -= dt;
    S.hazardT -= dt;
    if (S.hazardT <= 0) {
      S.hazardT = 0.15;
      spawnRoid(R() < 0.5 ? "small" : "mid", rand(30, W - 30), -46, rand(-110, 110), rand(400, 540));
    }
    if (S.stormT <= 0) S.hazardT = rand(8, 12);
    return;
  }
  S.hazardT -= dt;
  if (S.hazardT > 0) return;
  if (hz === "meteors") { showBanner("METEOR STORM", "incoming", "warn", 1.1); S.hazardWarn = 1.2; }
  else if (hz === "flare") { showBanner("SOLAR FLARE", "enemy fire speeds up", "warn", 1.1); S.hazardWarn = 1.2; }
  else if (hz === "gates") {
    gates.push({ y: rand(H * 0.3, H * 0.72), gapX: rand(90, W - 90), gapW: rand(120, 170), t: 3.4, active: 2.2, hit: false });
    S.hazardT = rand(7, 10);
  }
}
function director(dt) {
  if (S.bossWarn > 0) {
    S.bossWarn -= dt;
    if (S.bossWarn <= 0) {
      const { def, tier } = bossForWave(S.mode === "bossrush" ? S.wave * 3 : S.wave);
      S.boss = spawnBoss(def.id, tier, false);
      bossNameEl.textContent = def.name + (tier > 0 ? " +" + tier : "");
      bossBar.classList.remove("hidden");
      sfx.warn();
    }
    return;
  }
  if (S.boss) return; // main boss active
  if (S.bossWave) {
    // boss down: mop up any companion minis before advancing
    if (minisAlive()) return;
    if (S.waveBreak <= 0) S.waveBreak = 2.6;
    S.waveBreak -= dt;
    if (S.waveBreak <= 0) startWave(S.wave + 1);
    return;
  }
  if (S.waveBreak > 0) {
    S.waveBreak -= dt;
    if (S.waveBreak <= 0) startWave(S.wave + 1);
    return;
  }
  // carriers arrive on their own clock from wave 7: at most one
  // alive, and never during a boss wave
  if (S.wave >= 7 && !S.bossWave) {
    S.carrierT -= dt;
    if (S.carrierT <= 0) {
      S.carrierT = rand(20, 30);
      if (!enemies.some(e => e.type === "carrier")) spawnEnemy("carrier", W / 2, -100);
    }
  }
  if (S.spawned < S.quota) {
    S.spawnT -= dt;
    if (S.spawnT <= 0) {
      const th = S.theme;
      const patChance = S.mods.includes("formation") ? 0.3 : (S.wave >= 3 ? 0.10 : 0);
      if (R() < patChance) {
        const roll = R();
        if (roll < 0.20) { spawnV(); S.spawned += 5; }
        else if (roll < 0.36) { spawnSnake(); S.spawned += 4; }
        else if (roll < 0.52) { spawnLine(); S.spawned += 5; }
        else if (roll < 0.68) { spawnPincer(); S.spawned += 6; }
        else if (roll < 0.84 && S.wave >= 3) { spawnDiveSquad(); S.spawned += 3; }
        else if (S.wave >= 4) { spawnEscort(); S.spawned += 5; }
        else { spawnV(); S.spawned += 5; }
      } else {
        const type = pickType();
        const shielded = S.mods.includes("shielded") && R() < 0.35;
        if (th.sides && R() < 0.3) {
          const left = R() < 0.5;
          spawnEnemy(type, left ? -30 : W + 30, rand(60, H * 0.35), true, shielded);
        } else spawnEnemy(type, undefined, undefined, false, shielded);
        S.spawned++;
      }
      S.spawnT = Math.max(0.34, th.int - S.wave * 0.02) * rand(0.7, 1.2);
    }
    // rogue boss: a demoted boss sometimes crashes a normal wave -
    // the chance is rolled ONCE per wave in startWave, not per frame
    if (!S.rogue && S.rogueRoll && S.spawned > S.quota * 0.35) {
      S.rogue = true; S.rogueRoll = false;
      const def = BOSS_DEFS[(R() * BOSS_DEFS.length) | 0];
      spawnBoss(def.id, 0, true);
      showBanner("ROGUE SIGNAL", def.name + " detected", "warn", 2.0);
      sfx.warn(); buzz([40, 40, 40]);
    }
  } else if (enemies.length === 0) {
    // wave clear: leftover hostile rounds dissolve with the wave
    clearEbullets();
    S.waveBonus = 150 * S.wave;
    addScore(S.waveBonus);
    S.hp = Math.min(S.maxHp, S.hp + 10);
    showBanner("WAVE CLEAR", "+" + S.waveBonus + " bonus", "gold", 2.0);
    sfx.waveClear();
    S.waveBreak = 2.4;
  }
}

// boss brains: 9 distinct attack patterns + enrage phases
function atkDur(a) {
  switch (a) {
    case "spread": return 3.2;
    case "rings": return 3.4;
    case "summon": return 2.6;
    case "burst": return 2.8;
    case "sweep": return 2.2;
    case "dash": return 2.8;
    case "spiral": return 3.0;
    case "missiles": return 3.0;
    case "hatch": return 3.0;
    default: return 3.0;
  }
}
function minionCount() {
  let n = 0;
  for (const e of enemies) if (e.type !== "boss") n++;
  return n;
}
function updateBoss(e, dt) {
  if (e.phase === 0) { // entrance
    e.y += e.vy * dt;
    if (e.y >= 130) e.phase = 1;
    return;
  }
  if (e.retreat) { // withdrawing: no attacks, flies off the top
    e.y -= 280 * dt;
    return;
  }
  if (e.mini) { // minis never hold a wave hostage: they withdraw after 50s
    e.miniT = (e.miniT === undefined ? 50 : e.miniT) - dt;
    if (e.miniT <= 0) {
      e.retreat = true;
      floater(e.x, Math.max(60, e.y + 40), "WITHDRAWN", "#8b9bb4");
      return;
    }
  }
  // enrage trigger at 50% HP: banner + brief invulnerable transition
  if (!e.enraged && e.hp <= e.maxHp / 2) {
    e.enraged = true;
    e.enrageT = 1.3;
    showBanner(e.def.name + " ENRAGED", "attacks intensify", "warn", 1.6);
    sfx.warn(); shake(0.5); buzz([60, 60, 60]);
  }
  if (e.enrageT > 0) { // transition: invulnerable, flashing
    e.enrageT -= dt;
    e.flash = 0.05;
    return;
  }
  // strafe (paused while dashing): glide toward the sine target at a
  // capped speed instead of snapping to it - no sideways teleport
  // when a dash ends or the entrance finishes
  if (e.dash === 0) {
    const spd = (e.mini ? 0.85 : 0.55) + e.tier * 0.1 + (e.enraged ? 0.15 : 0);
    const tx = W / 2 + Math.sin(e.t * spd) * W * (e.mini ? 0.22 : 0.32);
    const dx = tx - e.x, step = 420 * dt;
    e.x += Math.abs(dx) < step ? dx : Math.sign(dx) * step;
  }
  // cycle attacks
  e.atkT -= dt;
  if (e.atkT <= 0) {
    e.atkIdx = (e.atkIdx + 1) % e.attacks.length;
    e.atk = e.attacks[e.atkIdx];
    e.atkT = atkDur(e.atk);
    e.fireT = 0.3; e.burst = 0; e.burstT = 0; e.sweepA = -1.05;
    e.dash = 0; e.dashT = 0; e.vx = 0; e.vy = 0;
  }
  bossAttack(e, dt);
  // enraged bonus: extra aimed shots woven between patterns
  if (e.enraged) {
    e.erT -= dt;
    if (e.erT <= 0) { e.erT = 1.15; enemyShoot(e.x, e.y + 30, 300, true, true, 12); }
  }
  // companions: a demoted earlier boss joins mid-fight (main bosses only)
  if (!e.mini && e.compN < 2) {
    e.compT -= dt;
    if (e.compT <= 0) { spawnCompanion(e); e.compN++; e.compT = 16; }
  }
}
function bossAttack(e, dt) {
  const cx = e.x, cy = e.y + 30;
  const rate = Math.pow(0.9, e.tier) * (e.enraged ? 0.7 : 1); // higher tiers + enrage fire faster
  switch (e.atk) {
    case "spread": // WARDEN signature: aimed 5-fan
      e.fireT -= dt;
      if (e.fireT <= 0) { e.fireT = 1.1 * rate; spreadShot(cx, cy, 5, 0.17, 260, 12, true); }
      break;
    case "rings": // radial bullet ring
      e.fireT -= dt;
      if (e.fireT <= 0) {
        e.fireT = 1.7 * rate;
        const n = 16, off = e.t;
        for (let k = 0; k < n; k++) {
          const b = alloc(ebullets); if (!b) break;
          const a = k / n * TAU + off;
          b.x = e.x; b.y = e.y;
          b.vx = Math.cos(a) * 165; b.vy = Math.sin(a) * 165;
          b.grazed = false; b.boss = true; b.big = false; b.dmg = 10; b.homing = false; b.life = 0;
        }
        sfx.eshoot(); shake(0.25);
      }
      break;
    case "summon": // call reinforcements + aimed shot
      e.fireT -= dt;
      if (e.fireT <= 0) {
        e.fireT = 2.5 * rate;
        if (minionCount() < 5) {
          spawnEnemy("basic", clamp(e.x - 70, 40, W - 40), e.y + 40);
          spawnEnemy("basic", clamp(e.x + 70, 40, W - 40), e.y + 40);
        }
        enemyShoot(cx, cy, 270, true, true, 12);
      }
      break;
    case "burst": // LANCER signature: rapid aimed 3-round bursts
      e.fireT -= dt;
      if (e.fireT <= 0) { e.fireT = 0.62 * rate; e.burst = 3; e.burstT = 0; }
      if (e.burst > 0) {
        e.burstT -= dt;
        if (e.burstT <= 0) { e.burst--; e.burstT = 0.14; enemyShoot(cx, cy, 315, true, true, 12); }
      }
      break;
    case "sweep": { // sweeping beam arc
      e.fireT -= dt;
      if (e.fireT <= 0 && e.atkT < atkDur("sweep") - 0.35) { // brief telegraph
        e.fireT = 0.07;
        const base = Math.atan2(player.y - e.y, player.x - e.x);
        const b = alloc(ebullets);
        if (b) {
          const a = base + e.sweepA;
          b.x = e.x; b.y = e.y + 10;
          b.vx = Math.cos(a) * 235; b.vy = Math.sin(a) * 235;
          b.grazed = false; b.boss = true; b.big = false; b.dmg = 10; b.homing = false; b.life = 0;
        }
        e.sweepA += 0.08; // fan spans ~±61° around the player, not ~240°
      }
      break;
    }
    case "dash": // telegraph, then charge the player
      if (e.dash === 0) { e.dash = 1; e.dashT = 0.8; }
      if (e.dash === 1) {
        e.tx = player.x; e.ty = player.y;
        e.flash = 0.06; e.dashT -= dt;
        if (e.dashT <= 0) {
          const dx = e.tx - e.x, dy = e.ty - e.y, d = Math.hypot(dx, dy) || 1;
          e.vx = dx / d * 740; e.vy = dy / d * 740;
          e.dash = 2; e.dashT = 0.55;
          sfx.eshoot(); shake(0.3);
        }
      } else if (e.dash === 2) {
        e.x = clamp(e.x + e.vx * dt, 40, W - 40);
        e.y += e.vy * dt;
        e.dashT -= dt;
        if (e.dashT <= 0 || e.y > H - 140) { e.dash = 3; e.dashT = 0.7; e.vx = 0; e.vy = 0; }
      } else if (e.dash === 3) { // recover to the top
        e.y = Math.max(130, e.y - 200 * dt);
        e.dashT -= dt;
        if (e.dashT <= 0) e.dash = 0;
      }
      break;
    case "spiral": // HIVE signature: twin rotating spiral
      e.fireT -= dt;
      if (e.fireT <= 0) {
        e.fireT = 0.095;
        for (const off of [0, Math.PI]) {
          const b = alloc(ebullets); if (!b) continue;
          const a = e.sweepA + off;
          b.x = e.x; b.y = e.y;
          b.vx = Math.cos(a) * 190; b.vy = Math.sin(a) * 190;
          b.grazed = false; b.boss = true; b.big = false; b.dmg = 10; b.homing = false; b.life = 0;
        }
        e.sweepA += 0.45;
      }
      break;
    case "missiles": // homing missiles
      e.fireT -= dt;
      if (e.fireT <= 0) {
        e.fireT = 1.85 * rate;
        for (let k = -1; k <= 1; k++) {
          const b = alloc(ebullets); if (!b) continue;
          const a = Math.PI / 2 + k * 0.35;
          b.x = e.x + k * 24; b.y = e.y + 20;
          b.vx = Math.cos(a) * 235; b.vy = Math.sin(a) * 235; // launches at 235, accelerates to 430
          b.spd = 235; b.top = 430; b.trailT = 0;
          b.grazed = false; b.boss = true; b.big = false; b.dmg = 16; b.homing = true; b.life = 4;
        }
        sfx.eshoot();
      }
      break;
    case "hatch": // release divers + bullet ring
      e.fireT -= dt;
      if (e.fireT <= 0) {
        e.fireT = 3.0 * rate;
        if (minionCount() < 5) {
          spawnEnemy("diver", clamp(e.x - 50, 40, W - 40), e.y + 30);
          spawnEnemy("diver", clamp(e.x + 50, 40, W - 40), e.y + 30);
        }
        const n = 10, off = e.t;
        for (let k = 0; k < n; k++) {
          const b = alloc(ebullets); if (!b) break;
          const a = k / n * TAU + off;
          b.x = e.x; b.y = e.y;
          b.vx = Math.cos(a) * 155; b.vy = Math.sin(a) * 155;
          b.grazed = false; b.boss = true; b.big = false; b.dmg = 10; b.homing = false; b.life = 0;
        }
        sfx.eshoot();
      }
      break;
  }
}

// effects
function burst(x, y, sprName, n, spd, life, size) {
  n = Math.max(1, Math.round(n * PART_SCALE)); // small screens: lighter explosions
  if (reduceMotion) n = Math.ceil(n / 2); // Reduce Motion: fewer particles
  for (let i = 0; i < n; i++) {
    const p = alloc(parts); if (!p) return;
    const a = mrand(0, TAU), v = mrand(spd * 0.3, spd);
    p.x = x; p.y = y;
    p.vx = Math.cos(a) * v; p.vy = Math.sin(a) * v;
    p.life = p.max = mrand(life * 0.5, life);
    p.size = mrand(size * 0.6, size * 1.4);
    p.spr = SPR.dot[sprName]; p.drag = 0.96;
  }
}
function trailP(x, y, vx, vy, sprName, life, size) { // one thruster-trail particle
  const p = alloc(parts); if (!p) return;
  p.x = x; p.y = y; p.vx = vx; p.vy = vy;
  p.life = p.max = life; p.size = size;
  p.spr = SPR.dot[sprName]; p.drag = 0.94;
}
function floater(x, y, txt, color, big) {
  if (floaters.length > 24) floaters.shift();
  const f = { x: clamp(x, 60, W - 60), y, txt, color: color || "#fff", life: 1, big: !!big };
  floaters.push(f);
  return f;
}
function ring(x, y, maxR, color, width) {
  if (rings.length > 12) rings.shift();
  rings.push({ x, y, r: 6, maxR, color, width: width || 3, life: 1 });
}
function shake(amount) {
  if (reduceMotion) return;
  S.trauma = clamp(S.trauma + amount, 0, 1);
}
function showBanner(title, sub, cls, dur) {
  bannerTitle.textContent = title;
  bannerSub.textContent = sub || "";
  banner.className = cls || "";
  banner.classList.remove("hidden");
  S.bannerT = dur;
}

// scoring
function calcMult() { return Math.min(8, 1 + Math.floor(S.streak / 4)); }
function addScore(n) {
  S.score += Math.round(n * diffDef().score); // difficulty pays a score premium
  scoreEl.classList.remove("pop");
  void scoreEl.offsetWidth;
  scoreEl.classList.add("pop");
  if (S.score > S.best) { // persist immediately: quitting or closing
    S.best = S.score; bestEl.textContent = S.best; // the tab keeps it too
    store.set("sfBest", String(S.best));
  }
}
function registerKill(e) {
  S.kills++;
  S.streak++;
  if (S.diff === "insane") S.streak++; // INSANE mutator: no bomb, combo climbs twice as fast
  S.comboT = 2.5;
  const m = calcMult();
  if (m > S.mult) {
    S.mult = m; S.maxMult = Math.max(S.maxMult, m);
    sfx.comboUp(m);
    if (m === 4) streakBanner("RAMPAGE");
    else if (m === 6) streakBanner("FRENZY");
    else if (m === 8) streakBanner("UNSTOPPABLE");
  }
  const pts = e.score * S.mult;
  addScore(pts);
  S.runSalvage = (S.runSalvage || 0) + (e.type === "boss" ? 250 : (SALVAGE[e.type] || 3));
  floater(e.x, e.y - 10, "+" + pts, S.mult >= 4 ? "#fbbf24" : "#e8f4ff", S.mult >= 4);
  chargeBomb(6);
}
function streakBanner(txt) {
  if (banner.classList.contains("hidden")) showBanner(txt, "combo ×" + S.mult, "gold", 1.1);
}
function computeRank(score) {
  if (score >= 250000) return "S";
  if (score >= 120000) return "A";
  if (score >= 60000) return "B";
  if (score >= 25000) return "C";
  return "D";
}

// player weapons: levels change behavior, not just count
function fireInterval() {
  const wk = S.wtype === "homing" ? 2.3 : S.wtype === "spread" ? 1.05 : 1; // missiles launch slower
  return (player.rapid > 0 ? 0.075 : 0.15) * wk / fireMult();
}
function nearestEnemy(x, y, maxD, exclude) {
  let best = null, bd = (maxD || 1e9) * (maxD || 1e9);
  for (const e of enemies) {
    if (e === exclude) continue;
    if (e.dying) continue; // a boss in its death throes is not a target
    const dx = e.x - x, dy = e.y - y, d2 = dx * dx + dy * dy;
    if (d2 < bd) { bd = d2; best = e; }
  }
  return best;
}
function playerFire() {
  const bx = player.x, by = player.y - 30;
  const sd = shipDef();
  const mk = (x, y, vx, vy, opt) => {
    const b = alloc(pbullets); if (!b) return;
    b.x = x; b.y = y; b.vx = vx; b.vy = vy;
    b.dmg = dmgMult(); b.pierce = 0; b.laser = false; b.rico = false;
    // LANCE: its cannon really is a piercing cannon - every bolt
    // passes through one enemy (the hangar blurb promises exactly this)
    if (SAVE.ship === "lance" && S.wtype === "cannon") b.pierce = 1;
    b.bspr = (S.evolved && S.wtype === "cannon") ? "bulletCannonEvo" : sd.bullet;
    b.lastE = null; b.hitCd = 0; b.counted = false; b.lastRoid = null;
    b.hom = null; b.life = 0; b.turn = 0; b.spd = 0; b.top = 0; b.trailT = 0;
    b.bounces = 0;
    if (opt) Object.assign(b, opt);
    S.shots++;
  };
  if (player.overcharge > 0) {
    // OVERCHARGE: piercing laser bolts (ship damage multiplier included,
    // like every other shot - the Bulwark's x2 must apply here too)
    const od = 2 * dmgMult();
    mk(bx - 10, by, 0, -800, { dmg: od, pierce: 99, laser: true });
    mk(bx + 10, by, 0, -800, { dmg: od, pierce: 99, laser: true });
    mk(bx, by - 6, 0, -860, { dmg: od, pierce: 99, laser: true });
    sfx.laser();
  } else if (S.wtype === "spread") {
    // SPREAD: a fan of short-lived pellets; gun level adds pellets
    const evo = S.evolved;
    const n = (evo ? 7 : 5) + (player.weapon - 1);
    const pd = dmgMult() * (evo ? 0.6 : 0.45);
    for (let k = 0; k < n; k++) {
      const a = -Math.PI / 2 + (k - (n - 1) / 2) * 0.16;
      mk(bx, by, Math.cos(a) * 800, Math.sin(a) * 800,
        { dmg: pd, bspr: evo ? "bulletSpreadEvo" : "bulletSpread", life: 0.42 });
    }
    sfx.spread();
  } else if (S.wtype === "homing") {
    // HOMING: missiles that steer onto the nearest enemy (see the
    // bullet loop for the capped-turn pursuit)
    const evo = S.evolved;
    const n = (player.weapon >= 3 ? 2 : 1) + (evo ? 1 : 0);
    for (let k = 0; k < n; k++) {
      mk(bx + (k - (n - 1) / 2) * 16, by, (k - (n - 1) / 2) * 70, -260, {
        dmg: dmgMult() * (evo ? 2.4 : 1.7),
        bspr: evo ? "bulletHomingEvo" : "bulletHoming",
        hom: nearestEnemy(bx, by - 40, 9999, null),
        turn: 5.4, spd: 260, top: evo ? 540 : 480, life: 2.6,
      });
    }
    sfx.missile();
  } else if (player.weapon >= 3) {
    // L3: fixed fan spread - centre bolt pierces, side bolts fly
    // straight. (The old steering side bolts could stall mid-turn
    // and wander the screen; a fan can never do that.)
    mk(bx, by, 0, -740, { pierce: 1 });
    mk(bx - 14, by + 6, -120, -720);
    mk(bx + 14, by + 6, 120, -720);
    sfx.shootUp();
  } else if (player.weapon === 2) {
    mk(bx - 9, by, 0, -740); mk(bx + 9, by, 0, -740);
    sfx.shootUp();
  } else if (sd.twin) {
    // PHANTOM: twin shard cannons even at gun level 1
    mk(bx - 8, by, 0, -740); mk(bx + 8, by, 0, -740);
    sfx.shoot();
  } else { mk(bx, by, 0, -740); sfx.shoot(); }
  // muzzle flash (additive in render)
  burst(bx, by - 4, "wht", 2, 70, 0.12, 11);
}
function droneFire() {
  // orbiting drones shoot the nearest enemy; their shots ricochet once
  for (let d = 0; d < player.drones; d++) {
    const a = player.droneA + d * Math.PI;
    const dx = player.x + Math.cos(a) * 56, dy = player.y + Math.sin(a) * 56;
    const tgt = nearestEnemy(dx, dy, 520);
    if (!tgt) continue;
    const b = alloc(pbullets); if (!b) continue;
    const ang = Math.atan2(tgt.y - dy, tgt.x - dx);
    b.x = dx; b.y = dy;
    b.vx = Math.cos(ang) * 660; b.vy = Math.sin(ang) * 660;
    b.dmg = 1; b.pierce = 0; b.laser = false; b.rico = true; b.bspr = null;
    b.lastE = null; b.hitCd = 0; b.counted = false; b.lastRoid = null;
    b.hom = null; b.life = 0; b.turn = 0; b.spd = 0; b.top = 0; b.trailT = 0; b.bounces = 0;
    S.shots++;
  }
}
function bspd(s) { return (S.mods.includes("fast") ? s * 1.35 : s) * diffDef().ebs; } // FAST ROUNDS modifier + difficulty
function enemyShoot(x, y, spd, aimed, boss, dmg, homing, big) {
  const b = alloc(ebullets); if (!b) return;
  spd = bspd(spd) * 0.92; // hostile rounds fly a touch slower
  let vx = 0, vy = spd;
  if (aimed) {
    const dx = player.x - x, dy = player.y - y;
    const d = Math.hypot(dx, dy) || 1;
    vx = dx / d * spd; vy = dy / d * spd;
  }
  b.x = x; b.y = y; b.vx = vx; b.vy = vy;
  b.grazed = false; b.boss = !!boss; b.big = !!big;
  b.dmg = dmg || 12; b.homing = !!homing; b.life = homing ? 4 : 0;
  b.spd = Math.hypot(vx, vy); b.top = b.spd * 1.45; b.trailT = 0; // homing rounds accelerate too
  sfx.eshoot();
}
// fan of n shots centered on the player's direction
function spreadShot(x, y, n, fan, spd, dmg, boss) {
  spd = bspd(spd) * 0.92; // hostile rounds fly a touch slower
  const base = Math.atan2(player.y - y, player.x - x);
  for (let k = 0; k < n; k++) {
    const b = alloc(ebullets); if (!b) continue;
    const a = base + (k - (n - 1) / 2) * fan;
    b.x = x; b.y = y;
    b.vx = Math.cos(a) * spd; b.vy = Math.sin(a) * spd;
    b.grazed = false; b.boss = !!boss; b.dmg = dmg || 12; b.homing = false; b.life = 0; b.big = false;
  }
  sfx.eshoot();
}

// bomb: screen-clear charged by grazes + kills
function chargeBomb(n) {
  if (!S.running || S.bomb >= bombCap()) return;
  const was = S.bomb;
  S.bomb = Math.min(bombCap(), S.bomb + n * 1); // BOMB CHARGER pick
  if (was < 100 && S.bomb >= 100) { sfx.power(); floater(player.x, player.y - 44, "BOMB READY", "#fde047", true); }
}
function clearEbullets() { // hostile rounds dissolve (wave clear / boss down)
  for (const b of ebullets) {
    if (!b.active) continue;
    b.active = false;
    burst(b.x, b.y, "wht", 1, 90, 0.3, 8);
  }
}
function fireBomb() {
  if (!S.running || S.paused) return;
  if (!diffDef().bomb) { floater(player.x, player.y - 44, "NO BOMB ON INSANE", "#fde047", true); sfx.hit(); return; }
  if (S.bomb < 100) return;
  if (S.boss && S.boss.enrageT > 0) { // boss is phasing: a bomb now would be wasted on it
    floater(player.x, player.y - 44, "BOMB HELD", "#fde047", true);
    sfx.hit();
    return;
  }
  S.bomb -= 100; // bomb-bay upgrades bank extra charges in the same pool
  // clear every enemy bullet (+5 each), hammer everything on screen
  let cleared = 0;
  for (const b of ebullets) {
    if (!b.active) continue;
    b.active = false; cleared++;
    burst(b.x, b.y, "wht", 2, 120, 0.35, 9);
  }
  if (cleared) addScore(Math.min(1500, cleared * 5));
  const targets = enemies.slice();
  for (const e of targets) {
    if (enemies.indexOf(e) < 0) continue;
    // boss bomb damage capped at 30% of max HP: bombs help, but can't skip a boss fight
    // (minis are adds and still take the full hit)
    let bd = 80;
    if (e.type === "boss") bd = e.mini ? 150 : Math.min(150, Math.round(e.maxHp * 0.3));
    damageEnemy(e, bd, e.x, e.y);
    const idx = enemies.indexOf(e);
    if (idx >= 0 && e.hp <= 0 && !e.dying) { enemies[idx] = enemies[enemies.length - 1]; enemies.pop(); }
  }
  ring(player.x, player.y, Math.max(W, H), "#fde047", 6);
  ring(player.x, player.y, Math.max(W, H) * 0.6, "#ffffff", 4);
  S.redFlash = 0; shake(1);
  sfx.bomb(); buzz([80, 50, 80]);
}

// damage
function hurtPlayer(dmg, sx, sy) {
  // incoming damage grows with the wave too (capped at x2), so a
  // stock hull that shrugs off wave 3 cannot shrug off wave 15
  dmg = Math.round(dmg * Math.min(2, 1 + 0.03 * Math.max(0, S.wave - 1)));
  if (!S.running || S.paused) return;
  if (player.inv > 0) return;
  if (player.shield > 0) {
    burst(sx, sy, "cyan", 10, 220, 0.4, 10);
    sfx.hit();
    return;
  }
  S.hp -= dmg;
  player.inv = 1.2;
  S.redFlash = 0.55;
  shake(0.55);
  sfx.hurt(); buzz(35);
  burst(player.x, player.y, "red", 16, 260, 0.5, 11);
  // getting hit costs combo: drop one multiplier step
  if (S.mult > 1) {
    S.mult = Math.max(1, S.mult - 1);
    S.streak = (S.mult - 1) * 4;
    floater(player.x, player.y - 40, "COMBO LOST", "#f87171");
  }
  S.comboT = Math.min(S.comboT, 1.0);
  if (S.hp <= 0) loseLife();
}
function loseLife() {
  S.lives--;
  burst(player.x, player.y, "org", 40, 380, 0.9, 14);
  burst(player.x, player.y, "wht", 20, 260, 0.7, 12);
  ring(player.x, player.y, 130, "#22d3ee", 4);
  shake(1); sfx.boomB(); buzz([60, 40, 60]);
  S.streak = 0; S.mult = 1; S.comboT = 0;
  if (S.lives <= 0) { gameOver(); return; }
  S.hp = S.maxHp;
  player.weapon = Math.max(1, player.weapon - 1);
  player.drones = 0;
  player.x = W / 2; player.y = H - 110;
  player.inv = 2.2; player.shield = 0;
}

// kills
function damageEnemy(e, dmg, hx, hy) {
  if (e.hp <= 0) return;
  if (e.type === "boss" && e.enrageT > 0) return; // invulnerable during enrage transition
  if (e.type === "boss" && e.phase === 0) { // still descending: not engaged yet
    burst(hx, hy, "cyan", 3, 140, 0.25, 8);
    sfx.hit();
    return;
  }
  if (e.sh > 0) { // shielded enemy: charges absorb hits first
    e.sh--;
    e.flash = 0.09;
    burst(hx, hy, "cyan", 6, 180, 0.3, 9);
    ring(e.x, e.y, e.r + 16, "#22d3ee", 2);
    sfx.hit();
    return;
  }
  e.hp -= dmg;
  e.flash = 0.09;
  burst(hx, hy, "cyan", 4, 160, 0.3, 8);
  sfx.hit();
  if (e.hp > 0) return;
  // dead
  if (e.type === "boss" && !e.mini && !e.dying) {
    // capital bosses die in stages: chain explosions across the hull,
    // then the finale in the update loop (registerKill runs there)
    e.dying = 1.15; e.dieT = 0;
    shake(0.7); sfx.boomB();
    return;
  }
  const big = e.type === "tank" || e.type === "boss";
  registerKill(e);
  sfx.kill(S.streak);
  const cols = e.type === "boss" ? ["mag", "wht", "org"] : e.type === "tank" ? ["org", "yel", "red"] : ["mag", "blu", "wht"];
  for (const c of cols) burst(e.x, e.y, c, big ? 14 : 8, big ? 320 : 240, big ? 0.8 : 0.55, big ? 13 : 10);
  if (big) {
    const bcol = e.type === "boss" ? (e.def ? e.def.color : "#f0f") : "#fb923c";
    ring(e.x, e.y, e.mini ? 130 : 220, bcol, 4);
    shake(e.type === "boss" && !e.mini ? 1 : 0.6);
    if (!reduceMotion) S.hitStop = e.type === "boss" && !e.mini ? 0.22 : 0.09;
    sfx.boomB();
  } else { shake(0.18); sfx.boomS(); }
  if (e.type === "splitter") {
    // burst into two fasts
    for (const ox of [-22, 22]) {
      const f = spawnEnemy("fast", clamp(e.x + ox, 30, W - 30), e.y);
      f.vy = 200;
    }
    floater(e.x, e.y - 14, "SPLIT", "#fdba74");
  }
  if (e.type === "boss") {
    if (e.mini) maybeDrop(e.x, e.y, 0.5);
    else { maybeDrop(e.x - 50, e.y, 1); maybeDrop(e.x + 50, e.y, 0.6); }
  } else if (e.type !== "mine") maybeDrop(e.x, e.y, 0.08);
  if (e.type === "boss") bossDown(e);
}
function bossDown(e) {
  if (e.mini) { // companion / rogue mini-boss
    showBanner(e.def.name + " DOWN", "+800", "gold", 1.6);
    return;
  }
  S.boss = null;
  bossBar.classList.add("hidden");
  clearEbullets(); // the boss's leftover rounds die with it
  const bonus = Math.round(500 * S.wave * (1 + e.tier * 0.5));
  addScore(bonus);
  showBanner(e.def.name + " DOWN", "+" + bonus + " bonus", "gold", 2.2);
  sfx.waveClear();
  STATS.bosses++; saveStats(); // mission tracking
  if (S.mode === "bossrush") { // patch up between bosses: the rush is the run
    S.hp = Math.min(S.maxHp, S.hp + 25);
    floater(player.x, player.y - 44, "+25 HULL", "#7dff9a", false);
  }
  if (!minisAlive()) S.waveBreak = 2.6;
}

// powerups
const POWS = [
  ["health", 0.14], ["weapon", 0.26], ["shield", 0.20],
  ["rapid", 0.20], ["drone", 0.14], ["life", 0.06],
];
function maybeDrop(x, y, chance) {
  if (R() > chance) return;
  let r = R(), type = "health";
  for (const [t, w] of POWS) { r -= w; if (r <= 0) { type = t; break; } }
  if (powerups.length > 8) powerups.shift();
  powerups.push({ x: clamp(x, 30, W - 30), y, type, t: 0, life: 9 });
}
function applyPowerup(p) {
  const t = p.type;
  if (t === "health") { S.hp = Math.min(S.maxHp, S.hp + 25); floater(p.x, p.y, "+25 HP", "#a3e635"); sfx.power(); }
  else if (t === "weapon") {
    if (player.weapon < 3) { player.weapon++; floater(p.x, p.y, "WEAPON UP", "#fde047"); }
    else { player.overcharge = 10; floater(p.x, p.y, "OVERCHARGE", "#22d3ee", true); }
    sfx.power();
  }
  else if (t === "life") { S.lives++; floater(p.x, p.y, "+1 LIFE", "#f87171"); sfx.life(); }
  else if (t === "shield") { player.shield = 8; floater(p.x, p.y, "SHIELD", "#22d3ee"); sfx.power(); }
  else if (t === "rapid") { player.rapid = 10; floater(p.x, p.y, "RAPID FIRE", "#f0f"); sfx.power(); }
  else if (t === "drone") {
    if (player.drones < 2) { player.drones++; floater(p.x, p.y, "DRONE ONLINE", "#c084fc"); }
    else { addScore(500); floater(p.x, p.y, "+500", "#c084fc"); }
    sfx.power();
  }
  burst(p.x, p.y, "wht", 12, 200, 0.45, 10);
}

// update
function update(dt) {
  S.time += dt;
  if (S.mode === "sprint" && S.sprintT > 0) { // 3-minute score attack clock
    const stPrev = S.sprintT;
    S.sprintT -= dt;
    if (stPrev > 60 && S.sprintT <= 60) floater(W / 2, H * 0.3, "60 SECONDS LEFT", "#ffd34d", true);
    if (stPrev > 10 && S.sprintT <= 10) floater(W / 2, H * 0.3, "10 SECONDS", "#ff5a4d", true);
    if (S.sprintT <= 0) { S.sprintT = 0; S.timeUp = true; gameOver(); return; }
  }

  /* player movement: keyboard, mouse-follow, or touch drag */
  let mx = 0, my = 0;
  if (keys.ArrowLeft || keys.KeyA) mx -= 1;
  if (keys.ArrowRight || keys.KeyD) mx += 1;
  if (keys.ArrowUp || keys.KeyW) my -= 1;
  if (keys.ArrowDown || keys.KeyS) my += 1;
  /* gamepad: stick / d-pad steer, A or RT fire, B bomb (Start pauses,
     polled in frame() so it also works while paused) */
  let padFire = false;
  try {
    const gp = navigator.getGamepads ? (navigator.getGamepads()[0] || navigator.getGamepads()[1]) : null;
    if (gp) {
      const ax = gp.axes[0] || 0, ay = gp.axes[1] || 0;
      if (Math.abs(ax) > 0.18) mx += ax;
      if (Math.abs(ay) > 0.18) my += ay;
      if (gp.buttons[14] && gp.buttons[14].pressed) mx -= 1;
      if (gp.buttons[15] && gp.buttons[15].pressed) mx += 1;
      if (gp.buttons[12] && gp.buttons[12].pressed) my -= 1;
      if (gp.buttons[13] && gp.buttons[13].pressed) my += 1;
      padFire = !!((gp.buttons[0] && gp.buttons[0].pressed) || (gp.buttons[7] && gp.buttons[7].pressed));
      const bBtn = !!(gp.buttons[1] && gp.buttons[1].pressed);
      if (bBtn && !padPrev.b) fireBomb();
      padPrev.b = bBtn;
    }
  } catch (e) {}
  const focus = !!(keys.ShiftLeft || keys.ShiftRight); // focus: slow + precise
  const spd = player.speed * speedMult() * (focus ? 0.45 : 1);
  const px0 = player.x, py0 = player.y;
  if (mx || my) {
    const d = Math.hypot(mx, my);
    player.x = clamp(player.x + mx / d * spd * dt, 24, W - 24);
    player.y = clamp(player.y + my / d * spd * dt, H * 0.22, H - 56);
  } else if (touchMode === "follow" && followId !== null) {
    // follow mode (mobile): ease toward the fingertip, mouse-style
    const k = Math.min(1, 10 * dt * speedMult());
    player.x = clamp(lerp(player.x, followT.x, k), 24, W - 24);
    player.y = clamp(lerp(player.y, followT.y, k), H * 0.22, H - 56);
  } else if (lastInput === "mouse" && performance.now() - mouse.t < 2500 && mouse.x > 0) {
    // mouse-follow: only when the mouse really was the last input -
    // a click to fire must not hijack a keyboard player's ship;
    // Shift (focus) slows the glide for precision, same as keys
    const k = Math.min(1, 10 * dt * speedMult() * (focus ? 0.45 : 1));
    player.x = clamp(lerp(player.x, mouse.x, k), 24, W - 24);
    player.y = clamp(lerp(player.y, mouse.y, k), H * 0.22, H - 56);
  }
  // banking + engine trail
  const pvx = dt > 0 ? (player.x - px0) / dt : 0;
  const pvy = dt > 0 ? (player.y - py0) / dt : 0;
  player.vx = pvx; player.vy = pvy; // homing missiles lead the player with this
  player.bank = lerp(player.bank || 0, clamp(pvx * 0.0011, -0.36, 0.36), Math.min(1, 12 * dt));
  player.trailAcc = (player.trailAcc || 0) + dt * (26 + Math.min(46, Math.hypot(pvx, pvy) * 0.10));
  while (player.trailAcc >= 1) {
    player.trailAcc -= 1;
    trailP(player.x + mrand(-3, 3), player.y + 24, -pvx * 0.14 + mrand(-12, 12), mrand(120, 190),
      skinDef().trail || (Math.random() < 0.4 ? "blu" : "cyan"), mrand(0.28, 0.45), mrand(5, 8));
  }
  if (player.inv > 0) player.inv -= dt;
  if (player.shield > 0) player.shield -= dt;
  if (player.rapid > 0) player.rapid -= dt;
  if (player.overcharge > 0) player.overcharge -= dt;

  /* drones orbit + fire */
  if (player.drones > 0) {
    player.droneA += 2.6 * dt;
    player.droneT -= dt;
    if (player.droneT <= 0) { player.droneT = 0.5; droneFire(); }
  }

  /* firing */
  player.fireT -= dt;
  const firing = keys.Space || mouse.down || S.autoFire || padFire; // mobile: always auto-shooting
  if (firing && player.fireT <= 0) { player.fireT = fireInterval(); playerFire(); }


  /* singularity gravity: the black hole pulls the ship (and bends
     enemy fire, in the bullet loop below) toward the planet body */
  if (sectorHazard() === "gravity" && planetVisible()) {
    const gdx = planet.x - player.x, gdy = planet.y - player.y;
    const gd = Math.hypot(gdx, gdy) || 1;
    const pull = 150 * clamp(1 - gd / 580, 0, 1);
    if (pull > 0) {
      player.x = clamp(player.x + gdx / gd * pull * dt, 24, W - 24);
      player.y = clamp(player.y + gdy / gd * pull * dt, H * 0.22, H - 56);
    }
  }

  /* combo decay */
  if (S.comboT > 0) {
    S.comboT -= dt;
    if (S.comboT <= 0) { S.streak = 0; S.mult = 1; }
  }
  /* graze budget refills (anti-farm cap) */
  S.grazeAcc = Math.max(0, S.grazeAcc - 320 * dt);

  /* player bullets: straight flight, pierce, ricochet */
  for (const b of pbullets) {
    if (!b.active) continue;
    if (b.hitCd > 0) b.hitCd -= dt;
    if (b.life > 0) { // pellets burn out, missiles expire
      b.life -= dt;
      if (b.life <= 0) { b.active = false; continue; }
    }
    if (b.hom !== null && b.hom !== undefined) { // player missile pursuit:
      // locked target, capped turn, thrust up to top speed (the fixed
      // steering model - it can never stall or wander)
      let t = b.hom;
      if (!t || t.hp <= 0 || !enemies.includes(t)) { t = nearestEnemy(b.x, b.y, 9999, null); b.hom = t; }
      if (t) {
        const desired = Math.atan2(t.y - b.y, t.x - b.x);
        const cur = Math.atan2(b.vy, b.vx);
        let diff = desired - cur;
        while (diff > Math.PI) diff -= TAU;
        while (diff < -Math.PI) diff += TAU;
        const na = cur + clamp(diff, -b.turn * dt, b.turn * dt);
        b.spd = Math.min(b.top || 480, (b.spd || 260) + 340 * dt);
        b.vx = Math.cos(na) * b.spd; b.vy = Math.sin(na) * b.spd;
      }
      b.trailT -= dt;
      if (b.trailT <= 0) { b.trailT = 0.03; trailP(b.x, b.y, -b.vx * 0.06 + mrand(-8, 8), -b.vy * 0.06 + mrand(-8, 8), "blu", 0.26, 3); }
    }
    b.x += b.vx * dt; b.y += b.vy * dt;
    if (b.y < -40 || b.x < -20 || b.x > W + 20 || b.y > H + 40) b.active = false;
  }

  /* enemy bullets + graze */
  const pr2 = (player.hitR + 4) * (player.hitR + 4); // tiny hitbox: skill over luck
  const gr2 = 34 * 34;
  for (const b of ebullets) {
    if (!b.active) continue;
    if (b.homing) { // lead pursuit at a capped turn rate, with thrust:
      // aim at where the player is heading (slightly under-led so a
      // sharp dodge still breaks the lock), rotate the velocity vector
      // toward that heading by at most the turn cap - which sharpens
      // as the missile ages - and accelerate up to its top speed
      const tof = Math.hypot(player.x - b.x, player.y - b.y) / Math.max(120, b.spd || 305);
      const axp = player.x + (player.vx || 0) * tof * 0.85, ayp = player.y + (player.vy || 0) * tof * 0.85;
      const desired = Math.atan2(ayp - b.y, axp - b.x);
      const cur = Math.atan2(b.vy, b.vx);
      let diff = desired - cur;
      while (diff > Math.PI) diff -= TAU;
      while (diff < -Math.PI) diff += TAU;
      const age = 1 - Math.max(0, b.life) / 4; // 0 fresh → 1 expiring
      const maxTurn = (3.4 + age * 2.4) * dt;
      const na = cur + clamp(diff, -maxTurn, maxTurn);
      b.spd = Math.min(b.top || 430, (b.spd || 305) + 300 * dt);
      b.vx = Math.cos(na) * b.spd; b.vy = Math.sin(na) * b.spd;
      b.trailT -= dt;
      if (b.trailT <= 0) { b.trailT = 0.035; trailP(b.x, b.y, -b.vx * 0.08 + mrand(-8, 8), -b.vy * 0.08 + mrand(-8, 8), "org", 0.28, 3); }
      b.life -= dt;
      if (b.life <= 0) { b.active = false; continue; }
    }
    if (sectorHazard() === "gravity" && planetVisible()) { // black hole bends enemy fire
      const bdx = planet.x - b.x, bdy = planet.y - b.y;
      const bd = Math.hypot(bdx, bdy) || 1;
      if (bd < 430) { const bg2 = 120 * (1 - bd / 430); b.vx += bdx / bd * bg2 * dt; b.vy += bdy / bd * bg2 * dt; }
    }
    const flareK = S.flareT > 0 ? 1.3 : 1; // solar flare: faster enemy fire
    b.x += b.vx * dt * flareK; b.y += b.vy * dt * flareK;
    if (b.y > H + 20 || b.y < -30 || b.x < -20 || b.x > W + 20) { b.active = false; continue; }
    const d2 = (b.x - player.x) * (b.x - player.x) + (b.y - player.y) * (b.y - player.y);
    const hitR2 = b.big ? (player.hitR + 11) * (player.hitR + 11) : pr2;
    if (!b.grazed && d2 < gr2 && d2 > hitR2) {
      b.grazed = true;
      S.grazes++;
      const g = 25 * S.mult;
      let pay = 0;
      if (S.grazeAcc < 320) { // capped: no farming boss spirals forever
        pay = Math.round(Math.min(g, 320 - S.grazeAcc));
        S.grazeAcc += pay;
        addScore(pay);
      }
      chargeBomb(4);
      // aggregate into one floater instead of spamming - and count
      // only the points actually paid (the cap may pay less than g)
      grazeAgg.n++; grazeAgg.pts += pay;
      if (!grazeAgg.f || grazeAgg.f.life <= 0 || floaters.indexOf(grazeAgg.f) < 0) {
        grazeAgg.f = floater(player.x + 20, player.y - 22, "", "#7dd3fc");
      }
      grazeAgg.f.txt = "GRAZE ×" + grazeAgg.n + " +" + grazeAgg.pts;
      grazeAgg.f.life = 1;
      grazeAgg.f.x = clamp(player.x + 20, 60, W - 60);
      grazeAgg.f.y = player.y - 22;
      sfx.graze();
    }
    if (d2 < hitR2) { b.active = false; hurtPlayer(b.dmg || 12, b.x, b.y); }
  }

  /* enemies */
  // asteroids: spawn, drift, collisions
  if (S.wave >= 2 && !S.bossWave && !S.boss && S.bossWarn <= 0 && roids.length < 4) {
    roidT -= dt;
    if (roidT <= 0) {
      roidT = rand(2.4, 4.6);
      const roll = R();
      spawnRoid(roll < 0.3 ? "big" : roll < 0.7 ? "mid" : "small");
    }
  }
  for (let i = roids.length - 1; i >= 0; i--) {
    const o = roids[i];
    o.x += o.vx * dt; o.y += o.vy * dt; o.rot += o.vr * dt;
    if (o.flash > 0) o.flash -= dt;
    if (o.dead || o.y > H + 90 || o.x < -90 || o.x > W + 90) { roids[i] = roids[roids.length - 1]; roids.pop(); }
  }
  for (const b of pbullets) {
    if (!b.active) continue;
    for (const o of roids) {
      if (o.dead || b.lastRoid === o) continue;
      const dx = b.x - o.x, dy = b.y - o.y, rr = o.r + (b.r || 4);
      if (dx * dx + dy * dy < rr * rr) {
        damageRoid(o, b.dmg, b.x, b.y);
        b.lastRoid = o;
        if (!b.pierce) { b.active = false; }
        break;
      }
    }
  }
  if (S.hp > 0) {
    for (const o of roids) {
      if (o.dead) continue;
      const dx = player.x - o.x, dy = player.y - o.y, rr = o.r * 0.85 + 12;
      if (dx * dx + dy * dy < rr * rr) {
        hurtPlayer(15, o.x, o.y); // no-ops while shielded/invulnerable
        destroyRoid(o, false);
      }
    }
  }

  for (let i = enemies.length - 1; i >= 0; i--) {
    const e = enemies[i];
    e.t += dt;
    if (e.flash > 0) e.flash -= dt;
    // boss death sequence: explosions, then it is removed
    if (e.dying) {
      e.dying -= dt; e.dieT -= dt;
      e.y += 14 * dt;
      if (e.dieT <= 0 && e.dying > 0) {
        e.dieT = 0.12;
        burst(e.x + mrand(-e.r, e.r) * 0.8, e.y + mrand(-e.r, e.r) * 0.6,
          ["org", "yel", "wht"][(Math.random() * 3) | 0], 7, 220, 0.5, 10);
        shake(0.25); sfx.boomS();
      }
      if (e.dying <= 0) {
        registerKill(e); // kill score + combo
        maybeDrop(e.x - 50, e.y, 1); maybeDrop(e.x + 50, e.y, 0.6); // boss drops
        bossDown(e); // bonus, banner, clears S.boss + hides the bar
        for (const c of ["mag", "wht", "org"]) burst(e.x, e.y, c, 18, 340, 0.9, 13);
        ring(e.x, e.y, 260, "#ffffff", 5);
        S.whiteFlash = 0.55; S.slowmo = 0.85;
        shake(1); sfx.boomB();
        enemies[i] = enemies[enemies.length - 1]; enemies.pop();
      }
      continue;
    }
    // warp-in ring when a ship appears
    if (!e.warped && e.y > 4 && e.y < H * 0.6 && e.x > 4 && e.x < W - 4) {
      e.warped = true; e.warpT = 0.3;
      ring(e.x, e.y, e.r + 30, "#a5f3fc", 2);
    }
    if (e.warpT > 0) e.warpT -= dt;
    /* enemy thruster trails (divers streak bright while diving) */
    e.trailT -= dt;
    if (e.trailT <= 0 && e.y > 0 && e.type !== "mine" && e.type !== "boss") {
      const diving = e.type === "diver" && e.phase === 2;
      e.trailT = diving ? 0.03 : 0.09;
      trailP(e.x + mrand(-2, 2), e.y - e.r * 0.8, mrand(-8, 8), diving ? -190 : -80,
        diving ? "yel" : "org", diving ? 0.3 : 0.22, diving ? 6 : 4);
    }
    let dead = false;

    // side-entry drift (ambush waves): slide in, then settle - the
    // hover anchor (sx) travels with the slide, or the sine patterns
    // below would snap the ship back to its off-screen spawn point
    if (e.vx && e.type !== "boss" && !(e.type === "diver" && e.phase === 2)) {
      e.x += e.vx * dt;
      if (e.sx !== undefined) e.sx += e.vx * dt;
      e.vx *= Math.max(0, 1 - 1.8 * dt);
    }

    // hoverers (sniper / mine-layer) retreat after ~20s so a wave can always end on its own
    if ((e.type === "sniper" || e.type === "minelayer") && !e.retreat && e.t > 20) e.retreat = true;

    if (e.type === "basic" || e.type === "splitter") {
      e.y += e.vy * dt;
      e.x += Math.sin(e.t * 2.2) * 24 * dt;
      if (S.wave >= 4) { // veterans open fire
        e.fireT -= dt;
        if (e.fireT <= 0 && e.y > 10 && e.y < H * 0.7) {
          e.fireT = rand(2.2, 3.4) * Math.pow(0.96, S.wave);
          enemyShoot(e.x, e.y + 14, ECFG[e.type].shotSpd, true, false, ECFG[e.type].shotDmg);
        }
      }
    } else if (e.type === "fast") {
      if (e.follow && enemies.indexOf(e.follow) === -1) {
        // leader died: break off and fly like a normal fast
        e.follow = null; e.sx = e.x; e.vy = 180 + S.wave * 14;
      }
      if (e.follow) {
        // snake formation: trail the ship ahead (history points are
        // recycled, not allocated per frame)
        const h = e.hist.length >= 60 ? e.hist.pop() : { x: 0, y: 0 };
        h.x = e.follow.x; h.y = e.follow.y;
        e.hist.unshift(h);
        const tp = e.hist[14] || e.follow;
        const dx = tp.x - e.x, dy = tp.y - e.y, d = Math.hypot(dx, dy);
        if (d > 4) { const sp = 260; e.x += dx / d * sp * dt; e.y += dy / d * sp * dt; }
      } else {
        e.y += e.vy * dt;
        e.x = clamp(e.sx + Math.sin(e.t * 3.4) * 90, 26, W - 26); // patrol stays on-screen
      }
    } else if (e.type === "tank") {
      e.y += e.vy * dt;
      e.fireT -= dt;
      if (e.fireT <= 0 && e.y > 10 && e.y < H * 0.7) {
        e.fireT = rand(1.1, 1.7) * Math.pow(0.96, S.wave);
        spreadShot(e.x, e.y + 18, 3, 0.24, ECFG.tank.shotSpd, ECFG.tank.shotDmg, false);
      }
    } else if (e.type === "diver") {
      if (e.phase === 0) {           // enter
        e.y += e.vy * dt;
        if (e.y > 130) { e.phase = 1; e.phaseT = 0.7; }
      } else if (e.phase === 1) {    // telegraph: track player
        e.phaseT -= dt;
        e.tx = player.x; e.ty = player.y;
        e.x += Math.sin(e.t * 30) * 30 * dt;
        if (e.phaseT <= 0) {
          e.phase = 2;
          const dx = e.tx - e.x, dy = e.ty - e.y;
          const d = Math.hypot(dx, dy) || 1;
          e.vx = dx / d * 430; e.vy = dy / d * 430;
          // a dive always carries downward: on short screens the player
          // can sit above the diver, and a pure aim-at-player dive would
          // fly up forever and soft-lock the wave
          if (e.vy < 140) e.vy = 140;
          sfx.eshoot();
        }
      } else {                       // dive!
        e.x += e.vx * dt; e.y += e.vy * dt;
      }
    } else if (e.type === "sniper") {
      if (e.retreat) e.y -= 380 * dt;
      else if (e.y < 120) e.y += e.vy * dt;
      else {
        e.x = clamp(e.sx + Math.sin(e.t * 1.1) * Math.min(140, W * 0.3), 30, W - 30);
        e.fireT -= dt;
        if (e.fireT <= 0 && e.burst <= 0) { // burst, then a real cooldown
          e.burst = 3; e.burstT = 0; e.fireT = rand(1.6, 2.6);
        }
      }
      if (!e.retreat && e.burst > 0) {
        e.burstT -= dt;
        if (e.burstT <= 0) { e.burst--; e.burstT = 0.14; enemyShoot(e.x, e.y + 14, ECFG.sniper.shotSpd, true, false, ECFG.sniper.shotDmg); }
      }
    } else if (e.type === "minelayer") {
      if (e.retreat) e.y -= 380 * dt;
      else if (e.y < 110) e.y += e.vy * dt;
      else {
        e.x += Math.sin(e.t * 0.9) * 60 * dt;
        e.mineT -= dt;
        if (e.mineT <= 0 && mineCount() < 4 && e.y < H * 0.5) {
          e.mineT = 2.4;
          spawnEnemy("mine", e.x, e.y + 18);
          sfx.eshoot();
        }
      }
    } else if (e.type === "carrier") {
      // descends to a hover point, drifts, launches drone pairs and
      // lobs heavy fireballs; retreats after ~40s so a wave can end
      if (e.retreat) e.y -= 200 * dt;
      else {
        if (e.y < 118) e.y += e.vy * dt;
        else {
          if (e.t > 40) e.retreat = true;
          e.x += Math.sin(e.t * 0.5) * 26 * dt;
          e.fireT -= dt;
          if (e.fireT <= 0 && e.y > 10) {
            e.fireT = rand(2.4, 3.4) * Math.pow(0.96, S.wave);
            enemyShoot(e.x, e.y + 48, ECFG.carrier.shotSpd, true, false, ECFG.carrier.shotDmg, 0, true);
          }
        }
        // drones launch during the descent too, once it's on screen -
        // a carrier focused down early still gets some of its wing out
        if (e.y > -20) {
          e.droneT -= dt;
          if (e.droneT <= 0 && droneCount() < 5) {
            e.droneT = 2.8;
            spawnEnemy("cdrone", e.x - 34, e.y + 44);
            spawnEnemy("cdrone", e.x + 34, e.y + 44);
            sfx.eshoot();
          }
        }
      }
    } else if (e.type === "cdrone") {
      e.y += e.vy * dt;
      e.x += clamp(player.x - e.x, -85, 85) * dt; // drift toward the player's column
    } else if (e.type === "mine") {
      e.y += e.vy * dt;
      e.fuse -= dt;
      if (e.fuse < 2) e.flash = 0.06; // blink warning before fizzling out
      if (e.fuse <= 0) { // mines fizzle on their own so they can't stall a wave
        burst(e.x, e.y, "mag", 6, 130, 0.35, 8);
        enemies[i] = enemies[enemies.length - 1]; enemies.pop(); continue;
      }
      // proximity fuse handled by ram check below
    } else if (e.type === "boss") {
      updateBoss(e, dt);
    }

    if (!dead && (e.y > H + 60 || (e.retreat && e.y < -70) ||
        (e.type === "diver" && e.phase === 2 && (e.y < -70 || e.x < -70 || e.x > W + 70)))) { enemies[i] = enemies[enemies.length - 1]; enemies.pop(); continue; }

    /* player bullets vs enemy */
    if (!dead) {
      const er = e.r;
      for (const b of pbullets) {
        if (!b.active) continue;
        if (b.hitCd > 0 && b.lastE === e) continue;
        const dx = b.x - e.x, dy = b.y - e.y;
        if (dx * dx + dy * dy < (er + 5) * (er + 5)) {
          // accuracy: each projectile scores ONE hit, however many
          // enemies it pierces - and shield hits count as hits
          if (!b.counted) { b.counted = true; S.hits++; }
          const wasPierce = b.pierce > 0;
          if (wasPierce) { b.pierce--; b.lastE = e; b.hitCd = 0.15; }
          else b.active = false;
          // ricochet: drone shots bounce to one more target
          if (b.rico) {
            b.rico = false;
            const nxt = nearestEnemy(b.x, b.y, 190, e);
            if (nxt) {
              const a = Math.atan2(nxt.y - b.y, nxt.x - b.x);
              const sp = Math.hypot(b.vx, b.vy) || 660;
              b.vx = Math.cos(a) * sp; b.vy = Math.sin(a) * sp;
              b.lastE = e; b.hitCd = 0.05;
              b.active = true;
            }
          }
          // RICOCHET pick: any shot can bounce on to another target
          if (!b.active && !wasPierce && b.bounces > 0) {
            const nxt = nearestEnemy(b.x, b.y, 260, e);
            if (nxt) {
              b.bounces--;
              const a = Math.atan2(nxt.y - b.y, nxt.x - b.x);
              const sp = Math.hypot(b.vx, b.vy) || 660;
              b.vx = Math.cos(a) * sp; b.vy = Math.sin(a) * sp;
              b.lastE = e; b.hitCd = 0.05;
              b.active = true;
              if (b.turn) b.hom = nxt; // missiles re-lock on the bounce target
            }
          }
          damageEnemy(e, b.dmg, b.x, b.y);
          if (e.hp <= 0 && !e.dying) { enemies[i] = enemies[enemies.length - 1]; enemies.pop(); dead = true; }
          if (dead || !wasPierce) break;
        }
      }
    }

    /* enemy vs player (ram) */
    if (!dead && player.inv <= 0) {
      const rr = e.r + player.hitR - 4;
      const dx = e.x - player.x, dy = e.y - player.y;
      if (dx * dx + dy * dy < rr * rr) {
        hurtPlayer(e.type === "mine" ? 15 : 25, e.x, e.y);
        burst(e.x, e.y, "org", 12, 240, 0.5, 10);
        if (e.type === "boss" || e.type === "carrier") {
          // never remove the boss (or the carrier) on ram - knock it back instead (no softlock)
          e.y = Math.max(70, e.y - 70);
          if (e.dash === 2) { e.dash = 3; e.dashT = 0.5; e.vx = 0; e.vy = 0; }
        } else if (player.shield > 0 && e.type !== "mine") {
          // shielded ram: the shield absorbs it and knocks the enemy
          // back - the enemy is NOT destroyed for free
          const d = Math.hypot(dx, dy) || 1;
          e.x += dx / d * 30; e.y += dy / d * 30;
          player.inv = Math.max(player.inv, 0.4);
        } else {
          enemies[i] = enemies[enemies.length - 1]; enemies.pop();
        }
        continue;
      }
    }
  }

  /* powerups: drift, magnet, pickup, expire */
  for (let i = powerups.length - 1; i >= 0; i--) {
    const p = powerups[i];
    p.t += dt; p.life -= dt;
    p.y += 70 * dt;
    const dx = player.x - p.x, dy = player.y - p.y;
    const d = Math.hypot(dx, dy);
    if (d < 110 && d > 1) { p.x += dx / d * 260 * dt; p.y += dy / d * 260 * dt; }
    if (p.y > H + 30 || p.life <= 0) { powerups.splice(i, 1); continue; }
    if (d < 30) { applyPowerup(p); powerups.splice(i, 1); }
  }

  /* particles / floaters / rings */
  for (const p of parts) {
    if (!p.active) continue;
    p.life -= dt;
    if (p.life <= 0) { p.active = false; continue; }
    p.x += p.vx * dt; p.y += p.vy * dt;
    p.vx *= p.drag; p.vy *= p.drag;
  }
  for (let i = floaters.length - 1; i >= 0; i--) {
    const f = floaters[i];
    f.life -= dt * 0.9; f.y -= 46 * dt;
    if (f.life <= 0) floaters.splice(i, 1);
  }
  for (let i = rings.length - 1; i >= 0; i--) {
    const r = rings[i];
    r.life -= dt * 1.6;
    r.r = lerp(r.maxR, 6, Math.max(0, r.life));
    if (r.life <= 0) rings.splice(i, 1);
  }

  // stars, stretched briefly at the start of a sector jump (warp effect)
  warpF = S.sectorFade < 0.5 ? Math.pow(1 - S.sectorFade * 2, 2) : 0;
  for (const s of stars) {
    s.y += s.sp * dt * (1 + S.wave * 0.04) * (1 + warpF * 5);
    if (s.y > H + 4) { s.y = -4; s.x = mrand(0, W); }
  }
  warT -= dt;
  if (warT <= 0) {
    warT = mrand(7, 12); // rarer than before: ambience, not a show
    const dir = Math.random() < 0.5 ? -1 : 1;
    warEvents.push({ x: mrand(W * 0.25, W * 0.75), y: mrand(H * 0.07, H * 0.32), t: 0, dur: mrand(5, 7), seed: mrand(0, 100), dir, vx: dir * mrand(9, 16) });
  }
  for (let i = warEvents.length - 1; i >= 0; i--) {
    warEvents[i].t += dt;
    warEvents[i].x += warEvents[i].vx * dt; // the whole skirmish drifts
    if (warEvents[i].t >= warEvents[i].dur) warEvents.splice(i, 1);
  }

  /* boss letterbox amount + white flash decay */
  const letterTgt = (S.bossWarn > 0 || (S.boss && S.boss.phase === 0)) ? 1 : 0;
  S.letter = clamp(S.letter + (letterTgt ? dt * 3.2 : -dt * 2.6), 0, 1);
  if (S.whiteFlash > 0) S.whiteFlash = Math.max(0, S.whiteFlash - dt * 1.3);

  /* sector crossfade, planet drift, foreground dust */
  if (S.sectorFade < 1) S.sectorFade = Math.min(1, S.sectorFade + dt / 1.4);
  planet.y += 6 * dt; planet.sway += dt * 0.11;
  if (planet.y - planet.size > H) resetPlanet();
  for (const d of dust) {
    d.y += d.sp * dt;
    if (d.y > H + 3) { d.y = -3; d.x = mrand(0, W); }
  }
  /* the distant moon-planet drifts down the sky and wraps */
  moonBody.y += moonBody.sp * dt;
  if (moonBody.y - moonBody.size > H) resetMoonBody(true);
  /* the galaxy drifts too, far slower - deep-background parallax */
  for (const gx of galaxies) {
    gx.y += 2.0 * dt;
    if (gx.y - gx.size > H) {
      gx.y = -gx.size * 0.5;
      const hw = gx.size * (GALAXY_ASPECT[gx.type] || 1) / 2;
      gx.x = mrand(Math.min(hw * 0.8, W / 2), Math.max(W - hw * 0.8, W / 2));
    }
  }
  updateBgProps(dt);

  director(dt);
  updateHazards(dt);

  /* decay juice */
  S.trauma = Math.max(0, S.trauma - dt * 1.6);
  S.redFlash = Math.max(0, S.redFlash - dt * 1.8);
  if (S.bannerT > 0) {
    S.bannerT -= dt;
    if (S.bannerT <= 0) banner.classList.add("hidden");
  }

  syncHud();
}

// hud sync (only touches DOM on change)
let lastHud = { hp: -1, lives: -1, waveF: -1, chips: "", pips: "", bossHp: -1, bomb: -1, bpVal: -1 };
const CHIP_DEF = [
  ["rapid", "RAPID", "#f0f"],
  ["shield", "SHIELD", "#22d3ee"],
  ["overcharge", "OVERCHARGE", "#7dd3fc"],
];
function syncHud() {
  if (sprintChipEl) { // sprint mode clock
    const showSprint = S.running && S.mode === "sprint";
    sprintChipEl.classList.toggle("hidden", !showSprint);
    if (showSprint) {
      const t = Math.max(0, Math.ceil(S.sprintT));
      sprintChipEl.textContent = Math.floor(t / 60) + ":" + String(t % 60).padStart(2, "0");
    }
  }
  // score counts up smoothly toward the real total
  if (S.shownScore !== S.score) {
    if (S.shownScore > S.score) S.shownScore = S.score; // new run: snap
    else S.shownScore = Math.min(S.score, S.shownScore + Math.max(1, Math.ceil((S.score - S.shownScore) * 0.18)));
    scoreEl.textContent = S.shownScore;
  }
  const hpP = Math.round(S.hp / S.maxHp * 100);
  if (hpP !== lastHud.hp) {
    lastHud.hp = hpP;
    healthFill.style.width = hpP + "%";
    healthWrap.classList.toggle("low", hpP <= 30);
  }
  if (S.lives !== lastHud.lives) { lastHud.lives = S.lives; livesEl.textContent = S.lives; }
  const wf = waveProgress();
  if (Math.abs(wf - lastHud.waveF) > 0.005) { lastHud.waveF = wf; waveFill.style.width = (wf * 100).toFixed(1) + "%"; }
  // active power-up chips with timer bars
  let ck = "";
  for (const [k] of CHIP_DEF) if (player[k] > 0) ck += k + Math.ceil(player[k]);
  if (ck !== lastHud.chips) {
    lastHud.chips = ck;
    let html = "";
    for (const [k, label, col] of CHIP_DEF) {
      if (player[k] <= 0) continue;
      const max = k === "rapid" ? 10 : k === "shield" ? 8 : 10;
      const pct = clamp(player[k] / max * 100, 0, 100).toFixed(0);
      html += '<div class="chip" style="--cc:' + col + '"><span>' + label + '</span>' +
              '<div class="chip-track"><div class="chip-fill" style="width:' + pct + '%"></div></div></div>';
    }
    chipsEl.innerHTML = html;
  }
  // weapon-level pips + drone pips
  const pk = "w" + player.weapon + "d" + player.drones + (player.overcharge > 0 ? "o" : "");
  if (pk !== lastHud.pips) {
    lastHud.pips = pk;
    let html = '<span class="pips-label">GUN</span>';
    for (let k = 1; k <= 3; k++) html += '<i class="pip' + (k <= player.weapon ? " on" : "") + (player.overcharge > 0 ? " oc" : "") + '"></i>';
    if (player.drones > 0) {
      html += '<span class="pips-label">DRN</span>';
      for (let k = 1; k <= 2; k++) html += '<i class="pip drone' + (k <= player.drones ? " on" : "") + '"></i>';
    }
    wpipsEl.innerHTML = html;
  }
  // bomb button charge state: the ring tracks charge, but the CSS
  // var is only rewritten when the rounded value actually changes
  const bpv = Math.round(S.bomb);
  if (bpv !== lastHud.bpVal) {
    lastHud.bpVal = bpv;
    if (bombBtn.style.setProperty) bombBtn.style.setProperty("--bp", bpv + "%");
  }
  const br = S.bomb >= 100 ? 2 : S.bomb >= 50 ? 1 : 0;
  if (br !== lastHud.bomb) {
    lastHud.bomb = br;
    bombBtn.classList.toggle("ready", S.bomb >= 100);
  }
  if (S.boss) {
    const bp = Math.max(0, S.boss.hp / S.boss.maxHp); // clamp: a negative width is invalid CSS and the bar would freeze
    if (Math.abs(bp - lastHud.bossHp) > 0.004) { lastHud.bossHp = bp; bossFill.style.width = (bp * 100).toFixed(1) + "%"; }
  }
}

// render
function ebSprite(b) {
  if (b.homing) return SPR.ebT;                       // homing: rocket
  if (b.big) return SPR.ebC;                          // carrier fireball
  if (b.boss || b.dmg >= 16) return (b.dmg >= 16 && !b.boss) ? SPR.ebD : SPR.ebM; // heavy: diamond / boss: magenta
  return SPR.ebR;                                      // normal: red orb
}
// engine flame, drawn once and reused (was a gradient every frame)
let _flameCv = null;
function flameCv() {
  if (_flameCv) return _flameCv;
  const cv = document.createElement("canvas"); cv.width = cv.height = 64;
  const g = cv.getContext("2d");
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, "rgba(180,240,255,0.9)"); gr.addColorStop(1, "rgba(34,211,238,0)");
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  return (_flameCv = cv);
}
function render() {
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = "#04060d";
  ctx.fillRect(0, 0, W, H);

  ctx.save();
  if (S.trauma > 0) {
    const s = S.trauma * S.trauma * 22;
    ctx.translate(mrand(-s, s), mrand(-s, s));
  }

  // the whole sky is one baked canvas (far + near nebula merged);
  // it scrolls slowly and wraps. Mirrored tiling: alternate tiles are
  // flipped vertically, so two tiles always meet on the SAME edge of
  // the image - the wrap has no seam line, and the scroll never pops
  const skyRaw = S.time * 6;
  const skyTile = H > 0 ? Math.floor(skyRaw / H) : 0;
  const skyOff = H > 0 ? skyRaw - skyTile * H : 0;
  const drawSkyTile = (cv, n, top) => {
    if (((n % 2) + 2) % 2 === 0) { ctx.drawImage(cv, 0, top, W, H); return; }
    ctx.save();
    ctx.translate(0, top + H); ctx.scale(1, -1);
    ctx.drawImage(cv, 0, 0, W, H);
    ctx.restore();
  };
  const drawSky = (cv, alpha) => {
    if (!cv) return;
    ctx.globalAlpha = alpha;
    drawSkyTile(cv, skyTile, -skyOff);
    drawSkyTile(cv, skyTile + 1, H - skyOff);
    ctx.globalAlpha = 1;
  };
  if (skyPrevCv && S.sectorFade < 1) {
    drawSky(skyPrevCv, 1);
    drawSky(skyCv, S.sectorFade);
  } else drawSky(skyCv, 1);
  drawGalaxies();
  drawMoonBody(); // the moon, drifting as a distant planet
  drawBgProps(); // capital ship + station, when their art exists
  drawPlanet();
  for (const st of stars) {
    ctx.globalAlpha = st.twinkle ? st.a * (0.72 + 0.28 * Math.sin(S.time * st.tws + st.tw)) : st.a; // twinkle
    ctx.fillStyle = st.col;
    const len = st.sz * 2.2 + warpF * (18 + st.sp * 0.3); // warp stretch on sector jump
    ctx.fillRect(st.x, st.y, st.sz, len);
    if (st.glint) { // sparkle cross on the brightest stars
      const g = st.sz * 3.2 * (0.8 + 0.2 * Math.sin(S.time * st.tws + st.tw));
      ctx.fillRect(st.x + st.sz / 2 - 0.5, st.y - g / 2, 1, g);
      ctx.fillRect(st.x + st.sz / 2 - g / 2, st.y + st.sz / 2 - 0.5, g, 1);
    }
  }
  ctx.globalAlpha = 1;
  drawWar();
  if (S.running || S.paused) {
    // powerups
    for (const p of powerups) {
      if (p.life < 2 && Math.floor(p.life * 8) % 2 === 0) continue; // expiry blink
      const bob = Math.sin(p.t * 5) * 3;
      blit(SPR.pow[p.type], p.x, p.y + bob);
    }
    // asteroids (solid layer: bullets glow over them, ships pass over)
    for (const o of roids) drawRoid(o);
    // derelict laser gates: telegraph (faint, dashed) then live beam
    for (const g of gates) {
      const live = g.t <= g.active;
      ctx.save();
      ctx.strokeStyle = live ? "rgba(255,60,60,0.9)" : "rgba(255,60,60,0.30)";
      ctx.lineWidth = live ? 3 : 1.5;
      if (!live) ctx.setLineDash([10, 8]);
      ctx.shadowColor = "rgba(255,60,60,0.8)"; ctx.shadowBlur = live ? 12 : 0;
      ctx.beginPath();
      ctx.moveTo(0, g.y); ctx.lineTo(g.gapX - g.gapW / 2, g.y);
      ctx.moveTo(g.gapX + g.gapW / 2, g.y); ctx.lineTo(W, g.y);
      ctx.stroke();
      ctx.restore();
    }
    // additive glow layer: bullets, trails, particles
    ctx.globalCompositeOperation = "lighter";
    // enemy bullets: shape-coded by type + motion trails
    for (const b of ebullets) {
      if (!b.active) continue;
      if (!b.homing) blit(ebSprite(b), b.x, b.y); // rockets: normal layer, below
    }
    // player bullets
    for (const b of pbullets) {
      if (!b.active) continue;
      blit(b.laser ? SPR.laser : (b.bspr && SPR[b.bspr] ? SPR[b.bspr] : SPR.bullet), b.x, b.y, b.vx ? Math.atan2(b.vy, b.vx) + Math.PI / 2 : 0);
    }
    // engine flame flicker (pre-rendered glow sprite, sized by flicker)
    if (!(player.inv > 0 && Math.floor(player.inv * 14) % 2 === 0)) {
      const fl = 10 + Math.random() * 10;
      ctx.drawImage(flameCv(), player.x - fl, player.y + 30 - fl, fl * 2, fl * 2);
    }
    // particles
    for (const p of parts) {
      if (!p.active) continue;
      ctx.globalAlpha = clamp(p.life / p.max, 0, 1);
      const s = p.size;
      ctx.drawImage(p.spr.c, p.x - s / 2, p.y - s / 2, s, s);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
    // homing rockets: dark metal art would wash out in the additive
    // glow pass, so they draw here in the normal layer - nose turned
    // to their heading like a real missile
    for (const b of ebullets) {
      if (!b.active || !b.homing) continue;
      blit(SPR.ebT, b.x, b.y, Math.atan2(b.vy, b.vx) + Math.PI / 2);
    }
    // enemies
    for (const e of enemies) {
      let spr, sc = 1;
      if (e.type === "boss") {
        spr = SPR[e.def.spr + (e.flash > 0 ? "F" : "")];
        sc = e.mini ? 0.55 : 1;
      } else spr = e.flash > 0 ? SPR[e.type + "F"] : SPR[e.type];
      let rot = 0;
      if (e.type === "diver" && e.phase === 2) rot = Math.atan2(e.vy, e.vx) - Math.PI / 2;
      if (e.type === "boss" && e.dash === 2) rot = Math.atan2(e.vy, e.vx) - Math.PI / 2;
      if (e.type === "diver" && e.phase === 1 && Math.floor(e.t * 14) % 2 === 0) {
        blit(SPR.diverF, e.x, e.y); // telegraph flash
      } else if (sc !== 1) blitS(spr, e.x, e.y, sc, rot);
      else blit(spr, e.x, e.y, rot);
      if (e.warpT > 0 && SPR.dot && SPR.dot.cyan) { // warp-in glow flash
        ctx.save();
        ctx.globalAlpha = Math.min(0.8, e.warpT * 2.4);
        ctx.globalCompositeOperation = "lighter";
        const gs = e.r * 4 * (1 + (0.3 - e.warpT));
        ctx.drawImage(SPR.dot.cyan.c, e.x - gs / 2, e.y - gs / 2, gs, gs);
        ctx.restore();
      }
      if (e.sh > 0) blit(SPR.eshield, e.x, e.y, e.t * 0.8); // shielded enemy ring
      if (e.type === "mine") { // proximity pulse
        ctx.globalAlpha = 0.35 + Math.sin(e.t * 10) * 0.2;
        ctx.strokeStyle = "#f87171"; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(e.x, e.y, 26 + Math.sin(e.t * 10) * 4, 0, TAU); ctx.stroke();
        ctx.globalAlpha = 1;
      }
      if ((e.type === "tank" || e.type === "sniper" || e.type === "splitter" || e.type === "minelayer" ||
           (e.type === "boss" && e.mini)) && e.hp < e.maxHp) {
        const w = 30;
        ctx.fillStyle = "rgba(255,255,255,0.15)";
        ctx.fillRect(e.x - w / 2, e.y - e.r - 10, w, 4);
        ctx.fillStyle = "#fb923c";
        ctx.fillRect(e.x - w / 2, e.y - e.r - 10, w * (e.hp / e.maxHp), 4);
      }
    }
    // player
    if (!(player.inv > 0 && Math.floor(player.inv * 14) % 2 === 0)) {
      blit(skinSprite(shipDef().spr), player.x, player.y, player.bank || 0); // banked into turns
      // hitbox dot: tiny, always visible - the real hitbox
      const focusing = keys.ShiftLeft || keys.ShiftRight;
      ctx.fillStyle = focusing ? "#22d3ee" : "rgba(255,255,255,0.85)";
      ctx.beginPath(); ctx.arc(player.x, player.y - 2, focusing ? 3.4 : 2.4, 0, TAU); ctx.fill();
      if (focusing) { // ring = the TRUE bullet-hit radius (hitR + 4)
        ctx.strokeStyle = "rgba(34,211,238,0.8)"; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(player.x, player.y - 2, player.hitR + 4, 0, TAU); ctx.stroke();
      }
      if (player.shield > 0) {
        ctx.globalAlpha = 0.65 + Math.sin(S.time * 8) * 0.2;
        blit(SPR.shield, player.x, player.y);
        ctx.globalAlpha = 1;
      }
    }
    // orbiting drones
    for (let d = 0; d < player.drones; d++) {
      const a = player.droneA + d * Math.PI;
      blit(SPR.drone, player.x + Math.cos(a) * 56, player.y + Math.sin(a) * 56, a + Math.PI / 2);
    }
    // shockwave rings
    for (const r of rings) {
      ctx.globalAlpha = clamp(r.life, 0, 1) * 0.9;
      ctx.strokeStyle = r.color; ctx.lineWidth = r.width;
      ctx.beginPath(); ctx.arc(r.x, r.y, r.r, 0, TAU); ctx.stroke();
    }
    ctx.globalAlpha = 1;
    // floating texts
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    for (const f of floaters) {
      ctx.globalAlpha = clamp(f.life, 0, 1);
      ctx.font = f.big ? "900 22px Orbitron, sans-serif" : "700 15px Orbitron, sans-serif";
      ctx.fillStyle = f.color;
      ctx.fillText(f.txt, f.x, f.y);
    }
    ctx.globalAlpha = 1;
    // compact combo meter near the ship (not stranded in a corner).
    // Near the bottom edge it flips above the ship - below the ship
    // the timer bar would sit at/past H and be clipped off-screen.
    if (S.mult > 1) {
      const flip = player.y + 60 > H;
      const ty = flip ? player.y - 52 : player.y + 46;
      const byy = flip ? player.y - 42 : player.y + 56;
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.font = "900 14px Orbitron, sans-serif";
      ctx.fillStyle = S.mult >= 6 ? "#fbbf24" : "#f0f";
      ctx.fillText("×" + S.mult, player.x, ty);
      const bw = 46;
      ctx.fillStyle = "rgba(255,255,255,0.16)";
      ctx.fillRect(player.x - bw / 2, byy, bw, 3);
      ctx.fillStyle = "#f0f";
      ctx.fillRect(player.x - bw / 2, byy, bw * clamp(S.comboT / 2.5, 0, 1), 3);
    }
  }

  ctx.restore();

  // foreground dust: fast faint streaks sell the sense of speed
  ctx.fillStyle = "#ffffff";
  for (const d of dust) {
    ctx.globalAlpha = d.a;
    ctx.fillRect(d.x, d.y, d.sz, d.sz * 2.6);
  }
  ctx.globalAlpha = 1;

  if (vigCv) ctx.drawImage(vigCv, 0, 0, W, H);
  if (S.whiteFlash > 0) { // boss-kill finale flash
    ctx.fillStyle = "rgba(255,255,255," + Math.min(0.85, S.whiteFlash).toFixed(3) + ")";
    ctx.fillRect(0, 0, W, H);
  }
  if (S.letter > 0.01) { // cinematic letterbox for boss arrivals
    const bh = 52 * (1 - Math.pow(1 - S.letter, 3));
    ctx.fillStyle = "#000000";
    ctx.fillRect(0, 0, W, bh);
    ctx.fillRect(0, H - bh, W, bh);
  }
  if (S.redFlash > 0) {
    ctx.fillStyle = `rgba(220,30,30,${(S.redFlash * 0.35).toFixed(3)})`;
    ctx.fillRect(0, 0, W, H);
  }
  if (S.running && S.hp <= 30 && S.hp > 0) {
    const a = 0.10 + Math.sin(S.time * 6) * 0.06;
    const g2 = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, Math.max(W, H) * 0.7);
    g2.addColorStop(0, "rgba(220,30,30,0)");
    g2.addColorStop(1, `rgba(220,30,30,${a.toFixed(3)})`);
    ctx.fillStyle = g2;
    ctx.fillRect(0, 0, W, H);
  }
}

// main loop (dt-based: same speed on 60Hz and 120Hz)
let lastT = 0;
function frame(now) {
  requestAnimationFrame(frame);
  pollPadPause();
  const rdt = Math.min(0.05, (now - lastT) / 1000 || 0.016);
  lastT = now;
  if (!S.running || S.paused) { render(); return; }
  if (S.hitStop > 0) { S.hitStop -= rdt; render(); return; }
  if (S.slowmo > 0) { S.slowmo -= rdt; update(rdt * 0.22); render(); return; } // boss-kill beat
  update(rdt);
  render();
}

// run configuration: mode + difficulty + weapon, chosen on the start
// screen and persisted (settings survive between sessions)
const DIFFS = {
  rookie:  { label: "ROOKIE",  score: 1,   ehp: 1,    ebs: 1,    bomb: true },
  veteran: { label: "VETERAN", score: 1.5, ehp: 1.15, ebs: 1.15, bomb: true },
  insane:  { label: "INSANE",  score: 2.5, ehp: 1.3,  ebs: 1.3,  bomb: false }, // no bomb: combo pays double instead
};
const WEAPONS = {
  cannon: { label: "CANNON" }, spread: { label: "SPREAD" }, homing: { label: "HOMING" },
};
const EVOLVE_PRICE = 800; // hangar unlock: permanent evolved form per weapon
let runMode = store.get("sfMode", "endless");
if (!["endless", "daily", "bossrush", "sprint"].includes(runMode)) runMode = "endless";
let runDiff = store.get("sfDiff", "rookie");
if (!DIFFS[runDiff]) runDiff = "rookie";
let chosenWeapon = store.get("sfWeapon", "cannon");
if (!WEAPONS[chosenWeapon]) chosenWeapon = "cannon";
function diffDef() { return DIFFS[S.diff] || DIFFS.rookie; }
function dailySeed() {
  // UTC, not local: the daily run must be the same run for everyone on
  // earth at the same moment, whatever their timezone
  const d = new Date();
  return d.getUTCFullYear() * 10000 + (d.getUTCMonth() + 1) * 100 + d.getUTCDate();
}
function dailyLabel() {
  const d = new Date();
  return d.getUTCFullYear() + "-" + String(d.getUTCMonth() + 1).padStart(2, "0") + "-" + String(d.getUTCDate()).padStart(2, "0");
}

// missions: persistent goals that pay salvage, tracked across runs
const MISSIONS = [
  { id: "kills500",   name: "Warm-up",     desc: "Destroy 500 enemies in total",   key: "kills",    goal: 500,  pay: 150 },
  { id: "kills2500",  name: "Exterminator", desc: "Destroy 2,500 enemies in total", key: "kills",   goal: 2500, pay: 400 },
  { id: "boss10",     name: "Giant killer", desc: "Destroy 10 bosses",             key: "bosses",  goal: 10,   pay: 300 },
  { id: "graze300",   name: "Untouchable",  desc: "Graze 300 bullets in total",     key: "grazes",  goal: 300,  pay: 200 },
  { id: "wave12",     name: "Deep run",     desc: "Reach wave 12 in one run",       key: "bestWave", goal: 12,  pay: 250 },
  { id: "salvage5k",  name: "Scavenger",    desc: "Bank 5,000 salvage in total",    key: "salvage", goal: 5000, pay: 300 },
  { id: "evolve1",    name: "Evolution",    desc: "Evolve a weapon",       key: "evolves", goal: 1,    pay: 200 },
  { id: "daily1",     name: "Daily pilot",  desc: "Finish a daily challenge run",   key: "dailies", goal: 1,    pay: 150 },
];
let STATS = { kills: 0, bosses: 0, grazes: 0, bestWave: 0, salvage: 0, evolves: 0, dailies: 0 };
try { Object.assign(STATS, JSON.parse(store.get("sfStats", "{}"))); } catch (e) {}
let MISSIONS_DONE = [];
try { MISSIONS_DONE = JSON.parse(store.get("sfMissionsDone", "[]")); } catch (e) { MISSIONS_DONE = []; }
function saveStats() { store.set("sfStats", JSON.stringify(STATS)); }
function updateMissionStats() {
  STATS.kills += S.kills;
  STATS.grazes += S.grazes;
  STATS.bestWave = Math.max(STATS.bestWave, S.wave);
  STATS.salvage += (S.runSalvage || 0);
  if (S.mode === "daily") STATS.dailies++;
  saveStats();
}
function checkMissions() {
  const notes = [];
  for (const m of MISSIONS) {
    if (MISSIONS_DONE.includes(m.id)) continue;
    if ((STATS[m.key] || 0) >= m.goal) {
      MISSIONS_DONE.push(m.id);
      SAVE.salvage += m.pay;
      storeSave();
      notes.push(m.name + " · +" + m.pay + " salvage");
    }
  }
  if (notes.length) store.set("sfMissionsDone", JSON.stringify(MISSIONS_DONE));
  return notes;
}

// game flow
function resetPools() {
  for (const p of pbullets) p.active = false;
  for (const p of ebullets) p.active = false;
  for (const p of parts) p.active = false;
  enemies.length = 0; powerups.length = 0; floaters.length = 0; rings.length = 0;
  roids.length = 0; roidT = 3; gates.length = 0;
}
function startGame() {
  initAudio();
  if (AC && AC.state === "suspended") AC.resume();
  lockScreen(); buzz(20);
  R = Math.random;
  Object.assign(S, {
    running: true, paused: false,
    score: 0, wave: 1, lives: 3, hp: maxHull(), maxHp: maxHull(), runSalvage: 0, statsSettled: false, carrierT: 14,
    time: 0, kills: 0, streak: 0, comboT: 0, mult: 1, maxMult: 1,
    grazes: 0, grazeAcc: 0, shots: 0, hits: 0,
    spawned: 0, quota: 0, spawnT: 0,
    bossWave: false, bossWarn: 0, boss: null,
    theme: null, lastTheme: null, bag: null, mods: [], rogue: false, rogueRoll: false,
    waveBreak: 0, waveBonus: 0,
    bomb: 0,
    trauma: 0, redFlash: 0, hitStop: 0, bannerT: 0,
    shownScore: 0, letter: 0, slowmo: 0, whiteFlash: 0, // juice state must not leak between runs
    bestStart: S.best,
    wtype: WEAPONS[chosenWeapon] ? chosenWeapon : "cannon", evolved: !!(SAVE.evolved && SAVE.evolved[chosenWeapon]), // hangar unlock applies at run start
    mode: runMode, diff: runMode === "daily" ? "rookie" : runDiff, // daily is the same run for everyone
    sprintT: runMode === "sprint" ? 180 : 0, timeUp: false,
    hazardT: 8, hazardWarn: 0, stormT: 0, flareT: 0,
    missionNotes: [],
  });
  if (S.mode === "daily") R = mulberry32(dailySeed()); // fixed seed: same waves, same drops, all day
  Object.assign(player, {
    x: W / 2, y: H - 110, fireT: 0, weapon: 1, inv: 1.5, shield: 0, rapid: 0,
    overcharge: 0, drones: 0, droneA: 0, droneT: 0,
  });
  grazeAgg.n = 0; grazeAgg.pts = 0; grazeAgg.f = null;
  music.step = 0;
  resetPools();
  lastHud = { hp: -1, lives: -1, waveF: -1, chips: "", pips: "", bossHp: -1, bomb: -1, bpVal: -1 };
  scoreEl.textContent = "0";
  bestEl.textContent = S.best;
  bossBar.classList.add("hidden");
  banner.classList.add("hidden");
  startScreen.classList.add("hidden");
  overScreen.classList.add("hidden");
  pauseScreen.classList.add("hidden");
  hud.classList.remove("hidden");
  healthWrap.classList.remove("hidden");
  let coarse = false, fine = false, touchCapable = false;
  try {
    coarse = !!(window.matchMedia && matchMedia("(pointer: coarse)").matches);
    fine = !!(window.matchMedia && matchMedia("(pointer: fine)").matches);
    touchCapable = coarse || (typeof navigator !== "undefined" && navigator.maxTouchPoints > 0);
  } catch (e) {}
  // auto-fire is for devices whose primary input is touch. A fine
  // pointer (mouse/trackpad) means the player can fire deliberately -
  // a touchscreen laptop must not get permanent auto-fire forced on.
  S.autoFire = coarse && !fine;
  if (touchCapable) bombBtn.classList.remove("hidden");
  startWave(1);
  sfx.start();
  syncHud();
}
function fmtTime(s) {
  const m = Math.floor(s / 60), ss = Math.floor(s % 60);
  return m + ":" + String(ss).padStart(2, "0");
}
function gameOver() {
  S.running = false;
  S.letter = 0; S.whiteFlash = 0; S.slowmo = 0; // no frozen bars/flash over the end screen
  S.overAt = Date.now();
  unlockScreen();
  buzz([70, 50, 70]);
  sfx.over();
  const isBest = S.score > (S.bestStart || 0) && S.score > 0;
  if (S.score > S.best) {
    S.best = S.score;
    store.set("sfBest", String(S.best));
  }
  $("finalScore").textContent = S.score;
  $("finalBest").textContent = S.best;
  $("statWave").textContent = S.wave;
  $("statKills").textContent = S.kills;
  $("statCombo").textContent = "×" + S.maxMult;
  $("statAcc").textContent = (S.shots ? Math.round(S.hits / S.shots * 100) : 0) + "%";
  $("statGraze").textContent = S.grazes;
  $("statTime").textContent = fmtTime(S.time);
  $("statSalvage").textContent = "+" + (S.runSalvage || 0);
  settleRun();
  $("goKicker").textContent = S.timeUp ? "Time up" : "Ship destroyed";
  $("btnShare").classList.toggle("hidden", S.mode !== "daily");
  const doneNotes = checkMissions();
  $("missionLine").innerHTML = doneNotes.map((t) => `<div>Mission complete: ${t}</div>`).join("");
  $("missionLine").classList.toggle("hidden", doneNotes.length === 0);
  // "so close" driver: how far off the best, plus a rank
  const shortBy = S.best - S.score;
  $("shortBy").textContent = (!isBest && shortBy > 0) ? shortBy + " short of your best" : "";
  $("rankLetter").textContent = computeRank(S.score);
  $("rankLabel").textContent = "pilot rank";
  $("newBestBadge").classList.toggle("hidden", !isBest);
  hud.classList.add("hidden");
  healthWrap.classList.add("hidden");
  bombBtn.classList.add("hidden");
  bossBar.classList.add("hidden");
  banner.classList.add("hidden");
  overScreen.classList.remove("hidden");
}
function toMenu() {
  settleRun();
  S.running = false; S.paused = false;
  S.letter = 0; S.whiteFlash = 0; S.slowmo = 0;
  unlockScreen();
  pauseScreen.classList.add("hidden");
  overScreen.classList.add("hidden");
  hud.classList.add("hidden");
  healthWrap.classList.add("hidden");
  bossBar.classList.add("hidden");
  banner.classList.add("hidden");
  bombBtn.classList.add("hidden");
  bestEl.textContent = S.best;
  $("bestStart").textContent = S.best;
  startScreen.classList.remove("hidden");
  sfx.click();
}
function pauseGame(force) {
  if (!S.running || S.paused) return;
  if (force === false) return;
  // clear held input: a keyup lost to alt-tab must not leave the
  // ship drifting on its own after resume
  for (const k in keys) keys[k] = false;
  mouse.down = false; followId = null; dragId = null;
  S.paused = true;
  pauseScreen.classList.remove("hidden");
  unlockScreen();
  sfx.pause();
}
function resumeGame() {
  if (!S.running || !S.paused) return;
  S.paused = false;
  pauseScreen.classList.add("hidden");
  lockScreen();
  sfx.click();
}
function togglePause() {
  if (!S.running) return;
  if (S.paused) resumeGame(); else pauseGame();
}
function toggleMute() {
  initAudio();
  muted = !muted;
  store.set("sfMuted", muted ? "1" : "0");
  btnMute.classList.toggle("muted", muted);
  if (master) master.gain.value = muted ? 0 : 0.28 * volume;
}
function setVolume(v) {
  volume = clamp(v, 0, 1);
  store.set("sfVol", String(volume));
  if (master) master.gain.value = muted ? 0 : 0.28 * volume;
}

// ui wiring
btnStart.addEventListener("click", () => { initAudio(); sfx.click(); startGame(); });

// start-screen selectors: mode / difficulty / weapon (persisted)
function paintSegs() {
  if (!document.querySelectorAll) return;
  document.querySelectorAll("[data-mode]").forEach((el) => el.classList.toggle("on", el.dataset.mode === runMode));
  document.querySelectorAll("[data-diff]").forEach((el) => el.classList.toggle("on", el.dataset.diff === runDiff));
  document.querySelectorAll("[data-weap]").forEach((el) => el.classList.toggle("on", el.dataset.weap === chosenWeapon));
  // the phone dropdowns mirror the same state
  const sm = $("selMode"), sd2 = $("selDiff"), sw = $("selWeap");
  if (sm) sm.value = runMode;
  if (sd2) sd2.value = runDiff;
  if (sw) sw.value = chosenWeapon;
}
if (document.querySelectorAll) {
  document.querySelectorAll("[data-mode]").forEach((el) => el.addEventListener("click", () => { runMode = el.dataset.mode; store.set("sfMode", runMode); sfx.click(); paintSegs(); }));
  document.querySelectorAll("[data-diff]").forEach((el) => el.addEventListener("click", () => { runDiff = el.dataset.diff; store.set("sfDiff", runDiff); sfx.click(); paintSegs(); }));
  document.querySelectorAll("[data-weap]").forEach((el) => el.addEventListener("click", () => { chosenWeapon = el.dataset.weap; store.set("sfWeapon", chosenWeapon); sfx.click(); paintSegs(); }));
  paintSegs();
}
// phone dropdowns: same state, same saves as the buttons
{
  const sm = $("selMode"), sd2 = $("selDiff"), sw = $("selWeap");
  if (sm) sm.addEventListener("change", () => { runMode = sm.value; store.set("sfMode", runMode); sfx.click(); paintSegs(); sm.blur(); });
  if (sd2) sd2.addEventListener("change", () => { runDiff = sd2.value; store.set("sfDiff", runDiff); sfx.click(); paintSegs(); sd2.blur(); });
  if (sw) sw.addEventListener("change", () => { chosenWeapon = sw.value; store.set("sfWeapon", chosenWeapon); sfx.click(); paintSegs(); sw.blur(); });
}

// missions screen
function renderMissions() {
  const box = $("missionList");
  if (!box) return;
  box.innerHTML = MISSIONS.map((m) => {
    const done = MISSIONS_DONE.includes(m.id);
    const cur = Math.min(m.goal, STATS[m.key] || 0);
    const pct = Math.round(cur / m.goal * 100);
    return `<div class="mission-row${done ? " done" : ""}"><div class="mission-info"><div class="mission-name">${m.name}</div><div class="mission-desc">${m.desc} · +${m.pay} salvage</div><div class="mission-bar"><i style="width:${pct}%"></i></div></div><div class="mission-prog">${done ? "DONE" : cur + " / " + m.goal}</div></div>`;
  }).join("");
}
const btnMissionsEl = $("btnMissions");
if (btnMissionsEl) btnMissionsEl.addEventListener("click", () => {
  initAudio(); sfx.click();
  startScreen.classList.add("hidden");
  $("missionsScreen").classList.remove("hidden");
  renderMissions();
});
const btnMissionsBackEl = $("btnMissionsBack");
if (btnMissionsBackEl) btnMissionsBackEl.addEventListener("click", () => {
  sfx.click();
  $("missionsScreen").classList.add("hidden");
  startScreen.classList.remove("hidden");
});

// daily result share (copies a one-line result to the clipboard)
const btnShareEl = $("btnShare");
if (btnShareEl) btnShareEl.addEventListener("click", async () => {
  const txt = "STARFALL DAILY " + dailyLabel() + " - Score " + S.score + " - Wave " + S.wave + " - Rank " + computeRank(S.score);
  try { await navigator.clipboard.writeText(txt); btnShareEl.textContent = "Copied"; }
  catch (e) { btnShareEl.textContent = txt; }
  setTimeout(() => { btnShareEl.textContent = "Share score"; }, 2400);
});

// hangar UI
let hangarShip = SAVE.ship; // ship shown in the detail pane
function refreshSalvage() {
  const a = $("salvageStart"), b = $("salvageHangar");
  if (a) a.textContent = SAVE.salvage;
  if (b) b.textContent = SAVE.salvage;
}
function statBar(label, val, shown) {
  return '<div class="stat-row"><span>' + label + '</span><div class="stat-track"><div class="stat-fill" style="width:' +
    Math.round(clamp(val, 0, 1) * 100) + '%"></div></div><b>' + shown + "</b></div>";
}
function renderHangar() {
  refreshSalvage();
  const list = $("shipList");
  let lh = "";
  for (const [id, s] of Object.entries(SHIPS)) {
    const owned = SAVE.owned.includes(id);
    const sub = id === SAVE.ship ? "Selected" : owned ? "Owned" : s.price + " salvage";
    lh += '<button class="ship-card' + (id === hangarShip ? " sel" : "") + '" data-ship="' + id + '">' +
      '<img src="' + s.img + '" alt="">' +
      '<span class="sc-name">' + s.name + "</span>" +
      '<span class="sc-sub">' + sub + "</span></button>";
  }
  list.innerHTML = lh;
  for (const el of list.querySelectorAll("[data-ship]")) el.addEventListener("click", () => { hangarShip = el.dataset.ship; sfx.click(); renderHangar(); });
  const s = SHIPS[hangarShip];
  const owned = SAVE.owned.includes(hangarShip);
  const dmgEff = s.dmg * (s.twin ? 2 : 1);
  let dh = '<img src="' + s.img + '" alt="">' +
    '<div class="sd-name">' + s.name + "</div>" +
    '<div class="sd-blurb">' + s.blurb + "</div>" +
    '<div class="sd-power">POWER<strong>' + shipPower(s) + "</strong></div>" +
    statBar("HULL", s.hull / 135, s.hull) +
    statBar("DAMAGE", dmgEff / 4, s.twin ? s.dmg + "×2" : "" + s.dmg) +
    statBar("FIRE RATE", s.fire / 1.25, Math.round(s.fire * 100) + "%") +
    statBar("SPEED", s.speed / 1.30, Math.round(s.speed * 100) + "%");
  if (hangarShip === SAVE.ship) dh += '<button class="btn-primary sd-btn" disabled>Selected</button>';
  else if (owned) dh += '<button class="btn-primary sd-btn" id="btnShipUse">Select</button>';
  else dh += '<button class="btn-primary sd-btn" id="btnShipBuy"' + (SAVE.salvage < s.price ? " disabled" : "") + ">Buy - " + s.price + "</button>";
  dh += '<div class="skin-row"><span class="skin-label">Finish</span>';
  for (const sk of SKINS) {
    const ownedSk = SAVE.skins.includes(sk.id);
    const active = SAVE.skin === sk.id;
    dh += '<button class="skin-chip' + (active ? " sel" : "") + '" data-skin="' + sk.id + '"' +
      (!ownedSk && SAVE.salvage < sk.price ? " disabled" : "") + ">" +
      sk.name + (ownedSk ? "" : " · " + sk.price) + "</button>";
  }
  dh += "</div>";
  $("shipDetail").innerHTML = dh;
  for (const el of $("shipDetail").querySelectorAll("[data-skin]")) el.addEventListener("click", () => {
    const sk = SKINS.find((s) => s.id === el.dataset.skin);
    if (!sk) return;
    if (!SAVE.skins.includes(sk.id)) {
      if (SAVE.salvage < sk.price) return;
      SAVE.salvage -= sk.price; SAVE.skins.push(sk.id);
    }
    SAVE.skin = sk.id;
    storeSave(); sfx.power(); renderHangar();
  });
  const use = $("btnShipUse"), buy = $("btnShipBuy");
  if (use) use.addEventListener("click", () => { SAVE.ship = hangarShip; storeSave(); sfx.power(); renderHangar(); });
  if (buy) buy.addEventListener("click", () => {
    if (SAVE.salvage < s.price) return;
    SAVE.salvage -= s.price; SAVE.owned.push(hangarShip); SAVE.ship = hangarShip;
    storeSave(); sfx.power(); renderHangar();
  });
  let uh = "";
  for (const [key, u] of Object.entries(UPGRADES)) {
    const lv = SAVE.upg[key];
    let pips = "";
    for (let k = 0; k < UPG_MAX; k++) pips += '<i class="' + (k < lv ? "on" : "") + '"></i>';
    const maxed = lv >= UPG_MAX;
    uh += '<div class="upg-row"><div class="upg-info"><div class="upg-name">' + u.name + '</div>' +
      '<div class="upg-desc">' + u.desc + "</div></div>" + '<div class="upg-pips">' + pips + "</div>" +
      (maxed ? '<button class="btn-ghost btn-small" disabled>Max</button>'
             : '<button class="btn-ghost btn-small" data-upg="' + key + '"' + (SAVE.salvage < upgPrice(key) ? " disabled" : "") + ">" + upgPrice(key) + "</button>") +
      "</div>";
  }
  $("upgList").innerHTML = uh;
  for (const el of $("upgList").querySelectorAll("[data-upg]")) el.addEventListener("click", () => {
    const key = el.dataset.upg, price = upgPrice(key);
    if (SAVE.upg[key] >= UPG_MAX || SAVE.salvage < price) return;
    SAVE.salvage -= price; SAVE.upg[key]++;
    storeSave(); sfx.power(); renderHangar();
  });
  const ab = $("armoryList");
  if (ab) {
    let ah = '<div class="armory-title">Weapon evolution - permanent unlock</div>';
    for (const [wid, w] of Object.entries(WEAPONS)) {
      const done = !!(SAVE.evolved && SAVE.evolved[wid]);
      ah += '<div class="upg-row"><div class="upg-info"><div class="upg-name">' + w.label + '</div>' +
        '<div class="upg-desc">' + (done ? "Evolved form unlocked" : "Unlock this weapon's evolved form for every run") + "</div></div>" +
        (done ? '<button class="btn-ghost btn-small" disabled>Evolved</button>'
              : '<button class="btn-ghost btn-small" data-evolve="' + wid + '"' + (SAVE.salvage < EVOLVE_PRICE ? " disabled" : "") + ">" + EVOLVE_PRICE + "</button>") +
        "</div>";
    }
    ab.innerHTML = ah;
    if (ab.querySelectorAll) for (const el of ab.querySelectorAll("[data-evolve]")) el.addEventListener("click", () => {
      const wid = el.dataset.evolve;
      if (!SAVE.evolved) SAVE.evolved = {};
      if (SAVE.evolved[wid] || SAVE.salvage < EVOLVE_PRICE) return;
      SAVE.salvage -= EVOLVE_PRICE; SAVE.evolved[wid] = true;
      STATS.evolves++; saveStats();
      storeSave(); sfx.evolve(); renderHangar();
    });
  }
}
const btnHangarEl = $("btnHangar"), btnHangarBackEl = $("btnHangarBack");
if (btnHangarEl) btnHangarEl.addEventListener("click", () => {
  initAudio(); sfx.click();
  hangarShip = SAVE.ship;
  startScreen.classList.add("hidden");
  $("hangarScreen").classList.remove("hidden");
  renderHangar();
});
if (btnHangarBackEl) btnHangarBackEl.addEventListener("click", () => {
  sfx.click();
  $("hangarScreen").classList.add("hidden");
  startScreen.classList.remove("hidden");
  refreshSalvage();
});
refreshSalvage();
if (document.querySelectorAll) {
  // ONLY the steering buttons carry data-tm. Binding this to every
  // .seg-btn made Mode/Difficulty/Weapon clicks call
  // setTouchMode(undefined) - silently resetting steering to Drag.
  document.querySelectorAll("[data-tm]").forEach((b) =>
    b.addEventListener("click", () => { initAudio(); sfx.click(); setTouchMode(b.dataset.tm); }));
}
btnRestart.addEventListener("click", () => {
  if (Date.now() - S.overAt < 800) return;
  initAudio(); sfx.click(); startGame();
});
btnRestartP.addEventListener("click", () => { initAudio(); sfx.click(); settleRun(); startGame(); });
btnQuit.addEventListener("click", toMenu);
const btnMenu = $("btnMenu");
if (btnMenu) btnMenu.addEventListener("click", toMenu);
btnResume.addEventListener("click", resumeGame);
btnPause.addEventListener("click", () => { initAudio(); togglePause(); });
btnMute.addEventListener("click", toggleMute);
// a clicked button keeps keyboard focus, and the key handler ignores
// keys aimed at a button - so after clicking mute, Space would toggle
// mute instead of firing. Hand focus back to the page after every
// button click, and after the slider / checkbox are used.
document.addEventListener("click", (e) => {
  const t = e.target;
  if (t && t.tagName === "BUTTON" && t.blur) t.blur();
});
volSlider.addEventListener("change", () => { if (volSlider.blur) volSlider.blur(); });
motionChk.addEventListener("change", () => { if (motionChk.blur) motionChk.blur(); });
volSlider.addEventListener("input", () => setVolume(parseFloat(volSlider.value)));
motionChk.addEventListener("change", () => {
  reduceMotion = motionChk.checked;
  store.set("sfMotion", reduceMotion ? "1" : "0");
  if (document.body) document.body.classList.toggle("rm", reduceMotion);
});

// boot
buildSprites();
resize();
bestEl.textContent = S.best;
$("bestStart").textContent = S.best;
btnMute.classList.toggle("muted", muted);
volSlider.value = volume;
motionChk.checked = reduceMotion;
if (document.body) document.body.classList.toggle("rm", reduceMotion);
setTouchMode(touchMode); // paint the saved steer mode on the seg buttons
requestAnimationFrame(frame);

/* debug/test hook removed from the shipped build */

// preload the model art up front: asteroids, the moon, planets and
// galaxies are drawn from their models only - never code-drawn
// stand-ins - so everything must be ready before the first frame
try {
  roidImg("rocky"); roidImg("crystal"); moonImg();
  for (let i = 0; i < SECTORS.length; i++) planetImg(i);
  for (let i = 0; i < GALAXY_ART.length; i++) galaxyImg(i);
} catch (e) {}
