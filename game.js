import {
  Connection, PublicKey, Transaction, TransactionInstruction, SystemProgram,
} from "https://esm.sh/@solana/web3.js@1.95.2";
import {
  getAssociatedTokenAddress, getMint, getAccount,
  createAssociatedTokenAccountInstruction, TOKEN_PROGRAM_ID, ASSOCIATED_TOKEN_PROGRAM_ID,
} from "https://esm.sh/@solana/spl-token@0.4.3";
import { CONFIG } from "./config.js";

// ═══════════════════════════════════════════════════════════════
// CONSTANTS
// ═══════════════════════════════════════════════════════════════
const TILE = 40;
const GRAVITY = 1800;
const JUMP_VEL = -620;
const MOVE_SPEED = 200;
const CLIMB_SPEED = 160;
const PLAYER_W = 28;
const PLAYER_H = 28; // Match actual pixel claw sprite height
const CORE_SIZE = 24;
const EXIT_W = 36;
const EXIT_H = 48;

// Wave timer doubles each wave: 60, 120, 240, 480...
function getWaveTime(wave) { return 60 * Math.pow(2, wave - 1); }

// Wave N: burn N*10 AGI, mint N*100 X1X (on-chain claim_wave instruction)
function waveAgiBurn(wave) { return wave * 10; }
function waveX1xMint(wave) { return wave * 100; }

// ═══════════════════════════════════════════════════════════════
// UI REFS
// ═══════════════════════════════════════════════════════════════
const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");
const canvasWrap = document.querySelector(".canvas-wrap");
const TEST_MODE = new URLSearchParams(window.location.search).has("test");

const ui = {
  connectBtn: document.getElementById("connect-btn"),
  walletPill: document.getElementById("wallet-pill"),
  walletAddress: document.getElementById("wallet-address"),
  backpackBtn: document.getElementById("backpack-btn"),
  backpackHint: document.getElementById("backpack-hint"),
  score: document.getElementById("score"),
  agiBurned: document.getElementById("agi-burned"),
  x1xMinted: document.getElementById("x1x-minted"),
  waveDisplay: document.getElementById("wave-display"),
  timerDisplay: document.getElementById("timer-display"),
  coreCount: document.getElementById("core-count"),
  startBtn: document.getElementById("start-btn"),
  claimBtn: document.getElementById("claim-btn"),
  status: document.getElementById("status"),
  overlay: document.getElementById("overlay"),
  overlayTitle: document.querySelector(".overlay-title"),
  overlaySubtitle: document.querySelector(".overlay-subtitle"),
  leaderboard: document.getElementById("leaderboard"),
  toast: document.getElementById("toast"),
  rewardNotify: document.getElementById("reward-notify"),
  claimingOverlay: document.getElementById("claiming-overlay"),
  hudOverlay: document.querySelector(".hud-overlay"),
  touchLeft: document.getElementById("touch-left"),
  touchRight: document.getElementById("touch-right"),
  touchJump: document.getElementById("touch-jump"),
  touchUp: document.getElementById("touch-up"),
  touchDown: document.getElementById("touch-down"),
};

if (!ctx.roundRect) {
  ctx.roundRect = function (x, y, w, h, r) {
    const rad = Math.min(r, w / 2, h / 2);
    this.beginPath(); this.moveTo(x + rad, y);
    this.lineTo(x + w - rad, y); this.quadraticCurveTo(x + w, y, x + w, y + rad);
    this.lineTo(x + w, y + h - rad); this.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
    this.lineTo(x + rad, y + h); this.quadraticCurveTo(x, y + h, x, y + h - rad);
    this.lineTo(x, y + rad); this.quadraticCurveTo(x, y, x + rad, y);
    this.closePath();
  };
}

// Load X1X coin image
const x1xImg = new Image();
x1xImg.src = "x1x-icon.png";
let x1xImgReady = false;
x1xImg.onload = () => { x1xImgReady = true; };

// ═══════════════════════════════════════════════════════════════
// AUDIO
// ═══════════════════════════════════════════════════════════════
let audioCtx = null;
let audioUnlocked = false;

function ensureAudio() { if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)(); }
async function unlockAudio() {
  ensureAudio(); if (!audioCtx) return;
  if (audioCtx.state !== "running") try { await audioCtx.resume(); } catch {}
  try { const o = audioCtx.createOscillator(); const g = audioCtx.createGain(); g.gain.value = 0.0001; o.connect(g); g.connect(audioCtx.destination); o.start(); o.stop(audioCtx.currentTime + 0.01); } catch {}
  audioUnlocked = audioCtx.state === "running";
}
function tone(f, d, type = "sine", v = 0.06) {
  if (!audioCtx || audioCtx.state !== "running") return;
  const o = audioCtx.createOscillator(); const g = audioCtx.createGain();
  o.type = type; o.frequency.value = f;
  g.gain.setValueAtTime(v, audioCtx.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + d);
  o.connect(g); g.connect(audioCtx.destination); o.start(); o.stop(audioCtx.currentTime + d);
}
function sfxJump() { tone(480, 0.1, "square", 0.06); }
function sfxCollect() { tone(880, 0.07, "sine", 0.08); setTimeout(() => tone(1100, 0.08, "sine", 0.06), 50); setTimeout(() => tone(1320, 0.12, "sine", 0.05), 100); }
function sfxDeath() { tone(260, 0.15, "sawtooth", 0.07); setTimeout(() => tone(180, 0.2, "sawtooth", 0.05), 80); setTimeout(() => tone(100, 0.3, "sawtooth", 0.04), 160); }
function sfxWaveComplete() { tone(660, 0.08, "square", 0.06); setTimeout(() => tone(880, 0.08, "square", 0.05), 80); setTimeout(() => tone(1100, 0.1, "square", 0.05), 160); setTimeout(() => tone(1320, 0.18, "triangle", 0.07), 240); }
function sfxWaveStart() { tone(440, 0.07, "triangle", 0.05); setTimeout(() => tone(660, 0.12, "triangle", 0.06), 60); }
function sfxExitOpen() { tone(600, 0.08, "sine", 0.05); setTimeout(() => tone(800, 0.12, "sine", 0.06), 60); }
function sfxClimb() { tone(200 + Math.random() * 60, 0.04, "sine", 0.02); }

// ═══════════════════════════════════════════════════════════════
// GAME STATE
// ═══════════════════════════════════════════════════════════════
const game = {
  phase: "menu",
  wave: 1,
  timer: 0,          // Current wave timer
  totalTime: 0,      // Total play time
  score: 0,
  totalAgiBurned: 0,
  totalX1xMinted: 0,
  level: null,
  player: { x: 0, y: 0, vx: 0, vy: 0, grounded: false, onLadder: false, facingRight: true },
  keys: { left: false, right: false, up: false, down: false, jumpJustPressed: false },
  shake: 0,
  effects: [],
  waveAnnounce: { text: "", alpha: 0, timer: 0 },
  climbSoundTimer: 0,
  sessionStarted: false, // Track if on-chain session is active
};

// ═══════════════════════════════════════════════════════════════
// LEVEL GENERATION — Single-screen, floors + ladders
// ═══════════════════════════════════════════════════════════════

function generateLevel(wave) {
  // Grid dimensions based on canvas
  const W = canvas.width;
  const H = canvas.height;
  const cols = Math.floor(W / TILE);
  const rows = Math.floor(H / TILE);
  const diffTier = Math.floor((wave - 1) / 2);
  
  // Number of floors (including ground)
  const numFloors = Math.min(4 + Math.floor(wave / 3), 7);
  const numCores = 5 + Math.floor(wave / 2);
  // Wave 1-2: 2 enemies, 3-4: 3, 5-6: 4, 7+: 5+
  const numEnemies = Math.min(2 + Math.floor(wave / 2), 10);
  
  const platforms = []; // {x, y, w, h, isGround}
  const ladders = [];   // {x, y, h} (tile-aligned)
  const cores = [];      // {x, y, collected, bobOffset}
  const enemies = [];    // {x, y, ...}
  
  // === BUILD FLOORS ===
  // Distribute floors vertically, leaving space for HUD at top
  const topMargin = 2 * TILE; // Leave room for canvas HUD
  const bottomY = (rows - 1) * TILE; // Ground floor
  const floorYs = [bottomY]; // Ground is always a floor
  
  const floorSpacing = Math.floor((bottomY - topMargin) / (numFloors - 1));
  for (let i = 1; i < numFloors; i++) {
    floorYs.push(bottomY - i * floorSpacing);
  }
  
  // Each floor is a series of platform segments with gaps
  const floorSegments = []; // Array of arrays: floorSegments[floorIdx] = [{x, w}]
  
  for (let fi = 0; fi < floorYs.length; fi++) {
    const fy = floorYs[fi];
    const isGround = fi === 0;
    const segs = [];
    
    if (isGround) {
      // Ground floor: mostly solid, maybe 1-2 gaps at higher waves
      const numGaps = Math.min(Math.floor(wave / 4), 2);
      let sx = 0;
      const gapPositions = [];
      for (let g = 0; g < numGaps; g++) {
        gapPositions.push(3 + Math.floor(Math.random() * (cols - 6)));
      }
      gapPositions.sort((a, b) => a - b);
      
      let segStartCol = 0;
      for (const gapCol of gapPositions) {
        if (gapCol > segStartCol + 1) {
          const pw = (gapCol - segStartCol) * TILE;
          segs.push({ x: segStartCol * TILE, w: pw });
          platforms.push({ x: segStartCol * TILE, y: fy, w: pw, h: TILE, isGround: true });
        }
        segStartCol = gapCol + 2; // 2-tile gap
      }
      if (segStartCol < cols) {
        const pw = (cols - segStartCol) * TILE;
        segs.push({ x: segStartCol * TILE, w: pw });
        platforms.push({ x: segStartCol * TILE, y: fy, w: pw, h: TILE, isGround: true });
      }
    } else {
      // Upper floors: 2-4 segments with gaps between them
      const numSegs = 2 + Math.floor(Math.random() * 2);
      const totalGapTiles = numSegs + 1; // gaps at edges and between segments
      const availTiles = cols - totalGapTiles;
      const segWidths = [];
      let remaining = availTiles;
      for (let s = 0; s < numSegs; s++) {
        const minW = 3;
        const maxW = Math.min(remaining - (numSegs - s - 1) * minW, Math.floor(cols / numSegs) + 2);
        const sw = minW + Math.floor(Math.random() * (maxW - minW + 1));
        segWidths.push(sw);
        remaining -= sw;
      }
      
      let cx = 1 + Math.floor(Math.random() * 2); // Start offset
      for (const sw of segWidths) {
        const px = cx * TILE;
        const pw = sw * TILE;
        // Clamp platform to screen bounds
        if (px + pw > W - TILE) break; // Don't place if it would go off-screen
        segs.push({ x: px, w: pw });
        platforms.push({ x: px, y: fy, w: pw, h: 12, isGround: false });
        cx += sw + 2 + Math.floor(Math.random() * 2); // Gap of 2-3 tiles
      }
    }
    
    floorSegments.push(segs);
  }
  
  // === BUILD LADDERS ===
  // Connect each floor to the one above it with 2-3 ladders
  for (let fi = 0; fi < floorYs.length - 1; fi++) {
    const bottomFloorY = floorYs[fi];
    const topFloorY = floorYs[fi + 1];
    const ladderH = bottomFloorY - topFloorY;
    
    const bottomSegs = floorSegments[fi];
    const topSegs = floorSegments[fi + 1];
    
    // Find valid ladder positions: must be on both a bottom and top segment
    const validCols = [];
    for (let c = 1; c < cols - 1; c++) {
      const lx = c * TILE;
      const onBottom = bottomSegs.some(s => lx >= s.x && lx + TILE <= s.x + s.w);
      const onTop = topSegs.some(s => lx >= s.x && lx + TILE <= s.x + s.w);
      if (onBottom && onTop) validCols.push(c);
    }
    
    // If no valid overlap, force a platform extension on the top floor
    if (validCols.length === 0) {
      // Pick a spot on the bottom floor and extend/create a top platform there
      if (bottomSegs.length > 0) {
        const bs = bottomSegs[Math.floor(Math.random() * bottomSegs.length)];
        const lc = Math.floor((bs.x + bs.w / 2) / TILE);
        const px = (lc - 1) * TILE;
        const pw = 3 * TILE;
        topSegs.push({ x: px, w: pw });
        const clampedPx = Math.max(0, Math.min(px, W - pw));
        platforms.push({ x: clampedPx, y: topFloorY, w: pw, h: 12, isGround: false });
        validCols.push(lc);
      }
    }
    
    // Place 2-3 ladders at random valid positions
    const numLadders = Math.min(2 + Math.floor(Math.random() * 2), validCols.length);
    const shuffled = validCols.sort(() => Math.random() - 0.5);
    for (let li = 0; li < numLadders; li++) {
      const lc = shuffled[li];
      ladders.push({
        x: lc * TILE,
        y: topFloorY,
        w: TILE,
        h: ladderH,
      });
    }
  }
  
  // === PLACE CORES ===
  // Spread across all floors — ensure every core is visible and on a platform
  const allPlatforms = platforms.filter(p => p.w >= 2 * TILE);
  
  // Keep placing until we have enough valid cores
  let attempts = 0;
  while (cores.length < numCores && attempts < numCores * 10) {
    attempts++;
    const p = allPlatforms[Math.floor(Math.random() * allPlatforms.length)];
    
    // Place core above the platform, clamped to screen
    const margin = Math.min(TILE, p.w * 0.2);
    let cx = p.x + margin + Math.random() * Math.max(1, p.w - margin * 2);
    let cy = p.y - CORE_SIZE - 2;
    
    // Clamp to fully visible area
    cx = Math.max(CORE_SIZE, Math.min(cx, W - CORE_SIZE));
    cy = Math.max(TILE * 2, Math.min(cy, bottomY - CORE_SIZE));
    
    // Don't place too close to existing cores
    const tooClose = cores.some(c => Math.abs(c.x - cx) < CORE_SIZE * 1.5 && Math.abs(c.y - cy) < CORE_SIZE * 1.5);
    if (tooClose) continue;
    
    // Don't place inside another platform
    const insidePlat = platforms.some(pl => pl !== p && cx > pl.x && cx < pl.x + pl.w && cy > pl.y - 4 && cy < pl.y + pl.h + 4);
    if (insidePlat) continue;
    
    cores.push({ x: cx, y: cy, collected: false, bobOffset: Math.random() * Math.PI * 2 });
  }
  
  // Emergency fallback: if still not enough, force-place on ground platforms
  while (cores.length < numCores) {
    const gp = platforms.filter(p => p.isGround)[0] || platforms[0];
    const cx = gp.x + TILE * 2 + cores.length * TILE * 3;
    const cy = gp.y - CORE_SIZE - 2;
    cores.push({ x: Math.min(cx, gp.x + gp.w - TILE), y: cy, collected: false, bobOffset: Math.random() * Math.PI * 2 });
  }
  
  // === PLACE EXIT ===
  // Put exit on the highest floor
  const topFloor = platforms.filter(p => !p.isGround).sort((a, b) => a.y - b.y)[0] || platforms[0];
  const exit = {
    x: topFloor.x + topFloor.w / 2 - EXIT_W / 2,
    y: topFloor.y - EXIT_H,
    w: EXIT_W,
    h: EXIT_H,
    active: false,
  };
  
  // === PLACE ENEMIES ===
  // Enemies patrol on platforms — never within 4 tiles of player start
  const groundPlat = platforms.find(p => p.isGround);
  const startX = groundPlat ? groundPlat.x + TILE * 2 : TILE * 2;
  const startY = (groundPlat ? groundPlat.y : bottomY) - PLAYER_H;
  const SAFE_DIST = TILE * 4;
  const enemyPlats = platforms.filter(p => p.w >= 3 * TILE).sort(() => Math.random() - 0.5);
  for (let i = 0; i < numEnemies && i < enemyPlats.length; i++) {
    const p = enemyPlats[i];
    let ex = p.x + p.w / 2;
    let ey = p.y - 30;
    // Skip this platform if too close to player spawn
    if (Math.abs(ex - startX) < SAFE_DIST && Math.abs(ey - startY) < SAFE_DIST) continue;
    const speed = 45 + wave * 8 + Math.random() * 20; // Gets noticeably faster each wave
    enemies.push({
      x: ex,
      y: ey,
      w: 26, h: 26,
      speed,
      dir: Math.random() < 0.5 ? 1 : -1,
      patrolLeft: p.x + 10,
      patrolRight: p.x + p.w - 10,
      kind: Math.random() < 0.4 ? "orb" : "cube",
      bobOffset: Math.random() * Math.PI * 2,
      onLadder: false,
      ladderTarget: null,
      chaseTimer: 0,
      currentPlatform: p,
    });
  }
  
  // Player start uses startX/startY computed above (enemy placement section)
  
  return { platforms, ladders, cores, enemies, exit, startX, startY, groundY: bottomY };
}

function shuffleArray(a) {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

// ═══════════════════════════════════════════════════════════════
// WALLET & BLOCKCHAIN (kept from original)
// ═══════════════════════════════════════════════════════════════
let wallet = null;
let connection = new Connection(CONFIG.rpcUrl, "confirmed");
let agiDecimals = 9, agiTokenProgram = null, agiAta = null, x1xAta = null;
let statePda = null, sessionPda = null, sessionBump = null;
let sessionActive = false, startingGame = false, cachedSessionCheck = null, x1xAtaExists = false;

function getProvider() {
  if (window.x1) return window.x1;
  if (window.solana) return window.solana;
  if (window.backpack?.solana) return window.backpack.solana;
  if (window.backpack?.x1) return window.backpack.x1;
  if (window.backpack) return window.backpack;
  return null;
}
function showToast(t) { if (!ui.toast) return; ui.toast.textContent = t; ui.toast.classList.remove("hidden"); setTimeout(() => ui.toast.classList.add("hidden"), 2500); }
function showRewardNotification(a) { if (!ui.rewardNotify) return; ui.rewardNotify.textContent = `✓ ${a.toFixed(1)} X1X Claimed!`; ui.rewardNotify.classList.remove("hidden","fade-out"); setTimeout(() => { ui.rewardNotify.classList.add("fade-out"); setTimeout(() => ui.rewardNotify.classList.add("hidden"), 500); }, 2000); }
function showClaimingOverlay(m = "Claiming rewards...", s = "Approve in your wallet") { const el = ui.claimingOverlay; if (!el) return; const t = el.querySelector(".claiming-text"), sb = el.querySelector(".claiming-subtext"); if (t) t.textContent = m; if (sb) sb.textContent = s; el.classList.remove("hidden"); }
function hideClaimingOverlay() { ui.claimingOverlay?.classList.add("hidden"); }
function setStatus(t) { if (ui.status) ui.status.textContent = t; }
function formatAddress(a) { return a ? `${a.slice(0,4)}...${a.slice(-4)}` : "—"; }

function detectWallet() {
  setTimeout(() => {
    const p = getProvider();
    if (p) { ui.walletPill.textContent = "Wallet: detected ✓"; ui.walletPill.style.color = "#16a34a";
      if (p.publicKey) { wallet = p; ui.walletAddress.textContent = formatAddress(p.publicKey.toString()); ui.connectBtn.textContent = "Connected"; ui.connectBtn.disabled = true; ui.startBtn.disabled = false; loadMintInfo(); loadProgramState(); setStatus("Ready! Press Start Game."); }
    } else { ui.walletPill.textContent = "Wallet: not detected"; ui.walletPill.style.color = "#dc2626"; }
  }, 500);
}

async function connectWallet() {
  const p = getProvider(); if (!p) { showToast("Wallet not detected."); return; }
  try { setStatus("Connecting..."); if (p.connect) await p.connect(); else if (p.request) await p.request({ method: "connect" });
    if (!p.publicKey) { showToast("Could not get wallet address."); return; }
    wallet = p; ui.walletAddress.textContent = formatAddress(p.publicKey.toString()); ui.walletPill.textContent = "Wallet: connected ✓"; ui.walletPill.style.color = "#16a34a"; ui.connectBtn.textContent = "Connected"; ui.connectBtn.disabled = true; ui.startBtn.disabled = false;
    setStatus("Loading..."); await loadMintInfo(); await loadProgramState(); setStatus("Ready! Press Start Game.");
  } catch (e) { console.error(e); showToast("Connect failed: " + (e.message || "")); }
}

async function loadMintInfo() {
  try { if (!wallet?.publicKey) return;
    const wk = wallet.publicKey instanceof PublicKey ? wallet.publicKey : new PublicKey(wallet.publicKey.toString());
    const mk = new PublicKey(CONFIG.agiMint); const info = await connection.getAccountInfo(mk); if (!info) return;
    agiTokenProgram = info.owner; const mint = await getMint(connection, mk, "confirmed", agiTokenProgram); agiDecimals = mint.decimals;
    agiAta = await getAssociatedTokenAddress(mk, wk, false, agiTokenProgram);
    try { await getAccount(connection, agiAta, "confirmed", agiTokenProgram); } catch { showToast("No AGI tokens in wallet."); }
  } catch (e) { console.error("loadMintInfo:", e); }
}

async function loadProgramState() {
  try { if (!CONFIG.gameProgramId || !CONFIG.x1xMint || !wallet?.publicKey) return;
    const wk = wallet.publicKey instanceof PublicKey ? wallet.publicKey : new PublicKey(wallet.publicKey.toString());
    const pid = new PublicKey(CONFIG.gameProgramId), am = new PublicKey(CONFIG.agiMint), xm = new PublicKey(CONFIG.x1xMint);
    [statePda] = PublicKey.findProgramAddressSync([new TextEncoder().encode("state"), am.toBuffer(), xm.toBuffer()], pid);
    [sessionPda, sessionBump] = PublicKey.findProgramAddressSync([new TextEncoder().encode("session"), statePda.toBuffer(), wk.toBuffer()], pid);
    x1xAta = await getAssociatedTokenAddress(xm, wk, false, TOKEN_PROGRAM_ID);
    try { await getAccount(connection, x1xAta, "confirmed", TOKEN_PROGRAM_ID); x1xAtaExists = true; } catch { x1xAtaExists = false; }
    cachedSessionCheck = await checkSession(); updateGlobalStats();
  } catch (e) { console.error("loadProgramState:", e); }
}

async function checkSession() {
  if (!sessionPda) return null;
  try { const i = await connection.getAccountInfo(sessionPda); if (i?.data.length > 0) return { exists: true, claimed: i.data[8+32+8+8] === 1 }; } catch {}
  return null;
}

async function startSessionOnChain() {
  if (CONFIG.mode === "mock" || !CONFIG.gameProgramId) { sessionActive = true; return true; }
  try { if (!statePda || !sessionPda) { sessionActive = true; return true; }
    const wk = wallet.publicKey instanceof PublicKey ? wallet.publicKey : new PublicKey(wallet.publicKey.toString());
    const tx = new Transaction(); tx.add(new TransactionInstruction({ programId: new PublicKey(CONFIG.gameProgramId),
      keys: [{ pubkey: statePda, isSigner: false, isWritable: false }, { pubkey: sessionPda, isSigner: false, isWritable: true }, { pubkey: wk, isSigner: true, isWritable: true }, { pubkey: SystemProgram.programId, isSigner: false, isWritable: false }],
      data: new Uint8Array([23, 227, 111, 142, 212, 230, 3, 175]) }));
    tx.feePayer = wk; const { blockhash } = await connection.getLatestBlockhash(); tx.recentBlockhash = blockhash;
    const s = await wallet.signTransaction(tx); const sig = await connection.sendRawTransaction(s.serialize()); await connection.confirmTransaction(sig, "confirmed");
    sessionActive = true; return true;
  } catch (e) { console.error("Session:", e); if (e.message?.includes("already in use")) { sessionActive = true; return true; } if (e.message?.includes("rejected")) return false; sessionActive = true; return true; }
}

// claim(jumps) - original MoltRunner
async function buildClaimIxData(j) { const d = new Uint8Array(16); d.set([62,198,214,193,213,159,108,210], 0); let n = BigInt(j); for (let i = 0; i < 8; i++) { d[8+i] = Number(n & 0xffn); n >>= 8n; } return d; }
// claim_wave(wave) - MoltRunner Reloaded
function buildClaimWaveIxData(wave) { const d = new Uint8Array(16); d.set([97,0,71,158,129,15,24,136], 0); let n = BigInt(wave); for (let i = 0; i < 8; i++) { d[8+i] = Number(n & 0xffn); n >>= 8n; } return d; }

const gse = { totalBurned: document.getElementById("total-burned"), totalMinted: document.getElementById("total-minted"), x1xSupply: document.getElementById("x1x-supply") };
async function updateGlobalStats() {
  if (!statePda || CONFIG.mode === "mock") return;
  try { const si = await connection.getAccountInfo(statePda); if (si?.data.length > 0) { const tb = si.data.readBigUInt64LE(8+32*3+8*5), tm = si.data.readBigUInt64LE(8+32*3+8*6); if (gse.totalBurned) gse.totalBurned.textContent = (Number(tb)/1e9).toLocaleString(undefined,{maximumFractionDigits:1}); if (gse.totalMinted) gse.totalMinted.textContent = (Number(tm)/1e9).toLocaleString(undefined,{maximumFractionDigits:1}); }
    const xm = new PublicKey(CONFIG.x1xMint); const mi = await getMint(connection, xm); if (gse.x1xSupply) gse.x1xSupply.textContent = (Number(mi.supply)/1e9).toLocaleString(undefined,{maximumFractionDigits:1});
  } catch {}
}

// ═══════════════════════════════════════════════════════════════
// GAME FLOW
// ═══════════════════════════════════════════════════════════════

function getRewardEstimate() {
  return { agi: waveAgiBurn(game.wave), x1x: waveX1xMint(game.wave) };
}

function resetToMenu() {
  game.phase = "menu"; game.wave = 1; game.timer = 0; game.totalTime = 0; game.score = 0;
  game.totalAgiBurned = 0; game.totalX1xMinted = 0; game.level = null; game.effects = []; game.shake = 0;
  game.sessionStarted = false;
  ui.overlay.classList.remove("hidden"); ui.overlayTitle.textContent = "MoltRunner Reloaded"; ui.overlaySubtitle.textContent = "Collect all X1X cores · Climb · Reach the exit";
  ui.claimBtn.disabled = true; ui.startBtn.disabled = !wallet && !TEST_MODE; ui.startBtn.textContent = "Start Game";
  setStatus(wallet || TEST_MODE ? "Ready! Press Start Game." : "Connect wallet to start."); updateHUD();
}

function startWave() {
  game.level = generateLevel(game.wave);
  game.phase = "playing"; game.timer = 0; game.effects = []; game.shake = 0;
  game.player.x = game.level.startX; game.player.y = game.level.startY;
  game.player.vx = 0; game.player.vy = 0; game.player.grounded = false; game.player.onLadder = false; game.player.facingRight = true;
  game.waveAnnounce = { text: `WAVE ${game.wave}`, alpha: 1, timer: 2.5 };
  ui.overlay.classList.add("hidden"); ui.claimBtn.disabled = true;
  sfxWaveStart(); setStatus(`Wave ${game.wave} — ${waveAgiBurn(game.wave)} AGI → ${waveX1xMint(game.wave)} X1X`); updateHUD();
}

async function beginGame() {
  if (startingGame) return; if (!wallet && !TEST_MODE) { showToast("Connect wallet first."); return; }
  startingGame = true; unlockAudio();
  
  // Only start on-chain session at Wave 1 (claim_wave keeps session active between waves)
  if (!game.sessionStarted && wallet && CONFIG.mode !== "mock" && CONFIG.gameProgramId) {
    ui.startBtn.disabled = true;
    let sessionOk = false;
    for (let attempt = 0; attempt < 10; attempt++) {
      showClaimingOverlay("Starting session...", attempt > 0 ? `Cooldown... retry ${attempt}/10` : "Approve in wallet");
      try {
        const ok = await startSessionOnChain();
        if (ok) { sessionOk = true; break; }
        else { hideClaimingOverlay(); showToast("Session cancelled."); ui.startBtn.disabled = false; startingGame = false; return; }
      } catch (e) {
        const msg = e.message || "";
        if (msg.includes("cooldown") || msg.includes("0x1779") || msg.includes("6009")) {
          showClaimingOverlay("Session cooldown...", `Waiting... (${(10 - attempt) * 5}s)`);
          await new Promise(r => setTimeout(r, 5000));
          continue;
        } else if (msg.includes("already in use")) {
          sessionOk = true; break;
        } else if (msg.includes("rejected")) {
          hideClaimingOverlay(); showToast("Cancelled."); ui.startBtn.disabled = false; startingGame = false; return;
        } else {
          console.error("Session error:", e);
          sessionOk = true; break;
        }
      }
    }
    hideClaimingOverlay();
    if (!sessionOk) { showToast("Could not start session. Try again."); ui.startBtn.disabled = false; startingGame = false; return; }
    game.sessionStarted = true;
  } else if (!game.sessionStarted) {
    game.sessionStarted = true;
  }
  
  startWave(); startingGame = false;
}

function dieAndReset() {
  game.phase = "dead"; sfxDeath(); game.shake = 1;
  if (navigator.vibrate) navigator.vibrate([18, 40, 18]);
  addImpact(game.player.x + PLAYER_W / 2, game.player.y + PLAYER_H);
  
  ui.overlay.classList.remove("hidden"); ui.overlayTitle.textContent = "Game Over";
  ui.overlaySubtitle.textContent = `Reached Wave ${game.wave} · Score: ${Math.floor(game.score)}`;
  ui.claimBtn.disabled = true;
  ui.startBtn.disabled = false; ui.startBtn.textContent = "Start Game";
  game.wave = 1; game.sessionStarted = false;
  setStatus("Game Over. Press Start Game to try again.");
}

function completeWave() {
  game.phase = "waveComplete"; sfxWaveComplete();
  game.score += game.wave * 100;
  
  const agi = waveAgiBurn(game.wave);
  const x1x = waveX1xMint(game.wave);
  
  game.waveAnnounce = { text: `WAVE ${game.wave} COMPLETE!`, alpha: 1, timer: 3 };
  ui.overlay.classList.remove("hidden"); ui.overlayTitle.textContent = `Wave ${game.wave} Complete!`;
  ui.overlaySubtitle.textContent = `Burn ${agi} AGI → Mint ${x1x} X1X`;
  ui.claimBtn.disabled = false;
  ui.startBtn.textContent = "Claim & Continue"; ui.startBtn.disabled = true; // Must claim first
  setStatus(`Wave ${game.wave} complete! Claim your rewards.`); updateHUD();
}

// ═══════════════════════════════════════════════════════════════
// CLAIM
// ═══════════════════════════════════════════════════════════════

async function claimRewards() {
  if (!wallet && !TEST_MODE) { showToast("Connect wallet first."); return; }
  // claim_wave: send wave number, program calculates burn/mint
  const waveNum = game.wave;
  const x1xEst = waveX1xMint(waveNum);
  const agiEst = waveAgiBurn(waveNum);
  if (TEST_MODE || CONFIG.mode === "mock") { showToast(`Mock: Wave ${game.wave} → ${x1xEst.toFixed(1)} X1X!`); afterClaim(x1xEst); return; }
  if (!CONFIG.gameProgramId || !CONFIG.x1xMint) { showToast("Program not configured."); return; }
  ui.claimBtn.disabled = true;
  try {
    showClaimingOverlay("Claiming rewards...", "Approve in wallet");
    const wk = wallet.publicKey instanceof PublicKey ? wallet.publicKey : new PublicKey(wallet.publicKey.toString());
    if (!agiAta || !statePda || !sessionPda || !x1xAta) {
      hideClaimingOverlay(); showToast("Missing accounts — refresh and try again."); ui.claimBtn.disabled = false;
      console.error("Claim missing:", { agiAta: !!agiAta, statePda: !!statePda, sessionPda: !!sessionPda, x1xAta: !!x1xAta });
      return;
    }
    const ixData = buildClaimWaveIxData(waveNum);
    const pid = new PublicKey(CONFIG.gameProgramId), am = new PublicKey(CONFIG.agiMint), xm = new PublicKey(CONFIG.x1xMint);

    console.log("=== CLAIM DEBUG ===");
    console.log("Wave:", waveNum, "| Burn:", agiEst, "AGI | Mint:", x1xEst, "X1X");
    console.log("Play time:", game.timer.toFixed(1), "sec");
    console.log("ixData (hex):", Array.from(ixData).map(b => b.toString(16).padStart(2, '0')).join(''));
    console.log("Accounts:", {
      state: statePda.toString(),
      session: sessionPda.toString(),
      player: wk.toString(),
      agiMint: am.toString(),
      agiAta: agiAta.toString(),
      x1xMint: xm.toString(),
      x1xAta: x1xAta.toString(),
      tokenProgram: TOKEN_PROGRAM_ID.toString(),
    });
    console.log("AGI token program (detected):", agiTokenProgram?.toString());
    console.log("X1X ATA exists:", x1xAtaExists);

    const tx = new Transaction();
    if (!x1xAtaExists) {
      console.log("Adding X1X ATA creation instruction");
      tx.add(createAssociatedTokenAccountInstruction(wk, x1xAta, wk, xm, TOKEN_PROGRAM_ID, ASSOCIATED_TOKEN_PROGRAM_ID));
    }
    tx.add(new TransactionInstruction({ programId: pid,
      keys: [
        { pubkey: statePda, isSigner: false, isWritable: true },
        { pubkey: sessionPda, isSigner: false, isWritable: true },
        { pubkey: wk, isSigner: true, isWritable: true },
        { pubkey: am, isSigner: false, isWritable: true },
        { pubkey: agiAta, isSigner: false, isWritable: true },
        { pubkey: xm, isSigner: false, isWritable: true },
        { pubkey: x1xAta, isSigner: false, isWritable: true },
        { pubkey: agiTokenProgram || TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
        { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      ],
      data: ixData }));
    tx.feePayer = wk;
    const { blockhash } = await connection.getLatestBlockhash();
    tx.recentBlockhash = blockhash;

    showClaimingOverlay("Waiting for approval...", "Sign in wallet");
    const signed = await wallet.signTransaction(tx);
    console.log("TX signed, sending...");

    showClaimingOverlay("Sending...", "Please wait...");
    const sig = await connection.sendRawTransaction(signed.serialize(), { skipPreflight: false });
    console.log("TX sent:", sig);
    setStatus(`TX: ${sig.slice(0,12)}...`);

    showClaimingOverlay("Confirming...", `TX: ${sig.slice(0,8)}...`);
    const confirmation = await connection.confirmTransaction(sig, "confirmed");
    console.log("TX confirmed:", confirmation);

    if (confirmation?.value?.err) {
      console.error("TX error:", confirmation.value.err);
      hideClaimingOverlay();
      showToast("Transaction failed on-chain. Check console.");
      ui.claimBtn.disabled = false;
      return;
    }

    hideClaimingOverlay();
    console.log("=== CLAIM SUCCESS ===");
    afterClaim(x1xEst);
  } catch (e) {
    console.error("Claim error:", e);
    console.error("Error logs:", e.logs || "none");
    hideClaimingOverlay();
    const msg = e.message || "";
    const logs = (e.logs || []).join(" ");
    
    // Decode Anchor custom errors
    // Match both decimal (6008) and hex (0x1778) custom error codes
    const hexMatch = msg.match(/0x([0-9a-f]+)/i) || logs.match(/0x([0-9a-f]+)/i);
    const decMatch = msg.match(/Error Number: (\d+)/i) || logs.match(/Error Number: (\d+)/i);
    const customMatch = decMatch || hexMatch;
    const anchorErrors = {
      6000: "Invalid jumps", 6001: "Too many jumps (max 2000)",
      6002: "Math overflow", 6003: "Max X1X supply exceeded",
      6004: "Invalid curve params", 6005: "No active session — start game first",
      6006: "Session already claimed — start new game", 6007: "Invalid session",
      6008: "Play time too short for rewards", 6009: "Session cooldown — wait 30s"
    };
    
    if (msg.includes("rejected") || msg.includes("User rejected")) {
      showToast("Transaction cancelled.");
    } else if (customMatch) {
      const code = decMatch ? parseInt(decMatch[1]) : parseInt(hexMatch[1], 16);
      const desc = anchorErrors[code] || (code === 1 ? "Not enough AGI tokens to burn" : `Program error ${code}`);
      showToast(`Error: ${desc}`);
      console.error(`Anchor error ${code}: ${desc}`);
    } else if (msg.includes("0x0") || msg.includes("error: 0")) {
      showToast("Program error 0 — instruction not recognized. Program may need redeployment.");
      console.error("Raw error:", msg, "\nLogs:", logs);
    } else if (msg.includes("0x1")) {
      showToast("Not enough AGI tokens to burn. Get more AGI and try again.");
    } else {
      showToast(`Claim failed: ${msg.slice(0, 100)}`);
      console.error("Full claim error message:", msg, "\nLogs:", logs);
    }
    ui.claimBtn.disabled = false;
  }
}

function afterClaim(amt) {
  cachedSessionCheck = null; x1xAtaExists = true;
  // Session stays active on-chain (claim_wave resets start_slot, doesn't mark claimed)
  // So sessionStarted stays true — no need for new start_session between waves
  game.totalAgiBurned += waveAgiBurn(game.wave);
  game.totalX1xMinted += waveX1xMint(game.wave);
  showRewardNotification(amt); updateGlobalStats();
  
  // Advance to next wave
  game.wave++;
  const nextAgi = waveAgiBurn(game.wave);
  const nextX1x = waveX1xMint(game.wave);
  ui.claimBtn.disabled = true; ui.startBtn.textContent = "Next Wave →"; ui.startBtn.disabled = false;
  ui.overlayTitle.textContent = `Wave ${game.wave} Ready`;
  ui.overlaySubtitle.textContent = `Next: Burn ${nextAgi} AGI → Mint ${nextX1x} X1X`;
  setStatus(`Claimed! Ready for Wave ${game.wave}.`);
  updateHUD();
}

// ═══════════════════════════════════════════════════════════════
// PLAYER PHYSICS
// ═══════════════════════════════════════════════════════════════

function isOnLadder(px, py, pw, ph) {
  if (!game.level) return false;
  const cx = px + pw / 2;
  for (const L of game.level.ladders) {
    if (cx > L.x + 4 && cx < L.x + L.w - 4 && py + ph > L.y + 4 && py < L.y + L.h) return true;
  }
  return false;
}

function isOnLadderTop(px, py, pw, ph) {
  if (!game.level) return false;
  const cx = px + pw / 2;
  for (const L of game.level.ladders) {
    if (cx > L.x + 4 && cx < L.x + L.w - 4 && Math.abs(py + ph - L.y) < 8) return true;
  }
  return false;
}

function updatePlayer(dt) {
  const p = game.player;
  const lv = game.level;
  if (!lv) return;
  
  const onLadder = isOnLadder(p.x, p.y, PLAYER_W, PLAYER_H);
  
  // === LADDER MOVEMENT ===
  if (onLadder && (game.keys.up || game.keys.down)) {
    p.onLadder = true;
  }
  if (p.onLadder && !onLadder) {
    p.onLadder = false;
  }
  
  if (p.onLadder) {
    // Climbing
    p.vy = 0;
    if (game.keys.up) { p.y -= CLIMB_SPEED * dt; game.climbSoundTimer += dt; if (game.climbSoundTimer > 0.2) { sfxClimb(); game.climbSoundTimer = 0; } }
    if (game.keys.down) { p.y += CLIMB_SPEED * dt; game.climbSoundTimer += dt; if (game.climbSoundTimer > 0.2) { sfxClimb(); game.climbSoundTimer = 0; } }
    
    // Horizontal on ladder
    p.vx = 0;
    if (game.keys.left) { p.vx = -MOVE_SPEED * 0.5; p.facingRight = false; }
    if (game.keys.right) { p.vx = MOVE_SPEED * 0.5; p.facingRight = true; }
    p.x += p.vx * dt;
    
    // Jump off ladder
    if (game.keys.jumpJustPressed) {
      p.onLadder = false;
      p.vy = JUMP_VEL;
      p.grounded = false;
      game.totalJumps++;
      sfxJump();
      addDust(p.x + PLAYER_W / 2, p.y + PLAYER_H);
      game.keys.jumpJustPressed = false;
    }
    
    // Platform collision while climbing
    for (const pl of lv.platforms) {
      if (p.x + PLAYER_W > pl.x && p.x < pl.x + pl.w) {
        // Stop at top of platform (don't go through)
        if (game.keys.up && p.y + PLAYER_H <= pl.y + pl.h + 4 && p.y + PLAYER_H >= pl.y) {
          p.y = pl.y - PLAYER_H;
          p.grounded = true;
          p.onLadder = false;
        }
      }
    }
  } else {
    // === NORMAL MOVEMENT ===
    p.vx = 0;
    if (game.keys.left) { p.vx = -MOVE_SPEED; p.facingRight = false; }
    if (game.keys.right) { p.vx = MOVE_SPEED; p.facingRight = true; }
    
    // Jump — only on explicit press, not held
    if (game.keys.jumpJustPressed && p.grounded) {
      p.vy = JUMP_VEL;
      p.grounded = false;
      game.totalJumps++;
      sfxJump();
      addDust(p.x + PLAYER_W / 2, p.y + PLAYER_H);
      game.keys.jumpJustPressed = false;
    }
    
    // Down to enter ladder
    if (game.keys.down && p.grounded) {
      const below = isOnLadder(p.x, p.y + 4, PLAYER_W, PLAYER_H + 4);
      if (below) { p.onLadder = true; p.grounded = false; p.y += 6; }
    }
    
    // Gravity
    if (!p.grounded) {
      p.vy += GRAVITY * dt;
      if (p.vy > 800) p.vy = 800;
    }
    
    // Move X
    p.x += p.vx * dt;
    
    // Clamp to screen
    if (p.x < 0) p.x = 0;
    if (p.x + PLAYER_W > canvas.width) p.x = canvas.width - PLAYER_W;
    
    // Move Y
    const prevGrounded = p.grounded;
    p.grounded = false;
    p.y += p.vy * dt;
    
    // Platform collision
    for (const pl of lv.platforms) {
      if (p.x + PLAYER_W > pl.x + 2 && p.x < pl.x + pl.w - 2) {
        // Landing on top
        if (p.vy >= 0 && p.y + PLAYER_H >= pl.y && p.y + PLAYER_H <= pl.y + (pl.isGround ? pl.h : 14) + p.vy * dt + 4) {
          p.y = pl.y - PLAYER_H;
          p.vy = 0;
          p.grounded = true;
        }
      }
    }
    
    // Fall off screen
    if (p.y > canvas.height + 50) { dieAndReset(); return; }
  }
  
  // Always clear jumpJustPressed at end of frame
  game.keys.jumpJustPressed = false;
  
  // === COLLECT CORES ===
  for (const core of lv.cores) {
    if (core.collected) continue;
    if (p.x + PLAYER_W > core.x - CORE_SIZE / 2 && p.x < core.x + CORE_SIZE / 2 &&
        p.y + PLAYER_H > core.y - CORE_SIZE / 2 && p.y < core.y + CORE_SIZE / 2) {
      core.collected = true;
      sfxCollect();
      addCollectBurst(core.x, core.y);
      if (lv.cores.every(c => c.collected) && !lv.exit.active) {
        lv.exit.active = true;
        sfxExitOpen();
        showToast("All cores collected! Reach the exit!");
      }
      updateHUD();
    }
  }
  
  // === CHECK EXIT ===
  if (lv.exit.active) {
    const e = lv.exit;
    if (p.x + PLAYER_W > e.x && p.x < e.x + e.w && p.y + PLAYER_H > e.y && p.y < e.y + e.h) {
      completeWave(); return;
    }
  }
  
  // === ENEMY COLLISION ===
  for (const en of lv.enemies) {
    const ex = en.x - en.w / 2, ey = en.y - en.h / 2;
    if (p.x + PLAYER_W - 3 > ex && p.x + 3 < ex + en.w && p.y + PLAYER_H - 3 > ey && p.y + 3 < ey + en.h) {
      dieAndReset(); return;
    }
  }
}

// ═══════════════════════════════════════════════════════════════
// ENEMY AI — Patrol + Chase via ladders
// ═══════════════════════════════════════════════════════════════

function updateEnemies(dt) {
  if (!game.level) return;
  const px = game.player.x + PLAYER_W / 2;
  const py = game.player.y + PLAYER_H / 2;
  const diffTier = Math.floor((game.wave - 1) / 2);
  const chaseRange = 180 + game.wave * 30; // Gets more aggressive each wave
  
  for (const en of game.level.enemies) {
    const dist = Math.abs(en.x - px);
    
    if (en.onLadder && en.ladderTarget) {
      // Climbing a ladder
      const targetY = en.ladderTarget.y;
      const climbDir = targetY < en.y ? -1 : 1;
      en.y += climbDir * en.speed * 0.7 * dt;
      
      // Reached target floor?
      if (Math.abs(en.y - targetY) < 4) {
        en.y = targetY;
        en.onLadder = false;
        en.ladderTarget = null;
        // Update patrol bounds to new platform
        const newPlat = findPlatformAt(en.x, en.y + en.h / 2 + 4);
        if (newPlat) {
          en.patrolLeft = newPlat.x + 10;
          en.patrolRight = newPlat.x + newPlat.w - 10;
          en.currentPlatform = newPlat;
        }
      }
    } else {
      // Patrol
      en.x += en.speed * en.dir * dt;
      if (en.x >= en.patrolRight) { en.x = en.patrolRight; en.dir = -1; }
      if (en.x <= en.patrolLeft) { en.x = en.patrolLeft; en.dir = 1; }
      
      // Chase: if player is nearby AND on a different floor, try to use a ladder
      en.chaseTimer -= dt;
      if (en.chaseTimer <= 0 && dist < chaseRange && game.wave >= 3) {
        en.chaseTimer = 1.5 + Math.random(); // Don't check too often
        
        const playerAbove = py < en.y - TILE;
        const playerBelow = py > en.y + TILE;
        
        if (playerAbove || playerBelow) {
          // Find nearest ladder
          const ladder = findNearestLadder(en.x, en.y, playerAbove ? "up" : "down");
          if (ladder && Math.abs(ladder.x + ladder.w / 2 - en.x) < chaseRange) {
            // Move toward ladder first, then climb
            const ladderCx = ladder.x + ladder.w / 2;
            if (Math.abs(en.x - ladderCx) < 12) {
              // At ladder, start climbing
              en.onLadder = true;
              en.x = ladderCx;
              en.ladderTarget = { y: playerAbove ? ladder.y - en.h / 2 + 4 : ladder.y + ladder.h - en.h / 2 - 4 };
            } else {
              // Move toward ladder
              en.dir = ladderCx > en.x ? 1 : -1;
            }
          }
        } else {
          // Same floor: chase horizontally
          en.dir = px > en.x ? 1 : -1;
        }
      }
      
      // Keep on current platform (snap to surface)
      if (en.currentPlatform) {
        en.y = en.currentPlatform.y - en.h / 2 - (en.currentPlatform.isGround ? 0 : 1);
      }
    }
  }
}

function findPlatformAt(x, y) {
  if (!game.level) return null;
  for (const p of game.level.platforms) {
    if (x >= p.x && x <= p.x + p.w && Math.abs(y - p.y) < TILE) return p;
  }
  return null;
}

function findNearestLadder(x, y, direction) {
  if (!game.level) return null;
  let best = null, bestDist = Infinity;
  for (const L of game.level.ladders) {
    const valid = direction === "up" ? (L.y < y) : (L.y + L.h > y);
    if (!valid) continue;
    const d = Math.abs(L.x + L.w / 2 - x);
    if (d < bestDist) { bestDist = d; best = L; }
  }
  return best;
}

// ═══════════════════════════════════════════════════════════════
// EFFECTS
// ═══════════════════════════════════════════════════════════════
function addDust(x, y) { for (let i = 0; i < 5; i++) game.effects.push({ type: "dust", x: x + (Math.random()-.5)*10, y: y + Math.random()*3, vx: (Math.random()-.5)*50, vy: -20-Math.random()*30, r: 2+Math.random()*2, life: 0.35, max: 0.35 }); }
function addImpact(x, y) { for (let i = 0; i < 8; i++) game.effects.push({ type: "impact", x: x + (Math.random()-.5)*14, y: y + Math.random()*6, vx: (Math.random()-.5)*100, vy: -40-Math.random()*60, r: 2+Math.random()*2.5, life: 0.45, max: 0.45 }); }
function addCollectBurst(x, y) { for (let i = 0; i < 10; i++) { const a = (Math.PI*2*i)/10; game.effects.push({ type: "collect", x, y, vx: Math.cos(a)*(50+Math.random()*30), vy: Math.sin(a)*(50+Math.random()*30), r: 2+Math.random()*1.5, life: 0.4, max: 0.4, hue: 45+Math.random()*25 }); } }
function updateEffects(dt) { game.effects = game.effects.map(e => ({ ...e, x: e.x+e.vx*dt, y: e.y+e.vy*dt, vy: e.vy+100*dt, life: e.life-dt })).filter(e => e.life > 0); }

// ═══════════════════════════════════════════════════════════════
// RENDERING
// ═══════════════════════════════════════════════════════════════

function draw() {
  const W = canvas.width, H = canvas.height;
  ctx.clearRect(0, 0, W, H);
  
  const sx = game.shake > 0 ? (Math.random()-.5)*6*game.shake : 0;
  const sy = game.shake > 0 ? (Math.random()-.5)*5*game.shake : 0;
  if (game.shake > 0) game.shake *= 0.9;
  if (game.shake < 0.01) game.shake = 0;
  
  ctx.save();
  ctx.translate(sx, sy);
  
  // Background
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, "#0d0d1a");
  sky.addColorStop(0.5, "#131328");
  sky.addColorStop(1, "#1a1a2e");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);
  
  // Stars
  ctx.fillStyle = "rgba(255,255,255,0.4)";
  for (let i = 0; i < 30; i++) { ctx.beginPath(); ctx.arc((i*47+11)%W, (i*31+5)%(H*0.5), 0.6+(i%3)*0.4, 0, Math.PI*2); ctx.fill(); }
  
  if (game.level) {
    const lv = game.level;
    const t = performance.now() / 1000;
    
    // === LADDERS ===
    for (const L of lv.ladders) {
      // Side rails
      ctx.strokeStyle = "#8B6914";
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(L.x + 6, L.y); ctx.lineTo(L.x + 6, L.y + L.h); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(L.x + L.w - 6, L.y); ctx.lineTo(L.x + L.w - 6, L.y + L.h); ctx.stroke();
      
      // Rungs
      ctx.strokeStyle = "#A67C00";
      ctx.lineWidth = 2;
      const rungSpacing = 18;
      for (let ry = L.y + 10; ry < L.y + L.h; ry += rungSpacing) {
        ctx.beginPath(); ctx.moveTo(L.x + 6, ry); ctx.lineTo(L.x + L.w - 6, ry); ctx.stroke();
      }
    }
    
    // === PLATFORMS ===
    for (const p of lv.platforms) {
      if (p.isGround) {
        const grd = ctx.createLinearGradient(0, p.y, 0, p.y + p.h);
        grd.addColorStop(0, "#2d5016");
        grd.addColorStop(0.1, "#3a6b20");
        grd.addColorStop(1, "#1a3008");
        ctx.fillStyle = grd;
        ctx.fillRect(p.x, p.y, p.w, p.h);
        ctx.fillStyle = "#4caf50"; ctx.fillRect(p.x, p.y, p.w, 3);
        ctx.fillStyle = "#66bb6a"; ctx.fillRect(p.x, p.y, p.w, 1.5);
      } else {
        const pg = ctx.createLinearGradient(0, p.y, 0, p.y + p.h);
        pg.addColorStop(0, "#5c6bc0"); pg.addColorStop(1, "#3949ab");
        ctx.fillStyle = pg;
        ctx.beginPath(); ctx.roundRect(p.x, p.y, p.w, p.h, 3); ctx.fill();
        ctx.fillStyle = "rgba(255,255,255,0.15)"; ctx.fillRect(p.x + 2, p.y, p.w - 4, 1.5);
        ctx.fillStyle = "rgba(0,0,0,0.25)"; ctx.fillRect(p.x + 3, p.y + p.h, p.w - 6, 2);
      }
    }
    
    // === EXIT PORTAL (3D vortex) ===
    const ex = lv.exit;
    const ecx = ex.x + ex.w / 2, ecy = ex.y + ex.h / 2;
    const glow = ex.active ? 0.6 + Math.sin(t * 4) * 0.3 : 0.1;
    const activeColor = ex.active ? [127, 255, 110] : [80, 80, 100];
    const ac = activeColor;
    
    ctx.save();
    
    // Outer energy field
    if (ex.active) {
      ctx.shadowColor = `rgba(${ac[0]},${ac[1]},${ac[2]},0.5)`;
      ctx.shadowBlur = 20 * glow;
    }
    
    // Portal frame (3D arch)
    const frameW = ex.w * 0.6, frameH = ex.h * 0.5;
    ctx.strokeStyle = `rgba(${ac[0]},${ac[1]},${ac[2]},${glow * 0.8})`;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(ecx, ecy - frameH * 0.1, frameW, frameH, 0, 0, Math.PI * 2);
    ctx.stroke();
    
    // Inner vortex rings (3D depth effect)
    for (let ring = 3; ring >= 0; ring--) {
      const ringScale = 0.3 + ring * 0.18;
      const ringAlpha = (0.15 + ring * 0.08) * glow;
      const ringAngle = t * (1.5 + ring * 0.4) * (ring % 2 === 0 ? 1 : -1);
      
      ctx.strokeStyle = `rgba(${ac[0]},${ac[1]},${ac[2]},${ringAlpha})`;
      ctx.lineWidth = 2 - ring * 0.3;
      ctx.beginPath();
      ctx.ellipse(ecx, ecy - frameH * 0.1, frameW * ringScale, frameH * ringScale, ringAngle, 0, Math.PI * 2);
      ctx.stroke();
    }
    
    // Center bright core
    if (ex.active) {
      const coreGrd = ctx.createRadialGradient(ecx, ecy - frameH * 0.1, 0, ecx, ecy - frameH * 0.1, frameW * 0.3);
      coreGrd.addColorStop(0, `rgba(200, 255, 200, ${0.5 * glow})`);
      coreGrd.addColorStop(0.5, `rgba(${ac[0]},${ac[1]},${ac[2]},${0.2 * glow})`);
      coreGrd.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = coreGrd;
      ctx.beginPath(); ctx.ellipse(ecx, ecy - frameH * 0.1, frameW * 0.35, frameH * 0.35, 0, 0, Math.PI * 2); ctx.fill();
      
      // Orbiting particles
      for (let i = 0; i < 5; i++) {
        const pa = t * 2.5 + (i * Math.PI * 2) / 5;
        const pr = frameW * (0.35 + Math.sin(t * 1.5 + i) * 0.1);
        const px = ecx + Math.cos(pa) * pr;
        const py = ecy - frameH * 0.1 + Math.sin(pa) * frameH * 0.3;
        ctx.fillStyle = `rgba(${ac[0]},${ac[1]},${ac[2]},${0.6 * glow})`;
        ctx.beginPath(); ctx.arc(px, py, 2, 0, Math.PI * 2); ctx.fill();
      }
    }
    
    ctx.shadowBlur = 0;
    
    // Label
    ctx.font = "bold 10px 'Space Grotesk',sans-serif"; ctx.textAlign = "center";
    ctx.fillStyle = ex.active ? `rgba(${ac[0]},${ac[1]},${ac[2]},0.9)` : "rgba(120,120,120,0.35)";
    ctx.fillText(ex.active ? "⟐ EXIT ⟐" : "🔒 LOCKED", ecx, ex.y - 8);
    ctx.textAlign = "left";
    ctx.restore();
    
    // === CORES (3D spinning X1X coins with quantum orbits) ===
    for (const core of lv.cores) {
      if (core.collected) continue;
      const bob = Math.sin(t * 2.5 + core.bobOffset) * 3;
      const cx = core.x, cy = core.y + bob;
      const pulse = 0.8 + Math.sin(t * 3 + core.bobOffset) * 0.2;
      const r = CORE_SIZE / 2;
      
      // 3D spin: coin width oscillates to simulate rotation
      const spinPhase = t * 1.8 + core.bobOffset;
      const scaleX = Math.cos(spinPhase); // -1 to 1 for flip effect
      const absScaleX = Math.abs(scaleX);
      const isFront = scaleX >= 0;
      
      // Soft outer glow
      ctx.save();
      ctx.shadowColor = "rgba(255, 200, 50, 0.6)";
      ctx.shadowBlur = 12 * pulse;
      ctx.fillStyle = `rgba(255, 200, 50, ${0.12 * pulse})`;
      ctx.beginPath(); ctx.ellipse(cx, cy, r + 8, r + 8, 0, 0, Math.PI * 2); ctx.fill();
      ctx.shadowBlur = 0;
      
      // Coin body (3D: ellipse squashed on X for spin)
      const coinW = Math.max(r * absScaleX, 3); // Min width so it doesn't vanish
      
      // Back edge (darker, visible when turning)
      if (!isFront) {
        const edgeGrd = ctx.createLinearGradient(cx - coinW, cy - r, cx + coinW, cy + r);
        edgeGrd.addColorStop(0, "#8B6914"); edgeGrd.addColorStop(0.5, "#A67C00"); edgeGrd.addColorStop(1, "#6B4F00");
        ctx.fillStyle = edgeGrd;
        ctx.beginPath(); ctx.ellipse(cx, cy, coinW + 2, r, 0, 0, Math.PI * 2); ctx.fill();
      }
      
      // Main coin face
      const coinGrd = ctx.createRadialGradient(cx - coinW * 0.2, cy - r * 0.2, 0, cx, cy, r);
      if (isFront) {
        coinGrd.addColorStop(0, "#FFF8DC");
        coinGrd.addColorStop(0.3, "#FFD700");
        coinGrd.addColorStop(0.7, "#DAA520");
        coinGrd.addColorStop(1, "#B8860B");
      } else {
        coinGrd.addColorStop(0, "#DAA520");
        coinGrd.addColorStop(0.5, "#B8860B");
        coinGrd.addColorStop(1, "#8B6914");
      }
      ctx.fillStyle = coinGrd;
      ctx.beginPath(); ctx.ellipse(cx, cy, coinW, r, 0, 0, Math.PI * 2); ctx.fill();
      
      // Coin rim (3D edge)
      ctx.strokeStyle = `rgba(184, 134, 11, ${0.6 * pulse})`;
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.ellipse(cx, cy, coinW, r, 0, 0, Math.PI * 2); ctx.stroke();
      
      // "X1X" text + quantum orbits (only when face is visible enough)
      if (absScaleX > 0.35) {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.scale(scaleX, 1); // Flip with coin
        
        // Quantum orbital rings
        ctx.strokeStyle = `rgba(184, 134, 11, ${0.5 * absScaleX})`;
        ctx.lineWidth = 1;
        // Ring 1 (tilted)
        ctx.beginPath(); ctx.ellipse(0, 0, r * 0.7, r * 0.35, Math.PI * 0.15, 0, Math.PI * 2); ctx.stroke();
        // Ring 2 (tilted other way)
        ctx.beginPath(); ctx.ellipse(0, 0, r * 0.7, r * 0.35, -Math.PI * 0.15, 0, Math.PI * 2); ctx.stroke();
        // Ring 3 (horizontal)
        ctx.beginPath(); ctx.ellipse(0, 0, r * 0.65, r * 0.2, 0, 0, Math.PI * 2); ctx.stroke();
        
        // Orbiting electron dots
        for (let i = 0; i < 3; i++) {
          const orbitAngle = t * 3 + (i * Math.PI * 2) / 3;
          const ox = Math.cos(orbitAngle) * r * 0.6;
          const oy = Math.sin(orbitAngle) * r * 0.28;
          ctx.fillStyle = `rgba(255, 230, 100, ${0.7 * absScaleX})`;
          ctx.beginPath(); ctx.arc(ox, oy, 1.8, 0, Math.PI * 2); ctx.fill();
        }
        
        // "X1X" label
        ctx.fillStyle = `rgba(30, 20, 0, ${0.85 * absScaleX})`;
        ctx.font = `bold ${Math.floor(r * 0.65)}px 'Space Grotesk',sans-serif`;
        ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.fillText("X1X", 0, 1);
        
        ctx.restore();
      }
      
      // Top shine highlight
      ctx.fillStyle = `rgba(255, 255, 255, ${0.35 * absScaleX * pulse})`;
      ctx.beginPath(); ctx.ellipse(cx - coinW * 0.15, cy - r * 0.35, coinW * 0.3, r * 0.2, -0.2, 0, Math.PI * 2); ctx.fill();
      
      ctx.restore();
    }
    
    // === ENEMIES ===
    for (const en of lv.enemies) {
      const bobble = en.onLadder ? 0 : Math.sin(t * 6 + en.bobOffset) * 1.5;
      if (en.kind === "orb") drawDroneEnemy(en.x, en.y + bobble, en.w, en.h, t);
      else drawBoxEnemy(en.x, en.y + bobble, en.w, en.h, t, en.dir);
    }
    
    // === PLAYER ===
    const p = game.player;
    const legAnim = (p.grounded || p.onLadder) && (Math.abs(game.keys.left ? -1 : game.keys.right ? 1 : 0) > 0) ? Math.sin(t * 10) * 5 : 0;
    drawPixelClaw(ctx, p.x, p.y, legAnim, p.facingRight);
    
    // === EFFECTS ===
    for (const e of game.effects) {
      const alpha = e.life / e.max;
      if (e.type === "collect") ctx.fillStyle = `hsla(${e.hue||45},100%,60%,${alpha})`;
      else if (e.type === "impact") ctx.fillStyle = `rgba(255,70,70,${alpha*0.7})`;
      else ctx.fillStyle = `rgba(160,140,100,${alpha*0.5})`;
      ctx.beginPath(); ctx.arc(e.x, e.y, e.r * alpha, 0, Math.PI * 2); ctx.fill();
    }
  }
  
  // === CANVAS HUD ===
  if (game.phase === "playing" && game.level) {
    // Show wave reward top-right
    ctx.font = "600 12px 'JetBrains Mono',monospace";
    ctx.textAlign = "right"; ctx.fillStyle = "rgba(255,215,0,0.7)";
    ctx.fillText(`🔥${waveAgiBurn(game.wave)} AGI → ${waveX1xMint(game.wave)} X1X`, W - 12, 20);
    
    const collected = game.level.cores.filter(c => c.collected).length, total = game.level.cores.length;
    ctx.textAlign = "center"; ctx.font = "600 14px 'Space Grotesk',sans-serif";
    ctx.fillStyle = collected === total ? "rgba(127,255,110,0.9)" : "rgba(255,215,0,0.85)";
    ctx.fillText(`✦ ${collected}/${total}`, W / 2, 20);
    
    ctx.textAlign = "left"; ctx.fillStyle = "rgba(255,255,255,0.65)"; ctx.font = "600 14px 'Space Grotesk',sans-serif";
    ctx.fillText(`Wave ${game.wave}`, 12, 20);
  }
  
  // Wave announcement
  if (game.waveAnnounce.alpha > 0) {
    ctx.save(); ctx.globalAlpha = game.waveAnnounce.alpha;
    ctx.font = "bold 42px 'Space Grotesk',sans-serif"; ctx.textAlign = "center";
    ctx.fillStyle = "rgba(0,0,0,0.4)"; ctx.fillText(game.waveAnnounce.text, W/2+2, H/2+2);
    ctx.fillStyle = "#7fff6e"; ctx.fillText(game.waveAnnounce.text, W/2, H/2);
    ctx.textAlign = "left"; ctx.restore();
  }
  
  // Menu idle
  if (!game.level) {
    ctx.font = "bold 22px 'Space Grotesk',sans-serif"; ctx.textAlign = "center";
    ctx.fillStyle = "rgba(127,255,110,0.5)"; ctx.fillText("MoltRunner Reloaded", W/2, H/2-16);
    ctx.font = "13px 'Space Grotesk',sans-serif"; ctx.fillStyle = "rgba(255,255,255,0.35)";
    ctx.fillText("Connect wallet & press Start", W/2, H/2+8); ctx.textAlign = "left";
  }
  
  ctx.restore();
}

function drawDroneEnemy(x, y, w, h, t) {
  const cx = x, cy = y;
  ctx.fillStyle = "rgba(147,51,234,0.2)"; ctx.beginPath(); ctx.ellipse(cx, cy, w/2+3, h/2+3, 0, 0, Math.PI*2); ctx.fill();
  const g = ctx.createRadialGradient(cx, cy-2, 0, cx, cy, w/2); g.addColorStop(0, "#a855f7"); g.addColorStop(1, "#6b21a8");
  ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(cx, cy, w/2, h/2, 0, 0, Math.PI*2); ctx.fill();
  ctx.fillStyle = "#ff0000"; ctx.shadowColor = "#ff0000"; ctx.shadowBlur = 5;
  ctx.beginPath(); ctx.ellipse(cx-4, cy-1, 2.5, 3.5, 0, 0, Math.PI*2); ctx.ellipse(cx+4, cy-1, 2.5, 3.5, 0, 0, Math.PI*2); ctx.fill(); ctx.shadowBlur = 0;
  ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(cx-5, cy-3, 1, 0, Math.PI*2); ctx.arc(cx+3, cy-3, 1, 0, Math.PI*2); ctx.fill();
  ctx.strokeStyle = "#a855f7"; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(cx, cy-h/2); ctx.lineTo(cx, cy-h/2-4); ctx.stroke();
  ctx.fillStyle = "#ff0000"; ctx.beginPath(); ctx.arc(cx, cy-h/2-5, 2, 0, Math.PI*2); ctx.fill();
}

function drawBoxEnemy(x, y, w, h, t, dir) {
  const rx = x - w / 2, ry = y - h / 2;
  ctx.fillStyle = "rgba(0,0,0,0.12)"; ctx.beginPath(); ctx.ellipse(x, y + h / 2 + 3, w / 2 + 1, 2.5, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#374151"; ctx.fillRect(rx + w * 0.2, ry + h - 1, 4, 5); ctx.fillRect(rx + w * 0.6, ry + h - 1, 4, 5);
  const bg = ctx.createLinearGradient(rx, ry, rx, ry + h); bg.addColorStop(0, "#6b7280"); bg.addColorStop(1, "#374151");
  ctx.fillStyle = bg; ctx.beginPath(); ctx.roundRect(rx, ry, w, h, 4); ctx.fill();
  ctx.fillStyle = "#1f2937"; ctx.beginPath(); ctx.roundRect(rx + 3, ry + 3, w - 6, h * 0.5, 2); ctx.fill();
  ctx.fillStyle = "#fbbf24"; ctx.shadowColor = "#fbbf24"; ctx.shadowBlur = 3;
  ctx.beginPath(); ctx.arc(rx + w * 0.3, ry + h * 0.28, 2.5, 0, Math.PI * 2); ctx.arc(rx + w * 0.7, ry + h * 0.28, 2.5, 0, Math.PI * 2); ctx.fill(); ctx.shadowBlur = 0;
  ctx.strokeStyle = "#ef4444"; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(rx + w * 0.3, ry + h * 0.48); ctx.lineTo(rx + w * 0.5, ry + h * 0.43); ctx.lineTo(rx + w * 0.7, ry + h * 0.48); ctx.stroke();
  ctx.fillStyle = "#ef4444"; ctx.beginPath(); ctx.arc(x, ry - 4, 2.5, 0, Math.PI * 2); ctx.fill();
}

function drawPixelClaw(ctx, x, y, leg = 0, right = true) {
  const s = 2.8;
  ctx.save();
  if (!right) { ctx.translate(x + PLAYER_W, 0); ctx.scale(-1, 1); x = 0; }
  const shape = ["0011111100","0111111110","1111111111","1111111111","1111111111","1111111111","0111111110","0011111100"];
  shape.forEach((row, ry) => { for (let rx = 0; rx < row.length; rx++) { if (row[rx] === "1") { ctx.fillStyle = ry <= 2 ? "#ff5c7a" : ry >= 6 ? "#c1121f" : "#ef233c"; ctx.fillRect(x + rx * s, y + ry * s, s + 0.5, s + 0.5); } } });
  ctx.fillStyle = "#ef233c";
  ctx.fillRect(x - s, y + s * 3, s * 1.8, s * 1.8); ctx.fillRect(x + s * 9, y + s * 3, s * 1.8, s * 1.8);
  ctx.fillRect(x + s * 3, y - s * 1.3, s, s * 1.3); ctx.fillRect(x + s * 6, y - s * 1.3, s, s * 1.3);
  ctx.fillStyle = "#0f172a";
  ctx.fillRect(x + s * 3, y + s * 3, s * 2, s * 2); ctx.fillRect(x + s * 6, y + s * 3, s * 2, s * 2);
  ctx.fillStyle = "#fff";
  ctx.fillRect(x + s * 3.8, y + s * 3, s * 0.7, s * 0.7); ctx.fillRect(x + s * 6.8, y + s * 3, s * 0.7, s * 0.7);
  ctx.fillStyle = "rgba(255,180,193,0.45)";
  ctx.fillRect(x + s * 2, y + s * 5, s * 1, s * 0.6); ctx.fillRect(x + s * 6.5, y + s * 5, s * 1, s * 0.6);
  ctx.fillStyle = "#c1121f";
  ctx.fillRect(x + s * 3, y + s * 8, s * 1.8, s * 1.2); ctx.fillRect(x + s * (6 + leg / 7), y + s * 8, s * 1.8, s * 1.2);
  ctx.restore();
}

// ═══════════════════════════════════════════════════════════════
// HUD
// ═══════════════════════════════════════════════════════════════
function updateHUD() {
  if (ui.score) ui.score.textContent = Math.floor(game.score).toString();
  if (ui.agiBurned) ui.agiBurned.textContent = game.totalAgiBurned.toFixed(2);
  if (ui.x1xMinted) ui.x1xMinted.textContent = game.totalX1xMinted.toFixed(1);
  if (ui.waveDisplay) ui.waveDisplay.textContent = game.wave.toString();
  if (ui.timerDisplay) { const rem = Math.max(0, getWaveTime(game.wave)-game.timer); const m = Math.floor(rem/60), s = Math.floor(rem%60); ui.timerDisplay.textContent = `${m}:${s.toString().padStart(2,"0")}`; }
  if (ui.coreCount && game.level) { const c = game.level.cores.filter(c => c.collected).length, t = game.level.cores.length; ui.coreCount.textContent = `${c}/${t}`; }
}

function updateLeaderboard(score, addr) {
  if (!addr) return; const k = "moltrunner_lb"; const l = JSON.parse(localStorage.getItem(k)||"[]");
  l.push({ score, address: addr, wave: game.wave }); l.sort((a,b) => b.score-a.score); const top = l.slice(0,5);
  localStorage.setItem(k, JSON.stringify(top));
  if (ui.leaderboard) ui.leaderboard.innerHTML = top.map((t,i) => `<div class="lb-pill">#${i+1} ${formatAddress(t.address)} · ${t.score} (W${t.wave||1})</div>`).join("");
}
function initLeaderboard() {
  const l = JSON.parse(localStorage.getItem("moltrunner_lb")||"[]");
  if (ui.leaderboard) ui.leaderboard.innerHTML = l.map((t,i) => `<div class="lb-pill">#${i+1} ${formatAddress(t.address)} · ${t.score} (W${t.wave||1})</div>`).join("");
}

// ═══════════════════════════════════════════════════════════════
// RESIZE
// ═══════════════════════════════════════════════════════════════
let lastSize = { w: 0, h: 0 };
function resizeGame() {
  const rect = canvasWrap.getBoundingClientRect();
  const isPortrait = window.innerHeight > window.innerWidth;
  document.body.classList.toggle("portrait", isPortrait);
  let w, h;
  if (isPortrait) { h = rect.height; w = (h * 9) / 16; if (w > rect.width) { w = rect.width; h = (w * 16) / 9; }
  } else { w = rect.width; h = (w * 560) / 1280; if (h > rect.height) { h = rect.height; w = (h * 1280) / 560; } }
  w = Math.max(320, Math.floor(w)); h = Math.max(400, Math.floor(h));
  if (w === lastSize.w && h === lastSize.h) return;
  lastSize = { w, h }; canvas.width = w; canvas.height = h;
}

// ═══════════════════════════════════════════════════════════════
// INPUT
// ═══════════════════════════════════════════════════════════════
window.addEventListener("keydown", (e) => {
  if (e.code === "ArrowLeft" || e.key === "a") game.keys.left = true;
  if (e.code === "ArrowRight" || e.key === "d") game.keys.right = true;
  if (e.code === "ArrowUp" || e.key === "w") game.keys.up = true;
  if (e.code === "ArrowDown" || e.key === "s") game.keys.down = true;
  if (e.code === "Space") { e.preventDefault(); game.keys.jumpJustPressed = true; }
  if (e.key?.toLowerCase() === "f") { if (!document.fullscreenElement) document.documentElement.requestFullscreen?.(); else document.exitFullscreen?.(); }
});
window.addEventListener("keyup", (e) => {
  if (e.code === "ArrowLeft" || e.key === "a") game.keys.left = false;
  if (e.code === "ArrowRight" || e.key === "d") game.keys.right = false;
  if (e.code === "ArrowUp" || e.key === "w") game.keys.up = false;
  if (e.code === "ArrowDown" || e.key === "s") game.keys.down = false;
});

// Touch controls
["touchLeft","touchRight","touchJump","touchUp","touchDown"].forEach(id => {
  const el = ui[id]; if (!el) return;
  const key = id === "touchLeft" ? "left" : id === "touchRight" ? "right" : id === "touchUp" ? "up" : id === "touchDown" ? "down" : null;
  if (key) {
    el.addEventListener("pointerdown", (e) => { e.preventDefault(); game.keys[key] = true; });
    el.addEventListener("pointerup", () => game.keys[key] = false);
    el.addEventListener("pointerleave", () => game.keys[key] = false);
  }
  if (id === "touchJump") {
    el.addEventListener("pointerdown", (e) => { e.preventDefault(); game.keys.jumpJustPressed = true; unlockAudio(); });
  }
});

canvas.addEventListener("pointerdown", () => { if (!audioUnlocked) unlockAudio(); });

ui.connectBtn.addEventListener("click", connectWallet);
ui.startBtn.addEventListener("click", (e) => {
  e.stopPropagation(); unlockAudio();
  if (game.phase === "menu") { game.wave = 1; beginGame(); }
  else if (game.phase === "dead") { game.wave = 1; game.sessionStarted = false; beginGame(); }
  else if (game.phase === "waveComplete") { beginGame(); } // Next wave (after claim)
});
ui.claimBtn.addEventListener("click", () => claimRewards());

window.addEventListener("beforeunload", (e) => { if (game.phase === "playing" || game.phase === "waveComplete") { e.preventDefault(); e.returnValue = ""; } });

// ═══════════════════════════════════════════════════════════════
// GAME LOOP
// ═══════════════════════════════════════════════════════════════
let lastFrame = performance.now();
function loop(now) {
  const dt = Math.min(0.033, (now - lastFrame) / 1000);
  lastFrame = now;
  if (game.phase === "playing") {
    game.timer += dt; game.totalTime += dt; game.score += dt * 8;
    // 60 second timer per wave
    if (game.timer >= 60) { showToast("Time's up!"); dieAndReset(); }
    updatePlayer(dt); updateEnemies(dt); updateEffects(dt);
    if (game.waveAnnounce.timer > 0) { game.waveAnnounce.timer -= dt; if (game.waveAnnounce.timer < 0.5) game.waveAnnounce.alpha = game.waveAnnounce.timer / 0.5; if (game.waveAnnounce.timer <= 0) game.waveAnnounce.alpha = 0; }
    updateHUD();
  } else if (game.phase === "waveComplete") {
    updateEffects(dt);
    if (game.waveAnnounce.timer > 0) { game.waveAnnounce.timer -= dt; if (game.waveAnnounce.timer < 0.5) game.waveAnnounce.alpha = game.waveAnnounce.timer / 0.5; if (game.waveAnnounce.timer <= 0) game.waveAnnounce.alpha = 0; }
  }
  draw();
  requestAnimationFrame(loop);
}

// ═══════════════════════════════════════════════════════════════
// MOBILE
// ═══════════════════════════════════════════════════════════════
function setupBackpack() {
  if (!ui.backpackBtn) return;
  if (!/iphone|ipad|ipod|android/i.test(navigator.userAgent)) return;
  ui.backpackBtn.classList.remove("hidden"); ui.backpackHint?.classList.remove("hidden");
  ui.backpackBtn.addEventListener("click", () => { const u = encodeURIComponent(location.href); location.href = `backpack://browse?url=${u}`; setTimeout(() => { location.href = `https://backpack.app/ul/v1/browse/${u}`; }, 800); });
}
function setupTouch() {
  if (/iphone|ipad|ipod|android/i.test(navigator.userAgent)) document.getElementById("touch-controls")?.classList.remove("hidden");
}

// Debug
window.render_game_to_text = () => JSON.stringify({ phase: game.phase, wave: game.wave, score: Math.floor(game.score), timer: game.timer.toFixed(1), player: { x: Math.floor(game.player.x), y: Math.floor(game.player.y), grounded: game.player.grounded, onLadder: game.player.onLadder }, cores: game.level ? `${game.level.cores.filter(c=>c.collected).length}/${game.level.cores.length}` : "N/A", enemies: game.level?.enemies.length || 0, ladders: game.level?.ladders.length || 0 });

// ═══════════════════════════════════════════════════════════════
// INIT
// ═══════════════════════════════════════════════════════════════
window.addEventListener("resize", resizeGame);
window.addEventListener("orientationchange", resizeGame);
resizeGame();
if (TEST_MODE) { ui.connectBtn.textContent = "Test Mode"; ui.connectBtn.disabled = true; ui.startBtn.disabled = false; setStatus("Test mode. Press Start Game."); }
setupBackpack(); setupTouch(); initLeaderboard(); resetToMenu(); detectWallet();
requestAnimationFrame(loop);
