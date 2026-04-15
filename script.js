/* ==========================================
   RETRO DODGE & CATCH — Game Logic
   ========================================== */

"use strict";

// ─── Canvas Setup ─────────────────────────
const canvas  = document.getElementById("gameCanvas");
const ctx     = canvas.getContext("2d");

const W = canvas.width;   // 500
const H = canvas.height;  // 700

// ─── UI References ────────────────────────
const scoreEl      = document.getElementById("score");
const healthEl     = document.getElementById("health");
const finalScoreEl = document.getElementById("final-score");
const gameOverScreen  = document.getElementById("game-over-screen");
const startScreen     = document.getElementById("start-screen");
const restartBtn      = document.getElementById("restart-btn");
const startBtn        = document.getElementById("start-btn");

// ─── Game State ───────────────────────────
let score, health, gameRunning, animId;
let spawnTimer, spawnInterval;   // ms between new falling objects
let keys = {};                   // keyboard state

// ─── Player Config ────────────────────────
const PLAYER = {
    w: 40, h: 40,
    speed: 5,
    color: "#00ffcc",
    glowColor: "rgba(0,255,204,0.6)"
};
let player;

// ─── Falling Objects Pool ─────────────────
let objects = [];

// Difficulty ramp: spawnInterval shrinks and fall speed grows over time
let difficulty     = 1;      // multiplier, grows each level
let levelTimer     = 0;      // ms elapsed in current level
const LEVEL_DURATION = 10000; // ms per difficulty step
const SPEED_BASE     = 2.5;
const SPEED_VARIANCE = 1.5;

// ─── Sound Engine (Web Audio API) ─────────
const AudioCtx = window.AudioContext || window.webkitAudioContext;
let audioCtx;

function initAudio() {
    if (!audioCtx) audioCtx = new AudioCtx();
}

/**
 * Play a short beep tone.
 * @param {number} freq   - Hz
 * @param {string} type   - oscillator type
 * @param {number} vol    - 0–1
 * @param {number} dur    - seconds
 */
function playTone(freq, type = "square", vol = 0.15, dur = 0.08) {
    if (!audioCtx) return;
    const osc  = audioCtx.createOscillator();
    const gain = audioCtx.createGain();

    osc.type      = type;
    osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
    gain.gain.setValueAtTime(vol, audioCtx.currentTime);
    // Fade out quickly for a retro snap
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + dur);

    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + dur);
}

function sfxCoin()     { playTone(880, "square", 0.15, 0.1); setTimeout(() => playTone(1320, "square", 0.1, 0.08), 50); }
function sfxHit()      { playTone(150, "sawtooth", 0.2, 0.18); }
function sfxGameOver() { [220,180,140,100].forEach((f, i) => setTimeout(() => playTone(f, "sawtooth", 0.2, 0.25), i * 120)); }
function sfxLevelUp()  { [440,550,660].forEach((f, i) => setTimeout(() => playTone(f, "square", 0.12, 0.1), i * 80)); }

// ─── Particle Effects ─────────────────────
let particles = [];

function spawnParticles(x, y, color, count = 8) {
    for (let i = 0; i < count; i++) {
        const angle = (Math.PI * 2 / count) * i + Math.random() * 0.5;
        const speed = 1.5 + Math.random() * 2.5;
        particles.push({
            x, y,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed,
            life: 1,           // 0–1
            decay: 0.04 + Math.random() * 0.04,
            size: 4 + Math.random() * 4,
            color
        });
    }
}

function updateParticles() {
    particles = particles.filter(p => p.life > 0);
    for (const p of particles) {
        p.x  += p.vx;
        p.y  += p.vy;
        p.vy += 0.12;          // gravity
        p.life -= p.decay;
    }
}

function drawParticles() {
    for (const p of particles) {
        ctx.globalAlpha = p.life;
        ctx.fillStyle   = p.color;
        ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    }
    ctx.globalAlpha = 1;
}

// ─── Screen-Shake ─────────────────────────
let shakeFrames = 0, shakeAmt = 0;

function triggerShake(frames = 8, amount = 5) {
    shakeFrames = frames;
    shakeAmt    = amount;
}

// ─── Flash Overlay ────────────────────────
let flashAlpha = 0, flashColor = "#ff4466";

function triggerFlash(color = "#ff4466", alpha = 0.4) {
    flashColor = color;
    flashAlpha = alpha;
}

function drawFlash() {
    if (flashAlpha <= 0) return;
    ctx.fillStyle   = flashColor;
    ctx.globalAlpha = flashAlpha;
    ctx.fillRect(0, 0, W, H);
    ctx.globalAlpha = 1;
    flashAlpha = Math.max(0, flashAlpha - 0.04);
}

// ─── Starfield (canvas-drawn) ──────────────
const STARS = Array.from({ length: 80 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    r: Math.random() * 1.5,
    alpha: 0.1 + Math.random() * 0.4,
    twinkleSpeed: 0.005 + Math.random() * 0.01,
    twinkleDir: Math.random() < 0.5 ? 1 : -1
}));

function drawStars() {
    for (const s of STARS) {
        // Gentle twinkle
        s.alpha += s.twinkleSpeed * s.twinkleDir;
        if (s.alpha > 0.55 || s.alpha < 0.05) s.twinkleDir *= -1;

        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(255,255,255,${s.alpha.toFixed(2)})`;
        ctx.fill();
    }
}

// ─── Ground Grid ──────────────────────────
function drawGrid() {
    ctx.strokeStyle = "rgba(0,255,204,0.04)";
    ctx.lineWidth   = 1;
    const GAP = 40;

    // Vertical lines
    for (let x = 0; x <= W; x += GAP) {
        ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
    }
    // Horizontal lines
    for (let y = 0; y <= H; y += GAP) {
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
    }
}

// ─── Player ───────────────────────────────
function initPlayer() {
    player = {
        x: W / 2 - PLAYER.w / 2,
        y: H - PLAYER.h - 16,
        w: PLAYER.w,
        h: PLAYER.h,
        speed: PLAYER.speed,
        // trail for motion blur effect
        trail: []
    };
}

function updatePlayer() {
    let dx = 0;
    if (keys["ArrowLeft"]  || keys["a"] || keys["A"]) dx = -player.speed;
    if (keys["ArrowRight"] || keys["d"] || keys["D"]) dx =  player.speed;

    player.trail.unshift({ x: player.x, y: player.y });
    if (player.trail.length > 5) player.trail.pop();

    player.x += dx;
    // Clamp within canvas
    player.x = Math.max(0, Math.min(W - player.w, player.x));
}

function drawPlayer() {
    // Motion trail
    player.trail.forEach((t, i) => {
        const alpha = (1 - i / player.trail.length) * 0.15;
        ctx.fillStyle = `rgba(0,255,204,${alpha.toFixed(2)})`;
        ctx.fillRect(t.x, t.y, player.w, player.h);
    });

    // Glow shadow
    ctx.shadowColor = PLAYER.glowColor;
    ctx.shadowBlur  = 18;

    // Inner body
    ctx.fillStyle = PLAYER.color;
    ctx.fillRect(player.x, player.y, player.w, player.h);

    // Pixel highlight
    ctx.fillStyle = "rgba(255,255,255,0.4)";
    ctx.fillRect(player.x + 4, player.y + 4, 8, 4);

    ctx.shadowBlur = 0;
}

// ─── Falling Objects ──────────────────────
/**
 * Object types:
 *   coin     – yellow, gives +1 score
 *   obstacle – red, gives -1 health
 *   bonus    – cyan, gives +3 score (rare)
 */
const OBJ_TYPES = [
    { type: "coin",     weight: 60, color: "#ffd700", glow: "rgba(255,215,0,0.7)",   size: 28, points:  1, dmg: 0 },
    { type: "obstacle", weight: 35, color: "#ff4466", glow: "rgba(255,68,102,0.7)",  size: 34, points:  0, dmg: 1 },
    { type: "bonus",    weight: 5,  color: "#00e5ff", glow: "rgba(0,229,255,0.8)",   size: 26, points:  3, dmg: 0 }
];

function pickType() {
    const total = OBJ_TYPES.reduce((s, t) => s + t.weight, 0);
    let r = Math.random() * total;
    for (const t of OBJ_TYPES) { r -= t.weight; if (r <= 0) return t; }
    return OBJ_TYPES[0];
}

function spawnObject() {
    const tpl    = pickType();
    const size   = tpl.size;
    const speed  = (SPEED_BASE + Math.random() * SPEED_VARIANCE) * difficulty;
    objects.push({
        x:      Math.random() * (W - size),
        y:      -size,
        w:      size, h: size,
        speed,
        ...tpl
    });
}

function updateObjects(dt) {
    // Difficulty ramp
    levelTimer += dt;
    if (levelTimer >= LEVEL_DURATION) {
        levelTimer = 0;
        difficulty  = Math.min(difficulty + 0.25, 3.5); // cap
        spawnInterval = Math.max(400, spawnInterval - 120);
        sfxLevelUp();
    }

    // Move objects downward, remove when off-screen
    for (let i = objects.length - 1; i >= 0; i--) {
        const o = objects[i];
        o.y += o.speed;
        if (o.y > H) objects.splice(i, 1);
    }
}

/** Axis-aligned bounding-box collision */
function aabb(a, b) {
    return a.x < b.x + b.w &&
           a.x + a.w > b.x &&
           a.y < b.y + b.h &&
           a.y + a.h > b.y;
}

function checkCollisions() {
    for (let i = objects.length - 1; i >= 0; i--) {
        const o = objects[i];
        if (!aabb(player, o)) continue;

        objects.splice(i, 1); // consume object

        if (o.type === "obstacle") {
            health  = Math.max(0, health - o.dmg);
            updateHUD();
            triggerShake(10, 7);
            triggerFlash("#ff4466", 0.45);
            spawnParticles(o.x + o.w / 2, o.y + o.h / 2, "#ff4466", 12);
            sfxHit();
            if (health <= 0) { endGame(); return; }
        } else {
            score  += o.points;
            updateHUD();
            const color = o.type === "bonus" ? "#00e5ff" : "#ffd700";
            spawnParticles(o.x + o.w / 2, o.y + o.h / 2, color, 8);
            triggerFlash(color, 0.15);
            sfxCoin();
        }
    }
}

function drawObjects() {
    for (const o of objects) {
        ctx.shadowColor = o.glow;
        ctx.shadowBlur  = 14;
        ctx.fillStyle   = o.color;
        ctx.fillRect(o.x, o.y, o.w, o.h);

        // Inner detail
        if (o.type === "coin") {
            // Dollar sign pixel art
            ctx.fillStyle = "rgba(200,120,0,0.4)";
            ctx.fillRect(o.x + 4, o.y + 4, o.w - 8, o.h - 8);
            ctx.fillStyle = "#fff9";
            ctx.fillRect(o.x + 8, o.y + 8, o.w - 16, o.h - 16);
        } else if (o.type === "obstacle") {
            // X cross
            ctx.fillStyle = "rgba(0,0,0,0.3)";
            ctx.fillRect(o.x + 10, o.y + 4, o.w - 20, o.h - 8);
            ctx.fillRect(o.x + 4, o.y + 10, o.w - 8, o.h - 20);
        } else {
            // Star shape hint
            ctx.fillStyle = "rgba(255,255,255,0.5)";
            ctx.fillRect(o.x + 10, o.y + 4, o.w - 20, o.h - 8);
        }

        ctx.shadowBlur = 0;
    }
}

// ─── Health Hearts display ─────────────────
function drawHealthBar() {
    const MAX = 3;
    const heartSize = 12;
    const startX = W - MAX * (heartSize + 6) - 12;
    const startY = 9;

    for (let i = 0; i < MAX; i++) {
        const filled = i < health;
        ctx.fillStyle = filled ? "#ff4466" : "#333355";
        ctx.shadowColor = filled ? "rgba(255,68,102,0.7)" : "transparent";
        ctx.shadowBlur  = filled ? 8 : 0;
        // Simple pixel heart (two squares + bottom triangle approximation)
        const bx = startX + i * (heartSize + 6);
        const by = startY;
        ctx.fillRect(bx + 2, by,           heartSize - 4, heartSize - 2);
        ctx.fillRect(bx,     by + 2,       heartSize,     heartSize - 4);
        ctx.fillRect(bx + 1, by + heartSize - 2, heartSize - 2, 2);
    }
    ctx.shadowBlur = 0;
}

// ─── HUD Update ───────────────────────────
function updateHUD() {
    scoreEl.textContent  = score;
    healthEl.textContent = health;
}

// ─── Game Loop ────────────────────────────
let lastTime = 0;

function gameLoop(timestamp) {
    if (!gameRunning) return;

    const dt = timestamp - lastTime;
    lastTime  = timestamp;

    // Spawn timer
    spawnTimer += dt;
    if (spawnTimer >= spawnInterval) {
        spawnTimer = 0;
        spawnObject();
    }

    // Apply screen-shake
    let sx = 0, sy = 0;
    if (shakeFrames > 0) {
        shakeFrames--;
        sx = (Math.random() - 0.5) * shakeAmt * 2;
        sy = (Math.random() - 0.5) * shakeAmt * 2;
    }
    ctx.save();
    ctx.translate(sx, sy);

    // ── Draw ──
    ctx.clearRect(-10, -10, W + 20, H + 20);
    drawGrid();
    drawStars();
    drawParticles();
    drawObjects();
    drawPlayer();
    drawFlash();

    ctx.restore();

    // ── Update ──
    updatePlayer();
    updateObjects(dt);
    updateParticles();
    checkCollisions();

    animId = requestAnimationFrame(gameLoop);
}

// ─── Start / End ──────────────────────────
function startGame() {
    initAudio();

    // Reset state
    score         = 0;
    health        = 3;
    objects       = [];
    particles     = [];
    difficulty    = 1;
    levelTimer    = 0;
    spawnTimer    = 0;
    spawnInterval = 1200;   // ms
    shakeFrames   = 0;
    flashAlpha    = 0;

    updateHUD();
    initPlayer();

    startScreen.classList.add("hidden");
    gameOverScreen.classList.add("hidden");

    gameRunning = true;
    lastTime    = performance.now();
    animId      = requestAnimationFrame(gameLoop);
}

function endGame() {
    gameRunning = false;
    cancelAnimationFrame(animId);
    sfxGameOver();
    finalScoreEl.textContent = score;
    gameOverScreen.classList.remove("hidden");
}

// ─── Input Handling ───────────────────────
document.addEventListener("keydown", e => {
    keys[e.key] = true;
    // Prevent arrow-key page scrolling
    if (["ArrowLeft","ArrowRight","ArrowUp","ArrowDown"].includes(e.key)) {
        e.preventDefault();
    }
});
document.addEventListener("keyup", e => { keys[e.key] = false; });

// ─── Touch / Mobile Swipe ─────────────────
let touchStartX = null;

canvas.addEventListener("touchstart", e => {
    touchStartX = e.touches[0].clientX;
}, { passive: true });

canvas.addEventListener("touchmove", e => {
    if (touchStartX === null) return;
    const dx = e.touches[0].clientX - touchStartX;
    player.x = Math.max(0, Math.min(W - player.w, player.x + dx * 0.7));
    touchStartX = e.touches[0].clientX;
}, { passive: true });

canvas.addEventListener("touchend", () => { touchStartX = null; });

// ─── Button Listeners ─────────────────────
startBtn.addEventListener("click",   startGame);
restartBtn.addEventListener("click", startGame);

// Draw the static start-screen background immediately
(function drawInitialFrame() {
    ctx.clearRect(0, 0, W, H);
    drawGrid();
    drawStars();
})();
