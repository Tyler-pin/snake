'use strict';

const canvas = document.getElementById('board');
const ctx = canvas.getContext('2d');
const scoreEl = document.getElementById('score');
const bestEl = document.getElementById('best');
const overlay = document.getElementById('overlay');
const overlayTitle = document.getElementById('overlay-title');
const overlayText = document.getElementById('overlay-text');
const btnPlay = document.getElementById('btn-play');

const GRID = 20;
const CELL = canvas.width / GRID;

const STATE = { READY: 0, RUNNING: 1, PAUSED: 2, OVER: 3 };
let state = STATE.READY;

let snake, dir, nextDir, food, score, tickMs, timer;

let best = Number(localStorage.getItem('snake-best') || 0);
bestEl.textContent = best;

function reset() {
  const cx = Math.floor(GRID / 2);
  snake = [{ x: cx, y: Math.floor(GRID / 2) }, { x: cx - 1, y: Math.floor(GRID / 2) }, { x: cx - 2, y: Math.floor(GRID / 2) }];
  dir = { x: 1, y: 0 };
  nextDir = dir;
  score = 0;
  tickMs = 150;
  scoreEl.textContent = '0';
  placeFood();
}

function placeFood() {
  do {
    food = { x: Math.floor(Math.random() * GRID), y: Math.floor(Math.random() * GRID) };
  } while (snake.some(s => s.x === food.x && s.y === food.y));
}

function setDir(x, y) {
  if (state === STATE.READY || state === STATE.OVER) { start(); }
  if (dir.x === -x && dir.y === -y) return;
  nextDir = { x, y };
}

function start() {
  reset();
  state = STATE.RUNNING;
  overlay.classList.remove('visible');
  schedule();
}

function schedule() {
  clearTimeout(timer);
  timer = setTimeout(tick, tickMs);
}

function tick() {
  if (state !== STATE.RUNNING) return;
  dir = nextDir;
  const head = { x: snake[0].x + dir.x, y: snake[0].y + dir.y };

  if (head.x < 0 || head.x >= GRID || head.y < 0 || head.y >= GRID ||
      snake.some((s, i) => i < snake.length - 1 && s.x === head.x && s.y === head.y)) {
    gameOver();
    return;
  }

  snake.unshift(head);

  if (head.x === food.x && head.y === food.y) {
    score += 10;
    scoreEl.textContent = score;
    if (score > best) {
      best = score;
      bestEl.textContent = best;
      localStorage.setItem('snake-best', String(best));
    }
    if (tickMs > 60) tickMs -= 3;
    placeFood();
  } else {
    snake.pop();
  }

  draw();
  schedule();
}

function gameOver() {
  state = STATE.OVER;
  clearTimeout(timer);
  overlayTitle.textContent = 'Perdu !';
  overlayText.textContent = 'Score : ' + score + (score >= best && score > 0 ? ' — nouveau record !' : '');
  btnPlay.textContent = 'Rejouer';
  overlay.classList.add('visible');
}

function togglePause() {
  if (state === STATE.RUNNING) {
    state = STATE.PAUSED;
    clearTimeout(timer);
    overlayTitle.textContent = 'Pause';
    overlayText.textContent = 'Espace ou bouton pour reprendre';
    btnPlay.textContent = 'Reprendre';
    overlay.classList.add('visible');
  } else if (state === STATE.PAUSED) {
    state = STATE.RUNNING;
    overlay.classList.remove('visible');
    schedule();
  }
}

function draw() {
  for (let y = 0; y < GRID; y++) {
    for (let x = 0; x < GRID; x++) {
      ctx.fillStyle = (x + y) % 2 === 0 ? '#16213a' : '#1a2744';
      ctx.fillRect(x * CELL, y * CELL, CELL, CELL);
    }
  }

  ctx.fillStyle = '#f87171';
  ctx.beginPath();
  ctx.arc(food.x * CELL + CELL / 2, food.y * CELL + CELL / 2, CELL * 0.38, 0, Math.PI * 2);
  ctx.fill();

  snake.forEach((s, i) => {
    ctx.fillStyle = i === 0 ? '#22c55e' : '#4ade80';
    const pad = CELL * 0.08;
    ctx.beginPath();
    ctx.roundRect(s.x * CELL + pad, s.y * CELL + pad, CELL - pad * 2, CELL - pad * 2, CELL * 0.25);
    ctx.fill();
  });
}

document.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
  if (k === 'arrowup' || k === 'z' || k === 'w') setDir(0, -1);
  else if (k === 'arrowdown' || k === 's') setDir(0, 1);
  else if (k === 'arrowleft' || k === 'q' || k === 'a') setDir(-1, 0);
  else if (k === 'arrowright' || k === 'd') setDir(1, 0);
  else if (k === ' ') {
    if (state === STATE.RUNNING || state === STATE.PAUSED) togglePause();
    else start();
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
  if (Math.abs(dx) > Math.abs(dy)) setDir(dx > 0 ? 1 : -1, 0);
  else setDir(0, dy > 0 ? 1 : -1);
  touchStart = null;
}, { passive: true });

overlay.addEventListener('click', () => {
  if (state === STATE.RUNNING) return;
  if (state === STATE.PAUSED) togglePause();
  else start();
});

btnPlay.addEventListener('click', (e) => {
  e.stopPropagation();
  if (state === STATE.PAUSED) togglePause();
  else start();
});

reset();
draw();
