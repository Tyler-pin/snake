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
      this.accumulator = 0;
      hideOverlay();
    }
  }

  step() {
    if (this.turnQueue.length) this.dir = this.turnQueue.shift();
    const head = this.snake[0];
    const next = { x: head.x + this.dir.x, y: head.y + this.dir.y };

    if (this.isFatal(next)) {
      this.gameOver();
      return;
    }

    this.snake.unshift(next);
    const ate = this.food && next.x === this.food.x && next.y === this.food.y;

    if (ate) {
      this.addScore();
      const preset = CONFIG.difficulties[this.difficulty];
      this.tickMs = Math.max(preset.minMs, this.tickMs - preset.accel);
      this.food = this.spawnFood();
      sound.eat();
    } else {
      this.snake.pop();
    }

    draw(this);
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
  if (game.state !== STATE.RUNNING) { game.lastTime = t; return; }
  game.accumulator += Math.min(t - game.lastTime, 250);
  game.lastTime = t;
  while (game.accumulator >= game.tickMs && game.state === STATE.RUNNING) {
    game.accumulator -= game.tickMs;
    game.step();
  }
}

function resizeCanvas() {
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  const cssSize = canvas.clientWidth || 480;
  const size = Math.round(cssSize * dpr);
  if (canvas.width !== size) {
    canvas.width = size;
    canvas.height = size;
  }
  draw(game);
}

function draw(g) {
  const size = canvas.width;
  const cell = size / CONFIG.grid;

  ctx.fillStyle = '#16213a';
  ctx.fillRect(0, 0, size, size);

  ctx.fillStyle = '#1a2744';
  for (let y = 0; y < CONFIG.grid; y++) {
    for (let x = 0; x < CONFIG.grid; x++) {
      if ((x + y) % 2 === 0) ctx.fillRect(x * cell, y * cell, cell, cell);
    }
  }

  if (g.food) {
    ctx.fillStyle = '#f87171';
    ctx.beginPath();
    ctx.arc(g.food.x * cell + cell / 2, g.food.y * cell + cell / 2, cell * 0.36, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#4ade80';
    ctx.fillRect(g.food.x * cell + cell * 0.44, g.food.y * cell + cell * 0.04, cell * 0.12, cell * 0.18);
  }

  const pad = cell * 0.08;
  g.snake.forEach((s, i) => {
    const isHead = i === 0;
    ctx.fillStyle = isHead ? '#22c55e' : '#4ade80';
    ctx.beginPath();
    ctx.roundRect(s.x * cell + pad, s.y * cell + pad, cell - pad * 2, cell - pad * 2, cell * 0.28);
    ctx.fill();
  });

  const head = g.snake[0];
  if (head) {
    ctx.fillStyle = '#052e16';
    const eyeOffset = cell * 0.22;
    const eyeSize = cell * 0.1;
    const cx = head.x * cell + cell / 2;
    const cy = head.y * cell + cell / 2;
    const perp = { x: -g.dir.y, y: g.dir.x };
    for (const sign of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(
        cx + g.dir.x * eyeOffset + perp.x * eyeOffset * sign,
        cy + g.dir.y * eyeOffset + perp.y * eyeOffset * sign,
        eyeSize, 0, Math.PI * 2
      );
      ctx.fill();
    }
  }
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
draw(game);
showOverlay('Snake', 'Appuyez sur Espace ou touchez l\u2019écran pour jouer', 'Jouer');
