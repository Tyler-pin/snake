'use strict';

const CONFIG = Object.freeze({
  grid: 20,
  difficulties: Object.freeze({
    facile: { label: 'Facile', startMs: 190, minMs: 90, accel: 2 },
    normal: { label: 'Normal', startMs: 150, minMs: 65, accel: 3 },
    expert: { label: 'Expert', startMs: 110, minMs: 50, accel: 4 }
  }),
  maxQueuedTurns: 2,
  pointsPerFood: 10
});

const STATE = Object.freeze({ READY: 'ready', RUNNING: 'running', PAUSED: 'paused', OVER: 'over' });
const DIRS = Object.freeze({
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 }
});

const canvas = document.getElementById('board');
const ctx = canvas.getContext('2d');
const scoreEl = document.getElementById('score');
const bestEl = document.getElementById('best');
const overlay = document.getElementById('overlay');
const overlayTitle = document.getElementById('overlay-title');
const overlayText = document.getElementById('overlay-text');
const btnPlay = document.getElementById('btn-play');
const difficultySel = document.getElementById('difficulty');
const soundBtn = document.getElementById('btn-sound');
const dpad = document.getElementById('dpad');

const storage = {
  key(difficulty) { return `snake-best-${difficulty}`; },
  loadBest(difficulty) {
    const raw = localStorage.getItem(this.key(difficulty));
    const n = Number(raw);
    return Number.isFinite(n) && n >= 0 ? n : 0;
  },
  saveBest(difficulty, score) {
    try { localStorage.setItem(this.key(difficulty), String(score)); } catch { /* quota */ }
  }
};

const sound = (() => {
  let audioCtx = null;
  let muted = localStorage.getItem('snake-muted') === '1';

  function ensure() {
    if (!audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) audioCtx = new Ctx();
    }
    if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
    return audioCtx;
  }

  function beep(freq, duration, type = 'square', gain = 0.04) {
    if (muted) return;
    const ac = ensure();
    if (!ac) return;
    const osc = ac.createOscillator();
    const vol = ac.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    vol.gain.setValueAtTime(gain, ac.currentTime);
    vol.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + duration);
    osc.connect(vol).connect(ac.destination);
    osc.start();
    osc.stop(ac.currentTime + duration);
  }

  return {
    eat() { beep(660, 0.08, 'square'); },
    over() { beep(180, 0.35, 'sawtooth', 0.05); },
    turn() { beep(330, 0.03, 'triangle', 0.02); },
    get muted() { return muted; },
    toggle() {
      muted = !muted;
      localStorage.setItem('snake-muted', muted ? '1' : '0');
      return muted;
    }
  };
})();

class Game {
  constructor() {
    this.state = STATE.READY;
    this.snake = [];
    this.prevSnake = [];
    this.progress = 1;
    this.dir = DIRS.right;
    this.turnQueue = [];
    this.food = { x: 0, y: 0 };
    this.score = 0;
    this.tickMs = 0;
    this.difficulty = 'normal';
    this.best = 0;
    this.accumulator = 0;
    this.lastTime = 0;
    this.rafId = null;
    this.particles = [];
  }

  setDifficulty(name) {
    this.difficulty = CONFIG.difficulties[name] ? name : 'normal';
    this.best = storage.loadBest(this.difficulty);
    bestEl.textContent = this.best;
  }

  reset() {
    const preset = CONFIG.difficulties[this.difficulty];
    const midY = Math.floor(CONFIG.grid / 2);
    this.snake = [
      { x: 8, y: midY },
      { x: 7, y: midY },
      { x: 6, y: midY }
    ];
    this.prevSnake = this.snake.map(s => ({ ...s }));
    this.progress = 1;
    this.particles = [];
    this.dir = DIRS.right;
    this.turnQueue = [];
    this.score = 0;
    this.tickMs = preset.startMs;
    this.accumulator = 0;
    this.food = this.spawnFood();
    scoreEl.textContent = '0';
  }

  spawnFood() {
    const free = [];
    const occupied = new Set(this.snake.map(s => `${s.x},${s.y}`));
    for (let y = 0; y < CONFIG.grid; y++) {
      for (let x = 0; x < CONFIG.grid; x++) {
        if (!occupied.has(`${x},${y}`)) free.push({ x, y });
      }
    }
    return free.length ? free[Math.floor(Math.random() * free.length)] : null;
  }

  queueTurn(dir) {
    if (this.state === STATE.READY || this.state === STATE.OVER) { this.start(); return; }
    const lastDir = this.turnQueue.length ? this.turnQueue[this.turnQueue.length - 1] : this.dir;
    if (dir.x === lastDir.x && dir.y === lastDir.y) return;
    if (dir.x === -lastDir.x && dir.y === -lastDir.y) return;
    if (this.turnQueue.length >= CONFIG.maxQueuedTurns) return;
    this.turnQueue.push(dir);
    sound.turn();
  }

  start() {
    this.reset();
    this.state = STATE.RUNNING;
    hideOverlay();
    this.lastTime = performance.now();
    if (this.rafId === null) this.rafId = requestAnimationFrame(loop);
  }

  togglePause() {
    if (this.state === STATE.RUNNING) {
      this.state = STATE.PAUSED;
      showOverlay('Pause', 'Espace ou bouton pour reprendre', 'Reprendre');
    } else if (this.state === STATE.PAUSED) {
      this.state = STATE.RUNNING;
      this.lastTime = performance.now();
      hideOverlay();
    }
  }

  step() {
    if (this.turnQueue.length) this.dir = this.turnQueue.shift();
    const head = this.snake[0];
    const next = { x: head.x + this.dir.x, y: head.y + this.dir.y };

    if (this.isFatal(next)) {
      this.progress = 1;
      this.gameOver();
      return;
    }

    this.prevSnake = this.snake.map(s => ({ ...s }));
    this.snake.unshift(next);
    this.progress = 0;
    const ate = this.food && next.x === this.food.x && next.y === this.food.y;

    if (ate) {
      this.addScore();
      const preset = CONFIG.difficulties[this.difficulty];
      this.tickMs = Math.max(preset.minMs, this.tickMs - preset.accel);
      const cell = canvas.width / CONFIG.grid;
      spawnParticles((next.x + 0.5) * cell, (next.y + 0.5) * cell, cell);
      this.food = this.spawnFood();
      sound.eat();
    } else {
      this.snake.pop();
    }
  }

  isFatal(cell) {
    if (cell.x < 0 || cell.x >= CONFIG.grid || cell.y < 0 || cell.y >= CONFIG.grid) return true;
    const willEat = this.food && cell.x === this.food.x && cell.y === this.food.y;
    const bodyEnd = willEat ? this.snake.length : this.snake.length - 1;
    for (let i = 0; i < bodyEnd; i++) {
      if (this.snake[i].x === cell.x && this.snake[i].y === cell.y) return true;
    }
    return false;
  }

  addScore() {
    this.score += CONFIG.pointsPerFood;
    scoreEl.textContent = this.score;
    if (this.score > this.best) {
      this.best = this.score;
      bestEl.textContent = this.best;
      storage.saveBest(this.difficulty, this.best);
    }
  }

  gameOver() {
    this.state = STATE.OVER;
    sound.over();
    const isRecord = this.score >= this.best && this.score > 0;
    showOverlay(
      'Perdu !',
      `Score : ${this.score}` + (isRecord ? ' — nouveau record !' : ''),
      'Rejouer'
    );
  }
}

const game = new Game();

function loop(t) {
  game.rafId = requestAnimationFrame(loop);
  const dt = Math.min(t - game.lastTime, 250);
  if (game.state === STATE.RUNNING) {
    game.accumulator += dt;
    while (game.accumulator >= game.tickMs && game.state === STATE.RUNNING) {
      game.accumulator -= game.tickMs;
      game.step();
    }
    if (game.state === STATE.RUNNING) {
      game.progress = Math.min(game.accumulator / game.tickMs, 1);
    }
  }
  game.lastTime = t;
  updateParticles(dt / 1000);
  drawScene(t);
}

function lerp(a, b, u) { return a + (b - a) * u; }

function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }

function catmullRom(a, b, c, d, u) {
  return b + 0.5 * u * (c - a + u * (2 * a - 5 * b + 4 * c - d + u * (3 * (b - c) + d - a)));
}

function interpolatedPoints(g, cell) {
  const pts = [];
  const prevLen = g.prevSnake.length;
  for (let i = 0; i < g.snake.length; i++) {
    const prev = g.prevSnake[Math.min(i, prevLen - 1)] || g.snake[i];
    const cur = g.snake[i];
    pts.push({
      x: (lerp(prev.x, cur.x, g.progress) + 0.5) * cell,
      y: (lerp(prev.y, cur.y, g.progress) + 0.5) * cell
    });
  }
  return pts;
}

function sampleSpline(pts, stepPx) {
  if (pts.length < 2) return pts.slice();
  const P = [pts[0], ...pts, pts[pts.length - 1]];
  const out = [];
  for (let i = 1; i < P.length - 2; i++) {
    const p0 = P[i - 1], p1 = P[i], p2 = P[i + 1], p3 = P[i + 2];
    const segLen = Math.hypot(p2.x - p1.x, p2.y - p1.y);
    const n = Math.max(2, Math.ceil(segLen / stepPx));
    for (let j = 0; j < n; j++) {
      const u = j / n;
      out.push({
        x: catmullRom(p0.x, p1.x, p2.x, p3.x, u),
        y: catmullRom(p0.y, p1.y, p2.y, p3.y, u)
      });
    }
  }
  out.push({ x: pts[pts.length - 1].x, y: pts[pts.length - 1].y });
  return out;
}

function applySlither(samples, t, cell) {
  const n = samples.length;
  for (let i = 0; i < n; i++) {
    const s = i / n;
    const envelope = Math.sin(s * Math.PI);
    const wave = Math.sin(s * 16 - t * 0.006) * cell * 0.035 * envelope;
    const prev = samples[Math.max(0, i - 1)];
    const next = samples[Math.min(n - 1, i + 1)];
    const tx = next.x - prev.x, ty = next.y - prev.y;
    const len = Math.hypot(tx, ty) || 1;
    samples[i].x += (-ty / len) * wave;
    samples[i].y += (tx / len) * wave;
  }
}

function bodyWidth(i, n, cell) {
  const s = i / Math.max(1, n - 1);
  const base = cell * 0.30;
  const taper = s > 0.72 ? 1 - 0.75 * ((s - 0.72) / 0.28) : 1;
  return Math.max(cell * 0.06, base * taper);
}

function tubePath(samples, widthFn, dx, dy) {
  const path = new Path2D();
  const n = samples.length;
  const left = [];
  const right = [];
  for (let i = 0; i < n; i++) {
    const prev = samples[Math.max(0, i - 1)];
    const next = samples[Math.min(n - 1, i + 1)];
    const tx = next.x - prev.x, ty = next.y - prev.y;
    const len = Math.hypot(tx, ty) || 1;
    const nx = -ty / len, ny = tx / len;
    const w = widthFn(i, n) / 2;
    left.push([samples[i].x + nx * w + dx, samples[i].y + ny * w + dy]);
    right.push([samples[i].x - nx * w + dx, samples[i].y - ny * w + dy]);
  }
  path.moveTo(left[0][0], left[0][1]);
  for (let i = 1; i < n; i++) path.lineTo(left[i][0], left[i][1]);
  for (let i = n - 1; i >= 0; i--) path.lineTo(right[i][0], right[i][1]);
  path.closePath();
  return path;
}

function offsetStroke(samples, widthFn, dx, dy, color) {
  ctx.beginPath();
  ctx.moveTo(samples[0].x + dx, samples[0].y + dy);
  for (let i = 1; i < samples.length; i++) ctx.lineTo(samples[i].x + dx, samples[i].y + dy);
  ctx.lineWidth = widthFn;
  ctx.strokeStyle = color;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.stroke();
}

let bgCanvas = null;

function buildBackground(size) {
  const off = document.createElement('canvas');
  off.width = size;
  off.height = size;
  const c = off.getContext('2d');

  const base = c.createLinearGradient(0, 0, size * 0.3, size);
  base.addColorStop(0, '#79ad4a');
  base.addColorStop(0.5, '#5f9138');
  base.addColorStop(1, '#48752b');
  c.fillStyle = base;
  c.fillRect(0, 0, size, size);

  for (let i = 0; i < 14; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const r = size * (0.08 + Math.random() * 0.18);
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    const dark = Math.random() > 0.5;
    g.addColorStop(0, dark ? 'rgba(38,70,20,0.10)' : 'rgba(190,225,120,0.10)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = g;
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fill();
  }

  const bladeCount = Math.round(size * 0.9);
  for (let i = 0; i < bladeCount; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const len = 3 + Math.random() * 7 * (size / 960);
    const angle = -Math.PI / 2 + (Math.random() - 0.5) * 0.9;
    const shade = Math.random();
    c.strokeStyle = shade < 0.4
      ? 'rgba(30,60,15,0.35)'
      : shade < 0.75 ? 'rgba(120,170,70,0.30)' : 'rgba(200,235,130,0.28)';
    c.lineWidth = 1 + Math.random();
    c.beginPath();
    c.moveTo(x, y);
    c.quadraticCurveTo(
      x + Math.cos(angle) * len * 0.5 + (Math.random() - 0.5) * 3,
      y + Math.sin(angle) * len * 0.5,
      x + Math.cos(angle) * len,
      y + Math.sin(angle) * len
    );
    c.stroke();
  }

  const light = c.createRadialGradient(size * 0.2, size * 0.1, 0, size * 0.2, size * 0.1, size * 1.1);
  light.addColorStop(0, 'rgba(255,255,220,0.14)');
  light.addColorStop(0.5, 'rgba(255,255,220,0.03)');
  light.addColorStop(1, 'rgba(0,0,0,0)');
  c.fillStyle = light;
  c.fillRect(0, 0, size, size);

  const vignette = c.createRadialGradient(size / 2, size / 2, size * 0.45, size / 2, size / 2, size * 0.75);
  vignette.addColorStop(0, 'rgba(0,0,0,0)');
  vignette.addColorStop(1, 'rgba(10,25,5,0.35)');
  c.fillStyle = vignette;
  c.fillRect(0, 0, size, size);

  return off;
}

function drawApple(g, cell) {
  if (!g.food) return;
  const cx = (g.food.x + 0.5) * cell;
  const cy = (g.food.y + 0.5) * cell;

  ctx.fillStyle = 'rgba(8,22,4,0.20)';
  ctx.beginPath();
  ctx.ellipse(cx + cell * 0.22, cy + cell * 0.30, cell * 0.42, cell * 0.20, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(8,22,4,0.32)';
  ctx.beginPath();
  ctx.ellipse(cx + cell * 0.14, cy + cell * 0.26, cell * 0.30, cell * 0.13, 0, 0, Math.PI * 2);
  ctx.fill();

  const body = ctx.createRadialGradient(
    cx - cell * 0.14, cy - cell * 0.16, cell * 0.04,
    cx, cy, cell * 0.44
  );
  body.addColorStop(0, '#ffab8f');
  body.addColorStop(0.35, '#ef5a38');
  body.addColorStop(0.7, '#c22818');
  body.addColorStop(1, '#7c130a');
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.arc(cx, cy, cell * 0.36, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = 'rgba(60,10,5,0.45)';
  ctx.lineWidth = cell * 0.03;
  ctx.beginPath();
  ctx.arc(cx, cy - cell * 0.28, cell * 0.10, Math.PI * 1.1, Math.PI * 1.9);
  ctx.stroke();

  ctx.strokeStyle = '#6b4423';
  ctx.lineWidth = cell * 0.07;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx, cy - cell * 0.30);
  ctx.quadraticCurveTo(cx + cell * 0.02, cy - cell * 0.44, cx + cell * 0.09, cy - cell * 0.50);
  ctx.stroke();

  ctx.save();
  ctx.translate(cx + cell * 0.20, cy - cell * 0.42);
  ctx.rotate(-0.55);
  const leaf = ctx.createLinearGradient(-cell * 0.16, 0, cell * 0.16, 0);
  leaf.addColorStop(0, '#8ec558');
  leaf.addColorStop(1, '#3f7d2c');
  ctx.fillStyle = leaf;
  ctx.beginPath();
  ctx.ellipse(0, 0, cell * 0.17, cell * 0.07, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(30,60,15,0.5)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(-cell * 0.14, 0);
  ctx.lineTo(cell * 0.14, 0);
  ctx.stroke();
  ctx.restore();

  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.beginPath();
  ctx.ellipse(cx - cell * 0.13, cy - cell * 0.14, cell * 0.075, cell * 0.045, -0.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.45)';
  ctx.beginPath();
  ctx.arc(cx - cell * 0.02, cy - cell * 0.22, cell * 0.025, 0, Math.PI * 2);
  ctx.fill();
}

function drawSnake(g, t, cell) {
  const pts = interpolatedPoints(g, cell);
  if (pts.length < 2) return;
  const samples = sampleSpline(pts, Math.max(2, cell * 0.22));
  if (samples.length < 2) return;
  applySlither(samples, t, cell);

  const n = samples.length;
  const widthFn = (i) => bodyWidth(i, n, cell);

  fillTube(samples, (i) => widthFn(i) + cell * 0.10, cell * 0.16, cell * 0.30, 'rgba(8,22,4,0.18)');
  fillTube(samples, (i) => widthFn(i) + cell * 0.04, cell * 0.10, cell * 0.20, 'rgba(8,22,4,0.35)');

  fillTube(samples, (i) => widthFn(i) + cell * 0.045, 0, 0, '#1c3a12');

  const baseGrad = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
  baseGrad.addColorStop(0, '#71a63f');
  baseGrad.addColorStop(0.5, '#4f8a2c');
  baseGrad.addColorStop(1, '#3a6b20');
  fillTube(samples, widthFn, 0, 0, baseGrad);

  const bodyPath = tubePath(samples, widthFn, 0, 0);
  ctx.save();
  ctx.clip(bodyPath);

  offsetStroke(samples, cell * 0.34, -cell * 0.09, -cell * 0.15, 'rgba(206,236,140,0.40)');
  offsetStroke(samples, cell * 0.12, -cell * 0.13, -cell * 0.19, 'rgba(255,255,235,0.30)');
  offsetStroke(samples, cell * 0.22, cell * 0.07, cell * 0.13, 'rgba(20,45,12,0.30)');

  ctx.strokeStyle = 'rgba(18,42,10,0.22)';
  for (let i = 2; i < n - 4; i += 3) {
    const w = widthFn(i, n);
    const prev = samples[i - 1], next = samples[i + 1];
    const ang = Math.atan2(next.y - prev.y, next.x - prev.x);
    ctx.lineWidth = Math.max(1, w * 0.10);
    ctx.beginPath();
    ctx.arc(samples[i].x, samples[i].y, w * 0.55, ang + 0.5, ang + Math.PI - 0.5);
    ctx.stroke();
  }
  ctx.restore();

  drawHead(g, samples, t, cell);
}

function fillTube(samples, widthFn, dx, dy, style) {
  ctx.fillStyle = style;
  ctx.fill(tubePath(samples, widthFn, dx, dy));
}

function drawHead(g, samples, t, cell) {
  const head = samples[0];
  const ahead = samples[Math.min(6, samples.length - 1)];
  const ang = Math.atan2(head.y - ahead.y, head.x - ahead.x);

  ctx.save();
  ctx.translate(head.x, head.y);
  ctx.rotate(ang);

  const headLen = cell * 0.56;
  const headWid = cell * 0.40;

  ctx.fillStyle = 'rgba(8,22,4,0.30)';
  ctx.beginPath();
  ctx.ellipse(cell * 0.10, cell * 0.22, headLen * 0.9, headWid * 0.85, 0, 0, Math.PI * 2);
  ctx.fill();

  const grad = ctx.createRadialGradient(-headLen * 0.2, -headWid * 0.3, headWid * 0.1, 0, 0, headLen);
  grad.addColorStop(0, '#8fbb52');
  grad.addColorStop(0.55, '#568c30');
  grad.addColorStop(1, '#33611c');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.ellipse(0, 0, headLen, headWid, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#1c3a12';
  ctx.lineWidth = cell * 0.035;
  ctx.stroke();

  ctx.strokeStyle = 'rgba(255,255,235,0.25)';
  ctx.lineWidth = cell * 0.06;
  ctx.beginPath();
  ctx.ellipse(-headLen * 0.08, -headWid * 0.28, headLen * 0.6, headWid * 0.32, 0, Math.PI * 1.05, Math.PI * 1.95);
  ctx.stroke();

  const flick = t % 2400;
  if (flick < 300 && game.state === STATE.RUNNING) {
    const ext = Math.sin((flick / 300) * Math.PI) * cell * 0.5;
    ctx.strokeStyle = '#d43a3a';
    ctx.lineWidth = cell * 0.045;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(headLen * 0.9, 0);
    ctx.lineTo(headLen * 0.9 + ext, 0);
    ctx.moveTo(headLen * 0.9 + ext, 0);
    ctx.lineTo(headLen * 0.9 + ext + cell * 0.12, -cell * 0.07);
    ctx.moveTo(headLen * 0.9 + ext, 0);
    ctx.lineTo(headLen * 0.9 + ext + cell * 0.12, cell * 0.07);
    ctx.stroke();
  }

  for (const sign of [-1, 1]) {
    const ex = headLen * 0.30;
    const ey = sign * headWid * 0.44;
    const eyeR = cell * 0.115;

    const eye = ctx.createRadialGradient(ex - eyeR * 0.3, ey - eyeR * 0.3, eyeR * 0.1, ex, ey, eyeR);
    eye.addColorStop(0, '#ffe97a');
    eye.addColorStop(0.6, '#d8a722');
    eye.addColorStop(1, '#7a5510');
    ctx.fillStyle = eye;
    ctx.beginPath();
    ctx.arc(ex, ey, eyeR, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#1c3a12';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.fillStyle = '#0d0d05';
    ctx.beginPath();
    ctx.ellipse(ex + eyeR * 0.15, ey, eyeR * 0.28, eyeR * 0.72, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.beginPath();
    ctx.arc(ex - eyeR * 0.35, ey - eyeR * 0.35, eyeR * 0.18, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.fillStyle = 'rgba(20,45,12,0.35)';
  ctx.beginPath();
  ctx.ellipse(headLen * 0.45, 0, headLen * 0.10, headWid * 0.14, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function spawnParticles(x, y, cell) {
  const colors = ['#c22818', '#ef5a38', '#4f8a2c', '#8fbb52'];
  for (let i = 0; i < 16; i++) {
    const a = Math.random() * Math.PI * 2;
    const sp = cell * (1.5 + Math.random() * 4);
    game.particles.push({
      x, y,
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp - cell * 2,
      life: 0.35 + Math.random() * 0.35,
      maxLife: 0.7,
      size: cell * (0.04 + Math.random() * 0.05),
      color: colors[Math.floor(Math.random() * colors.length)]
    });
  }
}

function updateParticles(dt) {
  if (!game.particles.length) return;
  const cell = canvas.width / CONFIG.grid;
  for (const p of game.particles) {
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += cell * 11 * dt;
    p.life -= dt;
  }
  game.particles = game.particles.filter(p => p.life > 0);
}

function drawParticles() {
  for (const p of game.particles) {
    ctx.globalAlpha = clamp01(p.life / p.maxLife);
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawScene(t) {
  const size = canvas.width;
  if (!bgCanvas || bgCanvas.width !== size) bgCanvas = buildBackground(size);
  const cell = size / CONFIG.grid;

  ctx.clearRect(0, 0, size, size);
  ctx.drawImage(bgCanvas, 0, 0);

  drawApple(game, cell);
  drawSnake(game, t, cell);
  drawParticles();
}

function resizeCanvas() {
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  const cssSize = canvas.clientWidth || 480;
  const size = Math.round(cssSize * dpr);
  if (canvas.width !== size) {
    canvas.width = size;
    canvas.height = size;
  }
  drawScene(performance.now());
}

function showOverlay(title, text, buttonLabel) {
  overlayTitle.textContent = title;
  overlayText.textContent = text;
  btnPlay.textContent = buttonLabel;
  overlay.classList.add('visible');
}

function hideOverlay() {
  overlay.classList.remove('visible');
}

function applySoundLabel() {
  soundBtn.textContent = sound.muted ? '🔇' : '🔊';
  soundBtn.setAttribute('aria-label', sound.muted ? 'Activer le son' : 'Couper le son');
}

document.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  const dirKeys = {
    arrowup: DIRS.up, z: DIRS.up, w: DIRS.up,
    arrowdown: DIRS.down, s: DIRS.down,
    arrowleft: DIRS.left, q: DIRS.left, a: DIRS.left,
    arrowright: DIRS.right, d: DIRS.right
  };
  if (dirKeys[k]) {
    e.preventDefault();
    game.queueTurn(dirKeys[k]);
  } else if (k === ' ') {
    e.preventDefault();
    if (game.state === STATE.RUNNING || game.state === STATE.PAUSED) game.togglePause();
    else game.start();
  }
});

let touchStart = null;
canvas.addEventListener('touchstart', (e) => {
  touchStart = { x: e.touches[0].clientX, y: e.touches[0].clientY };
}, { passive: true });

canvas.addEventListener('touchmove', (e) => {
  if (!touchStart) return;
  const dx = e.touches[0].clientX - touchStart.x;
  const dy = e.touches[0].clientY - touchStart.y;
  if (Math.abs(dx) < 24 && Math.abs(dy) < 24) return;
  game.queueTurn(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? DIRS.right : DIRS.left) : (dy > 0 ? DIRS.down : DIRS.up));
  touchStart = null;
}, { passive: true });

dpad.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-dir]');
  if (btn && DIRS[btn.dataset.dir]) game.queueTurn(DIRS[btn.dataset.dir]);
});

overlay.addEventListener('click', (e) => {
  if (e.target === btnPlay || game.state === STATE.RUNNING) return;
  if (game.state === STATE.PAUSED) game.togglePause();
  else game.start();
});

btnPlay.addEventListener('click', (e) => {
  e.stopPropagation();
  if (game.state === STATE.PAUSED) game.togglePause();
  else game.start();
});

difficultySel.addEventListener('change', () => {
  game.setDifficulty(difficultySel.value);
  if (game.state === STATE.RUNNING || game.state === STATE.PAUSED) {
    game.state = STATE.READY;
    showOverlay('Prêt ?', 'Difficulté changée — nouvelle partie', 'Jouer');
  }
});

soundBtn.addEventListener('click', () => {
  sound.toggle();
  applySoundLabel();
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden && game.state === STATE.RUNNING) game.togglePause();
});

window.addEventListener('resize', resizeCanvas);

game.setDifficulty(difficultySel.value);
applySoundLabel();
resizeCanvas();
game.reset();
drawScene(performance.now());
showOverlay('Snake', 'Appuyez sur Espace ou touchez l\u2019écran pour jouer', 'Jouer');
