// Rooftop Rumble — a two-player 2D fighting game on a canvas, drawn shapes only.
// Two fighters duel on a rooftop at dusk: punch, kick, crouch-block, jump, and a
// meter-charged energy wave. Best of three rounds, 99 seconds a round.
// Player 1: A/D move, W jump, S crouch-block, F punch, G kick, H special.
// Player 2: arrow keys move/jump/crouch-block, "," punch, "." kick, "/" special.
// A CPU opponent can drive player 2 instead (pick it on the title screen).

const params = new URLSearchParams(location.search);
const SEED = Number(params.get('seed') ?? 1) || 1;
const SHOT = params.get('shot'); // 'start' | 'play' | 'end' — composed still frames for screenshots

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const W = canvas.width;   // 960
const H = canvas.height;  // 540
const FLOOR = 462;        // y of the rooftop surface (fighters stand on it)
const GRAV = 0.75;
const ROUND_FRAMES = 99 * 60;

// ---------------------------------------------------------------- seeded RNG
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rng = mulberry32(SEED * 2654435761 >>> 0);

// ------------------------------------------------------------- skyline (seeded)
const skyline = (() => {
  const layers = [];
  for (const [base, hMin, hMax, col] of [
    [FLOOR - 6, 90, 210, '#2a2148'],
    [FLOOR - 2, 50, 150, '#1d1736'],
  ]) {
    const blocks = [];
    let x = -20;
    while (x < W + 40) {
      const w = 40 + rng() * 80;
      const h = hMin + rng() * (hMax - hMin);
      const wins = [];
      for (let wy = base - h + 12; wy < base - 10; wy += 14)
        for (let wx = x + 7; wx < x + w - 8; wx += 12)
          if (rng() < 0.42) wins.push([wx, wy, 0.35 + rng() * 0.65]);
      blocks.push({ x, w, h, base, wins });
      x += w + 4 + rng() * 18;
    }
    layers.push({ blocks, col });
  }
  return layers;
})();

// ------------------------------------------------------------------- fighters
const MOVES = {
  punch:   { startup: 4, active: 4, recovery: 9,  reach: 58, dmg: 6,  stun: 9,  push: 3, stop: 3, shake: 2 },
  kick:    { startup: 7, active: 5, recovery: 13, reach: 80, dmg: 9,  stun: 13, push: 6, stop: 5, shake: 5 },
  special: { startup: 10, active: 0, recovery: 18, reach: 0,  dmg: 14, stun: 16, push: 7, stop: 6, shake: 7 },
};

function makeFighter(cfg) {
  return {
    ...cfg,
    x: cfg.startX, y: FLOOR, vx: 0, vy: 0,
    facing: cfg.startFacing,
    hp: 100, meter: 0, wins: 0,
    state: 'idle', stateT: 0, attackHit: false,
    onGround: true, flash: 0,
    ai: cfg.cpu ? { think: 0, act: 'idle', hold: 0 } : null,
  };
}

const p1 = makeFighter({
  name: 'VOLT', startX: 300, startFacing: 1, cpu: false,
  skin: '#f2c49b', suit: '#e2492f', trim: '#ffd23f', hair: '#3a2418',
  keys: { left: 'KeyA', right: 'KeyD', jump: 'KeyW', down: 'KeyS', punch: 'KeyF', kick: 'KeyG', special: 'KeyH' },
});
const p2 = makeFighter({
  name: 'NOVA', startX: 660, startFacing: -1, cpu: true,
  skin: '#e8b48c', suit: '#2f6fe2', trim: '#7fe7ff', hair: '#14101f',
  keys: { left: 'ArrowLeft', right: 'ArrowRight', jump: 'ArrowUp', down: 'ArrowDown', punch: 'Comma', kick: 'Period', special: 'Slash' },
});
const fighters = [p1, p2];

// ------------------------------------------------------------------ game state
const G = {
  screen: 'title',        // title | intro | fight | ko | roundEnd | matchEnd
  mode: 'cpu',            // cpu | versus
  round: 1,
  timer: ROUND_FRAMES,
  frame: 0,
  screenT: 0,             // frames in current screen
  hitStop: 0,
  shake: 0,
  slowmo: 1,
  winner: null,
  sparks: [],
  waves: [],
  banner: '',
};

function resetFighter(f) {
  f.x = f.startX; f.y = FLOOR; f.vx = 0; f.vy = 0;
  f.facing = f.startFacing;
  f.hp = 100; f.meter = Math.min(f.meter, 50); // keep half the meter between rounds
  f.state = 'idle'; f.stateT = 0; f.attackHit = false; f.onGround = true; f.flash = 0;
  if (f.ai) { f.ai.think = 0; f.ai.act = 'idle'; f.ai.hold = 0; }
}

function startMatch(mode) {
  G.mode = mode;
  p2.cpu = mode === 'cpu';
  p2.ai = p2.cpu ? { think: 0, act: 'idle', hold: 0 } : null;
  p1.wins = 0; p2.wins = 0; p1.meter = 0; p2.meter = 0;
  G.round = 1;
  startRound();
}

function startRound() {
  resetFighter(p1); resetFighter(p2);
  G.timer = ROUND_FRAMES;
  G.waves = []; G.sparks = [];
  G.winner = null; G.slowmo = 1; G.hitStop = 0; G.shake = 0;
  G.screen = 'intro'; G.screenT = 0;
}

function endRound(winner, ko) {
  G.winner = winner;
  if (winner) winner.wins++;
  const loser = winner === p1 ? p2 : p1;
  if (ko && loser) { loser.state = 'ko'; loser.stateT = 0; }
  G.screen = ko ? 'ko' : 'roundEnd';
  G.screenT = 0;
  G.slowmo = ko ? 0.3 : 1;
  G.shake = ko ? 10 : 0;
}

// ---------------------------------------------------------------------- input
const held = new Set();
const pressed = new Set();
addEventListener('keydown', (e) => {
  if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'].includes(e.code)) e.preventDefault();
  if (!held.has(e.code)) pressed.add(e.code);
  held.add(e.code);
});
addEventListener('keyup', (e) => held.delete(e.code));
canvas.addEventListener('pointerdown', (e) => {
  const r = canvas.getBoundingClientRect();
  const mx = (e.clientX - r.left) * (W / r.width);
  const my = (e.clientY - r.top) * (H / r.height);
  if (G.screen === 'title') {
    if (mx > 300 && mx < 470 && my > 330 && my < 378) startMatch('cpu');
    if (mx > 490 && mx < 660 && my > 330 && my < 378) startMatch('versus');
  } else if (G.screen === 'matchEnd') {
    startMatch(G.mode);
  }
});

function humanInput(f) {
  const k = f.keys;
  return {
    left: held.has(k.left), right: held.has(k.right),
    jump: pressed.has(k.jump), down: held.has(k.down),
    punch: pressed.has(k.punch), kick: pressed.has(k.kick), special: pressed.has(k.special),
  };
}

// Simple CPU: drift toward the foe, strike in range, sometimes block or hop,
// fire the energy wave when the meter is full and the range is mid.
function cpuInput(f, foe) {
  const ai = f.ai;
  const inp = { left: false, right: false, jump: false, down: false, punch: false, kick: false, special: false };
  const dist = Math.abs(foe.x - f.x);
  const toward = foe.x > f.x ? 'right' : 'left';
  ai.think--;
  if (ai.think <= 0) {
    ai.think = 12 + Math.floor(Math.random() * 14);
    const r = Math.random();
    if (foe.state === 'punch' || foe.state === 'kick') ai.act = r < 0.45 ? 'block' : 'idle';
    else if (dist > 240) ai.act = r < 0.18 ? 'jumpIn' : 'approach';
    else if (dist > 110) ai.act = f.meter >= 100 && r < 0.6 ? 'special' : 'approach';
    else ai.act = r < 0.5 ? 'punch' : r < 0.85 ? 'kick' : 'block';
    ai.hold = 6 + Math.floor(Math.random() * 10);
  }
  ai.hold--;
  switch (ai.act) {
    case 'approach': inp[toward] = true; break;
    case 'jumpIn': inp[toward] = true; if (f.onGround) inp.jump = true; break;
    case 'block': inp.down = true; break;
    case 'punch': if (ai.hold > 4) inp.punch = true; break;
    case 'kick': if (ai.hold > 4) inp.kick = true; break;
    case 'special': if (ai.hold > 4) inp.special = true; break;
  }
  return inp;
}

// -------------------------------------------------------------------- combat
function bodyBox(f) {
  const h = (f.state === 'crouch' || f.state === 'block') ? 74 : 112;
  return { x: f.x - 22, y: f.y - h, w: 44, h };
}
function attackBox(f) {
  const m = MOVES[f.state];
  if (!m || f.stateT < m.startup || f.stateT >= m.startup + m.active) return null;
  const front = f.x + f.facing * 20;
  const x = f.facing > 0 ? front : front - m.reach;
  const y = f.state === 'punch' ? f.y - 96 : f.y - 62;
  return { x, y, w: m.reach, h: 26 };
}
function overlaps(a, b) { return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y; }

function spawnSparks(x, y, n, col) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, s = 1 + Math.random() * 3.4;
    G.sparks.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 1, life: 10 + Math.random() * 10, col });
  }
}

function applyHit(att, def, move, hitX, hitY) {
  const blocked = def.state === 'block' && def.onGround;
  const dmg = blocked ? Math.max(1, Math.round(move.dmg * 0.15)) : move.dmg;
  def.hp = Math.max(0, def.hp - dmg);
  def.flash = 6;
  def.vx = att.facing * move.push;
  att.meter = Math.min(100, att.meter + (blocked ? 4 : 9));
  def.meter = Math.min(100, def.meter + (blocked ? 3 : 6));
  G.hitStop = Math.max(G.hitStop, move.stop);
  G.shake = Math.max(G.shake, move.shake);
  spawnSparks(hitX, hitY, blocked ? 6 : 12, blocked ? '#9fd8ff' : '#ffd23f');
  if (!blocked) { def.state = 'hit'; def.stateT = 0; def.stunFor = move.stun; }
  else { def.stateT = 0; def.stunFor = 5; }
  if (def.hp <= 0) endRound(att, true);
}

function tryHit(att, def) {
  if (att.attackHit) return;
  const ab = attackBox(att);
  if (!ab) return;
  const db = bodyBox(def);
  if (overlaps(ab, db)) {
    att.attackHit = true;
    applyHit(att, def, MOVES[att.state], def.x, ab.y + 13);
  }
}

function updateFighter(f, foe, inp) {
  f.stateT++;
  if (f.flash > 0) f.flash--;
  const busy = ['punch', 'kick', 'special', 'hit', 'ko'].includes(f.state);

  if (f.state === 'ko') { f.vx *= 0.9; f.x += f.vx; return; }

  if (f.state === 'hit') {
    f.x += f.vx; f.vx *= 0.8;
    if (f.stateT >= (f.stunFor ?? 10)) { f.state = 'idle'; f.stateT = 0; }
  } else if (f.state === 'punch' || f.state === 'kick') {
    const m = MOVES[f.state];
    if (f.stateT >= m.startup + m.active + m.recovery) { f.state = 'idle'; f.stateT = 0; }
  } else if (f.state === 'special') {
    const m = MOVES.special;
    if (f.stateT === m.startup) {
      G.waves.push({ x: f.x + f.facing * 34, y: f.y - 84, vx: f.facing * 7, owner: f, life: 130 });
    }
    if (f.stateT >= m.startup + m.recovery) { f.state = 'idle'; f.stateT = 0; }
  } else if (!busy) {
    // face the opponent when free
    if (f.onGround) f.facing = foe.x >= f.x ? 1 : -1;
    if (inp.special && f.meter >= 100 && f.onGround) {
      f.meter = 0; f.state = 'special'; f.stateT = 0; f.attackHit = false;
    } else if (inp.punch) { f.state = 'punch'; f.stateT = 0; f.attackHit = false; }
    else if (inp.kick) { f.state = 'kick'; f.stateT = 0; f.attackHit = false; }
    else if (inp.down && f.onGround) { f.state = 'block'; f.stateT = 0; f.vx = 0; }
    else {
      if (f.state === 'block' || f.state === 'crouch') { f.state = 'idle'; f.stateT = 0; }
      const speed = 3.4;
      if (inp.left) { f.vx = -speed; if (f.onGround) f.state = 'walk'; }
      else if (inp.right) { f.vx = speed; if (f.onGround) f.state = 'walk'; }
      else { f.vx = 0; if (f.onGround && f.state === 'walk') f.state = 'idle'; }
      if (inp.jump && f.onGround) { f.vy = -13.5; f.onGround = false; f.state = 'jump'; }
    }
  }

  // physics
  f.x += f.vx;
  if (!f.onGround) {
    f.y += f.vy; f.vy += GRAV;
    if (f.y >= FLOOR) { f.y = FLOOR; f.vy = 0; f.onGround = true; if (f.state === 'jump') f.state = 'idle'; }
  }
  f.x = Math.max(34, Math.min(W - 34, f.x));

  // body separation
  const gap = 46;
  if (Math.abs(f.x - foe.x) < gap && Math.abs(f.y - foe.y) < 90) {
    const push = (gap - Math.abs(f.x - foe.x)) / 2;
    const dir = f.x < foe.x ? -1 : 1;
    f.x += dir * push; foe.x -= dir * push;
    f.x = Math.max(34, Math.min(W - 34, f.x));
    foe.x = Math.max(34, Math.min(W - 34, foe.x));
  }
}

function updateWaves() {
  for (const w of G.waves) {
    w.x += w.vx; w.life--;
    const def = w.owner === p1 ? p2 : p1;
    const box = { x: w.x - 16, y: w.y - 16, w: 32, h: 32 };
    if (def.state !== 'ko' && overlaps(box, bodyBox(def))) {
      applyHit(w.owner, def, MOVES.special, def.x, w.y);
      w.life = 0;
    }
  }
  G.waves = G.waves.filter((w) => w.life > 0 && w.x > -40 && w.x < W + 40);
}

// -------------------------------------------------------------------- update
function update() {
  G.frame++;
  G.screenT++;
  if (G.shake > 0) G.shake *= 0.85;

  if (G.screen === 'title') {
    if (pressed.has('Digit1') || pressed.has('Enter')) startMatch('cpu');
    else if (pressed.has('Digit2')) startMatch('versus');
    return;
  }
  if (G.screen === 'matchEnd') {
    if (pressed.has('Enter')) startMatch(G.mode);
    else if (pressed.has('Escape')) { G.screen = 'title'; G.screenT = 0; }
    return;
  }
  if (G.screen === 'intro') {
    if (G.screenT >= 95) { G.screen = 'fight'; G.screenT = 0; }
    return;
  }
  if (G.screen === 'ko' || G.screen === 'roundEnd') {
    // let the loser fall / the winner idle, then move on
    for (const f of fighters) updateFighter(f, f === p1 ? p2 : p1, { left: false, right: false, jump: false, down: false, punch: false, kick: false, special: false });
    if (G.screenT >= 150) {
      if (p1.wins >= 2 || p2.wins >= 2) { G.screen = 'matchEnd'; G.screenT = 0; }
      else { G.round++; startRound(); }
    }
    return;
  }

  // fight
  if (G.hitStop > 0) { G.hitStop--; return; }
  G.timer--;
  if (G.timer <= 0) {
    endRound(p1.hp === p2.hp ? null : (p1.hp > p2.hp ? p1 : p2), false);
    return;
  }
  const i1 = humanInput(p1);
  const i2 = p2.cpu ? cpuInput(p2, p1) : humanInput(p2);
  updateFighter(p1, p2, i1);
  updateFighter(p2, p1, i2);
  tryHit(p1, p2);
  if (G.screen === 'fight') tryHit(p2, p1);
  updateWaves();
  for (const s of G.sparks) { s.x += s.vx; s.y += s.vy; s.vy += 0.25; s.life--; }
  G.sparks = G.sparks.filter((s) => s.life > 0);
}

// -------------------------------------------------------------------- render
function drawBackground() {
  const sky = ctx.createLinearGradient(0, 0, 0, FLOOR);
  sky.addColorStop(0, '#241b4d');
  sky.addColorStop(0.55, '#6b2f5e');
  sky.addColorStop(1, '#e07a3f');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, FLOOR);
  // low sun
  ctx.fillStyle = '#ffb347';
  ctx.beginPath(); ctx.arc(W * 0.72, FLOOR - 120, 44, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(255,179,71,.25)';
  ctx.beginPath(); ctx.arc(W * 0.72, FLOOR - 120, 66, 0, Math.PI * 2); ctx.fill();
  // skyline layers
  for (const layer of skyline) {
    ctx.fillStyle = layer.col;
    for (const b of layer.blocks) ctx.fillRect(b.x, b.base - b.h, b.w, b.h);
    ctx.fillStyle = '#ffd98a';
    for (const b of layer.blocks) for (const [wx, wy, a] of b.wins) {
      ctx.globalAlpha = a; ctx.fillRect(wx, wy, 5, 7);
    }
    ctx.globalAlpha = 1;
  }
  // rooftop
  ctx.fillStyle = '#3a3350';
  ctx.fillRect(0, FLOOR, W, H - FLOOR);
  ctx.fillStyle = '#4a4266';
  ctx.fillRect(0, FLOOR, W, 8);
  ctx.fillStyle = 'rgba(255,255,255,.06)';
  for (let x = 24; x < W; x += 90) ctx.fillRect(x, FLOOR + 26, 60, 4);
  // rooftop props: water tank + antenna + vents
  ctx.fillStyle = '#241d3d';
  ctx.fillRect(52, FLOOR - 66, 64, 66);
  ctx.beginPath(); ctx.moveTo(46, FLOOR - 66); ctx.lineTo(84, FLOOR - 92); ctx.lineTo(122, FLOOR - 66); ctx.closePath(); ctx.fill();
  ctx.fillRect(856, FLOOR - 118, 4, 118);
  ctx.fillRect(838, FLOOR - 104, 40, 3); ctx.fillRect(844, FLOOR - 92, 28, 3);
  ctx.fillRect(196, FLOOR - 22, 34, 22); ctx.fillRect(726, FLOOR - 18, 28, 18);
  // string of bulbs across the roof edge
  ctx.strokeStyle = 'rgba(20,14,40,.8)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(0, FLOOR - 6); ctx.quadraticCurveTo(W / 2, FLOOR + 14, W, FLOOR - 6); ctx.stroke();
  ctx.fillStyle = '#ffdf8a';
  for (let i = 0; i <= 24; i++) {
    const t = i / 24;
    const bx = t * W, by = (1 - t) * (1 - t) * (FLOOR - 6) + 2 * (1 - t) * t * (FLOOR + 14) + t * t * (FLOOR - 6);
    ctx.beginPath(); ctx.arc(bx, by + 4, 3, 0, Math.PI * 2); ctx.fill();
  }
}

function drawFighter(f) {
  const d = f.facing;
  const crouch = f.state === 'block' || f.state === 'crouch';
  const ko = f.state === 'ko';
  const bob = f.state === 'idle' ? Math.sin(G.frame * 0.12 + (f === p1 ? 0 : 2)) * 2 : 0;
  const hipY = f.y - (crouch ? 40 : 56) + bob;
  const shoY = hipY - (crouch ? 26 : 36);
  const headY = shoY - 16;
  ctx.lineCap = 'round';

  if (ko) {
    // lying flat
    ctx.strokeStyle = f.suit; ctx.lineWidth = 13;
    ctx.beginPath(); ctx.moveTo(f.x - d * 44, f.y - 8); ctx.lineTo(f.x + d * 6, f.y - 10); ctx.stroke();
    ctx.strokeStyle = f.skin; ctx.lineWidth = 9;
    ctx.beginPath(); ctx.moveTo(f.x + d * 4, f.y - 10); ctx.lineTo(f.x + d * 26, f.y - 16); ctx.stroke();
    ctx.fillStyle = f.skin;
    ctx.beginPath(); ctx.arc(f.x + d * 38, f.y - 12, 11, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = f.trim;
    ctx.fillRect(f.x + d * 38 - 11, f.y - 17, 22, 5);
    return;
  }

  // legs
  ctx.strokeStyle = f.suit; ctx.lineWidth = 11;
  const walkPhase = f.state === 'walk' ? Math.sin(G.frame * 0.35) * 12 : 0;
  const kicking = f.state === 'kick' && f.stateT >= MOVES.kick.startup - 2 && f.stateT < MOVES.kick.startup + MOVES.kick.active + 3;
  if (kicking) {
    ctx.beginPath(); ctx.moveTo(f.x, hipY); ctx.lineTo(f.x - d * 8, f.y); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(f.x, hipY); ctx.lineTo(f.x + d * 62, hipY - 6); ctx.stroke();
    ctx.fillStyle = f.trim;
    ctx.beginPath(); ctx.arc(f.x + d * 66, hipY - 6, 7, 0, Math.PI * 2); ctx.fill();
  } else if (!f.onGround) {
    ctx.beginPath(); ctx.moveTo(f.x, hipY); ctx.lineTo(f.x - d * 16, f.y - 22); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(f.x, hipY); ctx.lineTo(f.x + d * 20, f.y - 30); ctx.stroke();
  } else if (crouch) {
    ctx.beginPath(); ctx.moveTo(f.x, hipY); ctx.lineTo(f.x - d * 20, f.y); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(f.x, hipY); ctx.lineTo(f.x + d * 18, f.y); ctx.stroke();
  } else {
    ctx.beginPath(); ctx.moveTo(f.x, hipY); ctx.lineTo(f.x - d * 12 + walkPhase, f.y); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(f.x, hipY); ctx.lineTo(f.x + d * 12 - walkPhase, f.y); ctx.stroke();
  }

  // torso
  ctx.strokeStyle = f.flash > 0 ? '#ffffff' : f.suit; ctx.lineWidth = 15;
  const lean = f.state === 'hit' ? -d * 8 : f.state === 'punch' ? d * 5 : 0;
  ctx.beginPath(); ctx.moveTo(f.x, hipY); ctx.lineTo(f.x + lean, shoY); ctx.stroke();
  // belt
  ctx.strokeStyle = f.trim; ctx.lineWidth = 5;
  ctx.beginPath(); ctx.moveTo(f.x - 8, hipY + 2); ctx.lineTo(f.x + 8, hipY + 2); ctx.stroke();

  // arms
  ctx.strokeStyle = f.flash > 0 ? '#ffffff' : f.skin; ctx.lineWidth = 9;
  const sx = f.x + lean, sy = shoY + 4;
  if (f.state === 'punch' && f.stateT >= MOVES.punch.startup - 1 && f.stateT < MOVES.punch.startup + MOVES.punch.active + 2) {
    ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx + d * 48, sy + 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx - d * 10, sy + 16); ctx.stroke();
    ctx.fillStyle = f.trim;
    ctx.beginPath(); ctx.arc(sx + d * 52, sy + 2, 7, 0, Math.PI * 2); ctx.fill();
  } else if (f.state === 'special') {
    ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx + d * 30, sy + 8); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx + d * 30, sy + 18); ctx.stroke();
    const glow = 10 + Math.sin(G.frame * 0.6) * 3;
    ctx.fillStyle = 'rgba(127,231,255,.85)';
    ctx.beginPath(); ctx.arc(sx + d * 36, sy + 13, glow, 0, Math.PI * 2); ctx.fill();
  } else if (f.state === 'block') {
    ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx + d * 18, sy - 8); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx + d * 18, sy + 14); ctx.stroke();
  } else if (f.state === 'hit') {
    ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx - d * 18, sy - 10); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx - d * 6, sy + 18); ctx.stroke();
  } else {
    const swing = f.state === 'walk' ? Math.sin(G.frame * 0.35) * 6 : 0;
    ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx + d * 16, sy + 12 + swing); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx - d * 8, sy + 16 - swing); ctx.stroke();
  }

  // head + headband
  ctx.fillStyle = f.flash > 0 ? '#ffffff' : f.skin;
  ctx.beginPath(); ctx.arc(f.x + lean + d * 2, headY, 12, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = f.hair;
  ctx.beginPath(); ctx.arc(f.x + lean + d * 2, headY - 3, 12, Math.PI, Math.PI * 2); ctx.fill();
  ctx.fillStyle = f.trim;
  ctx.fillRect(f.x + lean + d * 2 - 12, headY - 5, 24, 5);
  ctx.fillRect(f.x + lean + d * 2 - d * 12 - (d > 0 ? 8 : 0), headY - 3, 8, 12); // headband tail
}

function drawWaves() {
  for (const w of G.waves) {
    const g = ctx.createRadialGradient(w.x, w.y, 2, w.x, w.y, 20);
    g.addColorStop(0, 'rgba(255,255,255,.95)');
    g.addColorStop(0.4, 'rgba(127,231,255,.8)');
    g.addColorStop(1, 'rgba(60,120,255,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(w.x, w.y, 20, 0, Math.PI * 2); ctx.fill();
  }
}

function drawSparks() {
  for (const s of G.sparks) {
    ctx.globalAlpha = Math.min(1, s.life / 10);
    ctx.fillStyle = s.col;
    ctx.fillRect(s.x - 2, s.y - 2, 4, 4);
  }
  ctx.globalAlpha = 1;
}

function healthBar(x, y, w, frac, flip, col) {
  ctx.fillStyle = 'rgba(10,6,24,.75)';
  ctx.fillRect(x - 3, y - 3, w + 6, 22);
  ctx.fillStyle = '#5a1626';
  ctx.fillRect(x, y, w, 16);
  ctx.fillStyle = col;
  const fw = Math.max(0, w * frac);
  ctx.fillRect(flip ? x + w - fw : x, y, fw, 16);
  ctx.fillStyle = 'rgba(255,255,255,.25)';
  ctx.fillRect(flip ? x + w - fw : x, y, fw, 5);
}

function meterBar(x, y, w, frac, flip, full) {
  ctx.fillStyle = 'rgba(10,6,24,.75)';
  ctx.fillRect(x - 2, y - 2, w + 4, 12);
  ctx.fillStyle = full && (G.frame % 20 < 10) ? '#bffbff' : '#39c2d7';
  const fw = w * frac;
  ctx.fillRect(flip ? x + w - fw : x, y, fw, 8);
}

function drawHUD() {
  healthBar(28, 26, 380, p1.hp / 100, false, '#ffd23f');
  healthBar(W - 28 - 380, 26, 380, p2.hp / 100, true, '#ffd23f');
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 17px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(p1.name, 30, 66);
  ctx.textAlign = 'right';
  ctx.fillText(p2.name + (p2.cpu ? ' (CPU)' : ''), W - 30, 66);
  // round pips
  for (let i = 0; i < 2; i++) {
    ctx.fillStyle = i < p1.wins ? '#ffd23f' : 'rgba(255,255,255,.25)';
    ctx.beginPath(); ctx.arc(38 + i * 20, 80, 6, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = i < p2.wins ? '#ffd23f' : 'rgba(255,255,255,.25)';
    ctx.beginPath(); ctx.arc(W - 38 - i * 20, 80, 6, 0, Math.PI * 2); ctx.fill();
  }
  // timer
  ctx.fillStyle = 'rgba(10,6,24,.8)';
  ctx.fillRect(W / 2 - 34, 18, 68, 40);
  ctx.fillStyle = G.timer < 600 ? '#ff5d5d' : '#fff';
  ctx.font = 'bold 26px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(String(Math.max(0, Math.ceil(G.timer / 60))), W / 2, 48);
  // meters
  meterBar(28, H - 26, 300, p1.meter / 100, false, p1.meter >= 100);
  meterBar(W - 28 - 300, H - 26, 300, p2.meter / 100, true, p2.meter >= 100);
  ctx.font = 'bold 11px system-ui, sans-serif';
  ctx.fillStyle = 'rgba(255,255,255,.8)';
  ctx.textAlign = 'left'; ctx.fillText('SPECIAL', 30, H - 32);
  ctx.textAlign = 'right'; ctx.fillText('SPECIAL', W - 30, H - 32);
}

function centerText(txt, y, size, col, font = 'system-ui, sans-serif') {
  ctx.fillStyle = col;
  ctx.font = `bold ${size}px ${font}`;
  ctx.textAlign = 'center';
  ctx.fillText(txt, W / 2, y);
}

function drawTitle() {
  ctx.fillStyle = 'rgba(12,8,28,.45)';
  ctx.fillRect(0, 0, W, H);
  centerText('ROOFTOP', 150, 76, '#ffd23f');
  centerText('RUMBLE', 224, 76, '#ff7a45');
  centerText('Two fighters. One rooftop. Best of three.', 262, 19, '#e8e2ff');
  // mode boxes
  const box = (x, label, sub, sel) => {
    ctx.fillStyle = sel ? 'rgba(255,210,63,.92)' : 'rgba(20,14,44,.85)';
    ctx.fillRect(x, 330, 170, 48);
    ctx.strokeStyle = '#ffd23f'; ctx.lineWidth = 2;
    ctx.strokeRect(x, 330, 170, 48);
    ctx.fillStyle = sel ? '#241b4d' : '#ffd23f';
    ctx.font = 'bold 19px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(label, x + 85, 360);
    ctx.font = '12px system-ui, sans-serif';
    ctx.fillStyle = sel ? '#241b4d' : 'rgba(232,226,255,.8)';
    ctx.fillText(sub, x + 85, 394);
  };
  box(300, 'VS CPU', 'press 1 or ENTER', G.mode === 'cpu');
  box(490, '2 PLAYERS', 'press 2', G.mode === 'versus');
  ctx.font = '15px system-ui, sans-serif';
  ctx.fillStyle = 'rgba(232,226,255,.9)';
  ctx.textAlign = 'center';
  ctx.fillText('P1: A/D move · W jump · S block · F punch · G kick · H special', W / 2, 436);
  ctx.fillText('P2: ←/→ move · ↑ jump · ↓ block · , punch · . kick · / special', W / 2, 462);
  ctx.fillText('Fill the meter, then unleash the energy wave.', W / 2, 492);
}

function drawBanner() {
  if (G.screen === 'intro') {
    if (G.screenT < 60) centerText(`ROUND ${G.round}`, 250, 54, '#fff');
    else centerText('FIGHT!', 250, 64, '#ffd23f');
  } else if (G.screen === 'ko') {
    centerText('K.O.!', 250, 84, '#ff5d5d');
  } else if (G.screen === 'roundEnd') {
    centerText(G.winner ? `${G.winner.name} TAKES THE ROUND` : 'DRAW', 250, 40, '#fff');
  }
}

function drawMatchEnd() {
  ctx.fillStyle = 'rgba(12,8,28,.55)';
  ctx.fillRect(0, 0, W, H);
  const w = p1.wins >= 2 ? p1 : p2;
  centerText(`${w.name} WINS!`, 210, 64, '#ffd23f');
  centerText(`Final score ${p1.wins} — ${p2.wins}`, 256, 22, '#e8e2ff');
  centerText('ENTER — rematch      ESC — title screen', 320, 18, 'rgba(232,226,255,.9)');
}

function render() {
  ctx.save();
  if (G.shake > 0.3) ctx.translate((Math.random() - 0.5) * G.shake, (Math.random() - 0.5) * G.shake);
  drawBackground();
  drawWaves();
  drawFighter(p1);
  drawFighter(p2);
  drawSparks();
  ctx.restore();
  if (G.screen !== 'title') drawHUD();
  if (G.screen === 'title') drawTitle();
  else if (G.screen === 'matchEnd') drawMatchEnd();
  else drawBanner();
}

// ------------------------------------------------------- screenshot stills
function setupShot() {
  if (SHOT === 'start') {
    G.screen = 'title'; G.mode = 'cpu';
    p1.x = 300; p2.x = 660;
  } else if (SHOT === 'play') {
    G.screen = 'fight'; G.mode = 'versus'; p2.cpu = false;
    p1.x = 392; p1.facing = 1; p1.state = 'punch'; p1.stateT = MOVES.punch.startup + 1;
    p1.hp = 72; p1.meter = 64; p1.wins = 1;
    p2.x = 496; p2.facing = -1; p2.state = 'hit'; p2.stateT = 2; p2.flash = 5;
    p2.hp = 54; p2.meter = 38; p2.wins = 0;
    G.timer = 63 * 60; G.round = 2; G.frame = 40;
    for (let i = 0; i < 10; i++) G.sparks.push({ x: 470 + (i % 5) * 6 - 12, y: 372 + Math.floor(i / 5) * 10 - 5, vx: 0, vy: 0, life: 12, col: '#ffd23f' });
  } else if (SHOT === 'end') {
    G.screen = 'matchEnd'; G.mode = 'versus'; p2.cpu = false;
    p1.x = 420; p1.facing = 1; p1.state = 'idle'; p1.wins = 2; p1.hp = 38; p1.meter = 22;
    p2.x = 560; p2.facing = -1; p2.state = 'ko'; p2.wins = 1; p2.hp = 0; p2.meter = 47;
    G.timer = 41 * 60; G.round = 3; G.frame = 90;
  }
}

// -------------------------------------------------------------------- main loop
let last = 0, acc = 0;
function loop(ts) {
  requestAnimationFrame(loop);
  if (SHOT) { render(); return; }
  const dt = Math.min(100, ts - last); last = ts;
  acc += dt * G.slowmo;
  const step = 1000 / 60;
  while (acc >= step) { update(); acc -= step; pressed.clear(); }
  render();
}

if (SHOT) setupShot();
requestAnimationFrame(loop);
