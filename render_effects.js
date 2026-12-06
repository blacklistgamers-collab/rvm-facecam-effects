/**
 * render_effects.js — Animated 2D/3D-illusion motion effects renderer (transparent RGBA frames)
 * Reads a JSON job file specifying target width, height, fps, hud flag, and scheduled effects.
 * Outputs back_<frame>.png (always when active) and front_<frame>.png (for dual-depth effects).
 */
const fs = require("fs");
const path = require("path");
const puppeteer = require("puppeteer-core");

function findBrowserExecutable() {
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) {
    return process.env.CHROME_PATH;
  }
  const candidates = [
    // Windows
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
    // macOS
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    // Linux
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser"
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  throw new Error(
    "No Chrome/Edge/Chromium binary found. Install Chrome or set CHROME_PATH environment variable."
  );
}

function clamp01(x) { return Math.max(0, Math.min(1, x)); }
function easeOutCubic(x) { const t = clamp01(x); return 1 - Math.pow(1 - t, 3); }
function easeOutBack(x, s = 1.65) {
  const t = clamp01(x) - 1;
  return 1 + (s + 1) * t * t * t + s * t * t;
}
function mulberry32(a) {
  return function() {
    let t = a += 0x6D2B79F5;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function esc(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function hudHtml(idx, total, slug, handle, light = false) {
  const pillBg = light ? "rgba(17, 19, 24, 0.88)" : "rgba(9, 10, 14, 0.78)";
  return `
    <div class="hud-bar">
      <div class="hud-left">
        <span class="hud-num">${String(idx).padStart(2, "0")}/${String(total).padStart(2, "0")}</span>
        <span class="hud-slug" style="background:${pillBg};">/${esc(slug)}</span>
      </div>
      <div class="hud-right">${esc(handle)} · RVM ONNX</div>
    </div>
  `;
}

function parseNumTarget(raw, fallback = 98.7, suffix = "K") {
  const m = String(raw || "").trim().match(/^([0-9]+(?:\.[0-9]+)?)(.*)$/);
  if (!m) return { val: fallback, suf: suffix, dec: 1 };
  const val = parseFloat(m[1]);
  const dec = m[1].includes(".") ? m[1].split(".")[1].length : 0;
  return { val, suf: m[2] || "", dec };
}

function buildEffectLayers(fxObj, p, tSec, effIdx, totalFx) {
  const fx = fxObj.fx;
  const text = fxObj.text || "";
  const inAnim = easeOutBack(clamp01(p / 0.18), 1.45);
  const outAlpha = p > 0.88 ? clamp01((1 - p) / 0.12) : 1.0;
  let back = "";
  let front = "";
  let dimUpper = false;
  let dimStrong = false;
  let lightHud = false;

  if (fx === "ui-kit") {
    const handle = text || "@kmanafti";
    const sub = fxObj.sub || "RVM ONNX Ready (0$)";
    const count = Math.round(1065 * easeOutCubic(clamp01(p / 0.55)));
    const sliderW = Math.round(25 + 52 * easeOutCubic(clamp01(p / 0.6)));
    const sw1 = p > 0.18;
    const sw2 = p > 0.34;
    const sc1 = easeOutBack(clamp01(p / 0.22), 1.4);
    const sc2 = easeOutBack(clamp01((p - 0.08) / 0.22), 1.4);
    const sc3 = easeOutBack(clamp01((p - 0.16) / 0.22), 1.4);
    const bars = [20, 36, 16, 44, 28, 40, 22, 34, 18].map((h, i) => {
      const hh = Math.max(10, Math.round(h * (0.65 + 0.45 * Math.sin(tSec * 9 + i * 0.9))));
      return `<span style="height:${hh}px"></span>`;
    }).join("");

    back = `
      <div style="opacity:${outAlpha};">
        <div class="glass-card" style="left:58px;top:175px;width:435px;padding:22px 24px;transform:scale(${sc1.toFixed(3)});">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:18px;">
            <div class="ios-red-badge">${count.toLocaleString("en-US")}</div>
            <div style="display:flex;gap:14px;align-items:center;">
              <div class="ios-switch ${sw1 ? "on" : ""}"><span></span></div>
              <div class="ios-switch ${sw2 ? "on" : ""}"><span></span></div>
            </div>
          </div>
          <div class="ios-slider"><div class="ios-slider-fill" style="width:${sliderW}%;"></div></div>
        </div>

        <div class="glass-card" style="right:58px;top:175px;width:470px;padding:20px 24px;transform:scale(${sc2.toFixed(3)});">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <span style="font-weight:700;font-size:24px;">${esc(handle)}</span>
            <span style="font-size:18px;opacity:0.7;">now</span>
          </div>
          <div style="font-size:20px;opacity:0.9;margin-top:4px;">${esc(sub)}</div>
          <div class="ios-seg">
            <span>Reels</span><span>Posts</span><span class="act">Effects</span>
          </div>
        </div>

        <div class="glass-card" style="left:52px;top:735px;width:345px;padding:24px;transform:scale(${sc3.toFixed(3)});">
          <div class="cc-grid">
            <div class="cc-btn blue">RVM</div>
            <div class="cc-btn blue">CUT</div>
            <div class="cc-btn">GAZE</div>
            <div class="cc-btn blue">SFX</div>
          </div>
          <div style="margin-top:18px;display:flex;gap:12px;">
            <div class="cc-pill">Continue</div>
            <div class="cc-pill volt">100% Local</div>
          </div>
        </div>

        <div class="glass-card" style="right:52px;top:745px;width:350px;padding:24px;transform:scale(${sc3.toFixed(3)});">
          <div style="font-size:19px;font-weight:700;opacity:0.75;letter-spacing:0.06em;">PIPELINE AUDIO</div>
          <div style="font-size:27px;font-weight:800;margin-top:8px;">48 kHz · -14 LUFS</div>
          <div class="wave-mini">${bars}</div>
        </div>
      </div>
    `;
  } else if (fx === "chrome-word") {
    dimUpper = true;
    const word = (text || "CHROME").toUpperCase();
    const fSize = word.length <= 6 ? 255 : Math.max(120, Math.round(1480 / word.length));
    const sw = (-20 + p * 140).toFixed(1);
    const dy = Math.sin(tSec * 4.5) * 18;
    back = `
      <div style="opacity:${outAlpha};transform:scale(${inAnim.toFixed(3)});transform-origin:540px 300px;">
        <svg viewBox="0 0 1080 560" style="position:absolute;left:0;top:150px;width:1080px;height:560px;overflow:visible;">
          <defs>
            <linearGradient id="chromeGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#FFFFFF"/>
              <stop offset="32%" stop-color="#D7DCE4"/>
              <stop offset="49%" stop-color="#4A5260"/>
              <stop offset="53%" stop-color="#1E242E"/>
              <stop offset="68%" stop-color="#AEB8C7"/>
              <stop offset="100%" stop-color="#FFFFFF"/>
            </linearGradient>
            <linearGradient id="waveGrad" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stop-color="rgba(255,255,255,0)"/>
              <stop offset="${Math.max(5, Math.min(95, Number(sw)))}%" stop-color="rgba(255,255,255,0.95)"/>
              <stop offset="100%" stop-color="rgba(255,255,255,0)"/>
            </linearGradient>
            <filter id="chromeGlow" x="-15%" y="-15%" width="130%" height="130%">
              <feDropShadow dx="0" dy="16" stdDeviation="16" flood-color="#000000" flood-opacity="0.72"/>
            </filter>
          </defs>
          <text x="540" y="290" text-anchor="middle" font-family="Anton, sans-serif" font-size="${fSize}" letter-spacing="8" fill="#181C24" transform="translate(0,12)">${esc(word)}</text>
          <text x="540" y="290" text-anchor="middle" font-family="Anton, sans-serif" font-size="${fSize}" letter-spacing="8" fill="url(#chromeGrad)" stroke="#FFFFFF" stroke-width="3" filter="url(#chromeGlow)">${esc(word)}</text>
          <path d="M-40,${260 + dy} C210,${165 - dy} 390,${340 + dy} 560,240 C740,${145 - dy} 920,${315 + dy} 1120,210" fill="none" stroke="url(#waveGrad)" stroke-width="6"/>
          <path d="M-40,${305 - dy} C240,${360 + dy} 440,${180 - dy} 650,275 C830,${350 + dy} 960,${200 - dy} 1120,260" fill="none" stroke="url(#waveGrad)" stroke-width="3" opacity="0.75"/>
        </svg>
      </div>
    `;
  } else if (fx === "layered-captions") {
    dimUpper = true;
    const parts = (text || "LAYERED|captions").split("|");
    const topW = (parts[0] || "LAYERED").toUpperCase();
    const botW = parts[1] || "captions";
    const sTop = easeOutBack(clamp01(p / 0.22), 1.5);
    const sBot = easeOutBack(clamp01((p - 0.12) / 0.24), 1.6);
    const color = fxObj.color || "#FF3B8B";
    back = `
      <div style="position:absolute;top:175px;left:0;width:1080px;text-align:center;opacity:${outAlpha};">
        <div style="font-family:'Anton',sans-serif;font-size:210px;line-height:0.95;letter-spacing:0.03em;color:#FFFFFF;text-shadow:0 16px 36px rgba(0,0,0,0.62);transform:scale(${sTop.toFixed(3)});">${esc(topW)}</div>
        <div style="font-family:'Playfair Display',serif;font-style:italic;font-weight:700;font-size:158px;line-height:0.9;color:${esc(color)};margin-top:-52px;text-shadow:0 12px 32px rgba(0,0,0,0.68);transform:scale(${sBot.toFixed(3)});">${esc(botW)}</div>
      </div>
    `;
  } else if (fx === "notebook") {
    lightHud = true;
    const title = text || "Notebook";
    const sub = fxObj.sub || "100% local · Zero green screen";
    const yOff = Math.round((1 - easeOutBack(clamp01(p / 0.22), 1.2)) * 180);
    const clipPct = Math.round(100 * easeOutCubic(clamp01((p - 0.12) / 0.35)));
    const sunRot = Math.round(p * 45);
    back = `
      <div class="nb-sheet" style="opacity:${outAlpha};transform:translateY(${yOff}px) rotate(-1.2deg);">
        <div class="nb-rings">${Array.from({length: 13}, () => `<span></span>`).join("")}</div>
        <div class="nb-margin"></div>
        <div class="nb-top">
          <span>${String(effIdx).padStart(2, "0")} &nbsp;·&nbsp; RVM EFFECTS LAB</span>
          <span>@KMANAFTI</span>
        </div>
        <div class="nb-title" style="clip-path:inset(0 ${100 - clipPct}% 0 0);">${esc(title)}</div>
        <div class="nb-sub">${esc(sub)}</div>
        <svg class="nb-doodle" viewBox="0 0 120 120" style="transform:rotate(${sunRot}deg);">
          <circle cx="60" cy="60" r="24" fill="none" stroke="#F59E0B" stroke-width="5"/>
          <path d="M60,14 V26 M60,94 V106 M14,60 H26 M94,60 H106 M27,27 L36,36 M84,84 L93,93 M93,27 L84,36 M36,84 L27,93" stroke="#F59E0B" stroke-width="5" stroke-linecap="round"/>
        </svg>
      </div>
    `;
  } else if (fx === "growth-curve") {
    const handle = text || "@kmanafti";
    const pill = fxObj.pill || "from 0 ↑";
    const tgt = parseNumTarget(fxObj.to || "98.7K", 98.7, "K");
    const prog = easeOutCubic(clamp01((p - 0.08) / 0.72));
    const curVal = (tgt.val * prog).toFixed(tgt.dec) + tgt.suf;
    const dashLen = 960;
    const dashOff = Math.round(dashLen * (1 - prog));
    back = `
      <div class="gc-card" style="opacity:${outAlpha};transform:scale(${inAnim.toFixed(3)});">
        <div class="gc-head">
          <div style="display:flex;align-items:center;gap:16px;">
            <div class="gc-av-badge">K</div>
            <div>
              <div style="font-size:28px;font-weight:800;">${esc(handle)}</div>
              <div style="font-family:'JetBrains Mono',monospace;font-size:16px;opacity:0.78;letter-spacing:0.08em;">INSTAGRAM · REEL VIEWS</div>
            </div>
          </div>
          <div class="gc-pill">${esc(pill)}</div>
        </div>
        <div class="gc-num">${esc(curVal)}</div>
        <svg viewBox="0 0 840 310" style="width:100%;height:310px;overflow:visible;">
          <defs>
            <linearGradient id="gcFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="rgba(206,255,0,0.42)"/>
              <stop offset="100%" stop-color="rgba(206,255,0,0.0)"/>
            </linearGradient>
            <filter id="gcGlow" x="-15%" y="-25%" width="130%" height="150%">
              <feGaussianBlur stdDeviation="8" result="b"/>
              <feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
            </filter>
          </defs>
          <g stroke="rgba(255,255,255,0.16)" stroke-width="1.5">
            <line x1="0" y1="50" x2="840" y2="50"/><line x1="0" y1="125" x2="840" y2="125"/>
            <line x1="0" y1="200" x2="840" y2="200"/><line x1="0" y1="275" x2="840" y2="275"/>
          </g>
          <path d="M10,275 C180,270 340,245 500,190 C650,135 760,65 825,22 L825,290 L10,290 Z" fill="url(#gcFill)" opacity="${prog.toFixed(2)}"/>
          <path d="M10,275 C180,270 340,245 500,190 C650,135 760,65 825,22" fill="none" stroke="#CEFF00" stroke-width="8" stroke-linecap="round" stroke-dasharray="${dashLen}" stroke-dashoffset="${dashOff}" filter="url(#gcGlow)"/>
        </svg>
      </div>
    `;
  } else if (fx === "sfx-timeline") {
    const title = text || "SFX TIMELINE";
    const rnd = mulberry32(42);
    function bars(count, color, minH, maxH) {
      let s = "";
      for (let i = 0; i < count; i++) {
        const h = Math.round(minH + rnd() * (maxH - minH));
        s += `<span style="width:4px;height:${h}px;background:${color};border-radius:2px;display:inline-block;"></span>`;
      }
      return s;
    }
    const phLeft = Math.round(180 + p * 740);
    const tcSec = (10.0 + p * 8.5).toFixed(1);
    back = `
      <div class="nle-wrap" style="opacity:${outAlpha};transform:scale(${inAnim.toFixed(3)});">
        <div class="nle-top">
          <div class="nle-title">${esc(title)}</div>
          <div class="nle-tools">
            <span>Split</span><span>Snap</span><span class="nle-volt">-14 LUFS</span><span>48 kHz</span>
          </div>
          <div class="nle-tc">00:${tcSec} / 00:55.2</div>
        </div>
        <div class="nle-ruler">
          <span>00:05</span><span>00:10</span><span>00:15</span><span>00:20</span><span>00:25</span><span>00:30</span><span>00:35</span>
        </div>
        <div class="nle-tracks">
          <div class="nle-row">
            <div class="nle-lbl"><span class="dot" style="background:#34D399"></span>VOICE</div>
            <div class="nle-lane">
              <div class="clip clip-green" style="left:2%;width:29%">${bars(32, "#6EE7B7", 10, 34)}</div>
              <div class="clip clip-green" style="left:34%;width:36%">${bars(40, "#6EE7B7", 12, 36)}</div>
              <div class="clip clip-green" style="left:73%;width:24%">${bars(26, "#6EE7B7", 10, 32)}</div>
            </div>
          </div>
          <div class="nle-row">
            <div class="nle-lbl"><span class="dot" style="background:#CEFF00"></span>SFX · DING</div>
            <div class="nle-lane">
              <div class="sfx-tag" style="left:16%">ding_01</div>
              <div class="sfx-tag" style="left:49%">ding_02</div>
              <div class="sfx-tag" style="left:82%">pop_hi</div>
            </div>
          </div>
          <div class="nle-row">
            <div class="nle-lbl"><span class="dot" style="background:#FBBF24"></span>SFX · CLICK</div>
            <div class="nle-lane">
              <div class="sfx-tag amb" style="left:7%">click_01</div>
              <div class="sfx-tag amb" style="left:28%">whoosh_1</div>
              <div class="sfx-tag amb" style="left:61%">click_03</div>
              <div class="sfx-tag amb" style="left:89%">prelap</div>
            </div>
          </div>
          <div class="nle-row">
            <div class="nle-lbl"><span class="dot" style="background:#A78BFA"></span>MUSIC</div>
            <div class="nle-lane">
              <div class="clip clip-purp" style="left:1%;width:96%">
                <svg viewBox="0 0 800 40" preserveAspectRatio="none" style="width:100%;height:100%;">
                  <path d="M0,34 L120,34 L160,18 L340,18 L390,32 L680,32 L730,10 L800,10 L800,40 L0,40 Z" fill="rgba(167,139,250,0.28)" stroke="#A78BFA" stroke-width="2"/>
                </svg>
              </div>
            </div>
          </div>
        </div>
        <div class="nle-playhead" style="left:${phLeft}px;">
          <div class="ph-cap"></div>
          <div class="ph-line"></div>
        </div>
      </div>
    `;
  } else if (fx === "logo-skyline") {
    dimStrong = true;
    const labels = (text || "Pr|CapCut|Ae|RVM|Python|Resolve").split("|");
    const slots = [
      { left: 194, top: 270, bg: "#001E36", fg: "#31A8FF", bd: "#31A8FF" },
      { left: 332, top: 315, bg: "#111318", fg: "#FFFFFF", bd: "#FFFFFF" },
      { left: 492, top: 225, bg: "#00005B", fg: "#9999FF", bd: "#9999FF" },
      { left: 656, top: 280, bg: "#090A0E", fg: "#CEFF00", bd: "#CEFF00" },
      { left: 805, top: 235, bg: "#101828", fg: "#38BDF8", bd: "#38BDF8" },
      { left: 935, top: 350, bg: "#18181B", fg: "#FB7185", bd: "#FB7185" }
    ];
    const badges = slots.map((s, i) => {
      const lbl = labels[i % labels.length];
      const sc = easeOutBack(clamp01((p - i * 0.06) / 0.22), 1.6);
      const bob = Math.sin(tSec * 4 + i) * 5;
      return `<div class="sky-badge" style="left:${s.left}px;top:${s.top + bob}px;background:${s.bg};color:${s.fg};border-color:${s.bd};transform:scale(${sc.toFixed(3)});">${esc(lbl)}</div>`;
    }).join("");
    const waveArm = Math.round(Math.sin(tSec * 8) * 14);
    back = `
      <div style="opacity:${outAlpha};">
        <svg viewBox="0 0 1080 780" style="position:absolute;left:0;top:170px;width:1080px;height:780px;">
          <g fill="rgba(255,255,255,0.06)" stroke="rgba(255,255,255,0.88)" stroke-width="3">
            <rect x="40" y="340" width="130" height="440"/>
            <rect x="170" y="230" width="150" height="550"/>
            <rect x="320" y="290" width="130" height="490"/>
            <rect x="450" y="175" width="180" height="605"/>
            <rect x="630" y="255" width="150" height="525"/>
            <rect x="780" y="195" width="145" height="585"/>
            <rect x="925" y="315" width="120" height="465"/>
            <line x1="540" y1="120" x2="540" y2="175"/>
          </g>
          <g stroke="#FFFFFF" stroke-width="4" fill="none" stroke-linecap="round">
            <circle cx="105" cy="272" r="22"/>
            <circle cx="98" cy="269" r="2.5" fill="#FFFFFF"/><circle cx="112" cy="269" r="2.5" fill="#FFFFFF"/>
            <path d="M97,279 Q105,285 113,279"/>
            <line x1="105" y1="294" x2="105" y2="325"/>
            <line x1="82" y1="${308 + waveArm}" x2="128" y2="${302 - waveArm}"/>
            <line x1="105" y1="325" x2="90" y2="340"/><line x1="105" y1="325" x2="120" y2="340"/>
          </g>
        </svg>
        ${badges}
      </div>
    `;
  } else if (fx === "exploding-captions") {
    dimUpper = true;
    const rnd = mulberry32(1337);
    const chars = text ? text.split("|") : ["A", "B", "E", "F", "K", "M", "R", "V", "X", "3D", "0$", "#", "!", "9", "AI", "G", "T", "S"];
    const burst = easeOutCubic(clamp01(p / 0.45));
    let backLetters = "";
    for (let i = 0; i < 42; i++) {
      const angle = -Math.PI * 0.92 + (i / 41) * Math.PI * 0.84 + (rnd() - 0.5) * 0.14;
      const dist = (120 + rnd() * 340) * (0.25 + 0.75 * burst);
      const x = 540 + Math.cos(angle) * dist * 1.38;
      const y = 415 + Math.sin(angle) * dist * 0.88 - rnd() * 90 * burst + p * p * 75;
      const rot = Math.round((rnd() - 0.5) * 95 + p * (rnd() - 0.5) * 60);
      const sz = Math.round(38 + rnd() * 68);
      const ch = chars[Math.floor(rnd() * chars.length)];
      backLetters += `<div class="exp-char" style="left:${x.toFixed(0)}px;top:${y.toFixed(0)}px;font-size:${sz}px;transform:translate(-50%,-50%) rotate(${rot}deg);">${esc(ch)}</div>`;
    }
    const frontData = [
      { x: 145, y: 310, s: 58, r: -28, c: chars[0] || "K" },
      { x: 925, y: 295, s: 64, r: 24, c: chars[1 % chars.length] || "R" },
      { x: 185, y: 810, s: 44, r: 19, c: "0$" },
      { x: 900, y: 785, s: 48, r: -22, c: "FX" }
    ];
    const frontLetters = frontData.map(d =>
      `<div class="exp-char front" style="left:${d.x}px;top:${Math.round(d.y + p * 60)}px;font-size:${d.s}px;transform:translate(-50%,-50%) rotate(${d.r}deg) scale(${burst.toFixed(3)});">${esc(d.c)}</div>`
    ).join("");
    back = `<div style="opacity:${outAlpha};"><div class="exp-glow"></div><div class="exp-ring"></div>${backLetters}</div>`;
    front = `<div style="opacity:${outAlpha};">${frontLetters}</div>`;
  } else if (fx === "confetti-slam") {
    dimStrong = true;
    const rnd = mulberry32(2026);
    const colors = ["#CEFF00", "#FF3B8B", "#38BDF8", "#FACC15", "#FB7185", "#FFFFFF", "#34D399"];
    const burst = easeOutCubic(clamp01(p / 0.35));
    let cBack = "";
    let cFront = "";
    for (let i = 0; i < 115; i++) {
      const tx = 40 + rnd() * 1000;
      const ty = 90 + rnd() * 1050;
      const x = 540 + (tx - 540) * (0.2 + 0.8 * burst);
      const y = 340 + (ty - 340) * burst + p * p * 180;
      const w = Math.round(12 + rnd() * 20);
      const h = Math.round(6 + rnd() * 12);
      const rot = Math.round(rnd() * 360 + p * 180);
      const col = colors[Math.floor(rnd() * colors.length)];
      cBack += `<span class="conf" style="left:${x.toFixed(0)}px;top:${y.toFixed(0)}px;width:${w}px;height:${h}px;background:${col};transform:rotate(${rot}deg);"></span>`;
    }
    for (let i = 0; i < 42; i++) {
      let tx = 35 + rnd() * 1010;
      const ty = 130 + rnd() * 1550;
      const col = colors[Math.floor(rnd() * colors.length)];
      const w = Math.round(14 + rnd() * 22);
      const h = Math.round(7 + rnd() * 13);
      const rot = Math.round(rnd() * 360 - p * 180);
      let x = 540 + (tx - 540) * (0.25 + 0.75 * burst);
      const y = 340 + (ty - 340) * burst + p * p * 210;
      if (x > 240 && x < 840 && y > 260 && y < 1140) {
        x = x < 540 ? 60 + rnd() * 170 : 850 + rnd() * 170;
      }
      cFront += `<span class="conf" style="left:${x.toFixed(0)}px;top:${y.toFixed(0)}px;width:${w}px;height:${h}px;background:${col};transform:rotate(${rot}deg);"></span>`;
    }
    const headline = (text || "56 EFFECTS").toUpperCase();
    const parts = headline.split(" ");
    const first = parts[0] || "";
    const rest = parts.slice(1).join(" ");
    const pill = fxObj.pill || "@KMANAFTI · 100% LOCAL · 0$";
    const slamSc = p < 0.16 ? 1.45 - 0.45 * easeOutCubic(p / 0.16) : 1.0;
    back = `
      <div style="opacity:${outAlpha};">
        ${cBack}
        <div class="conf-head" style="transform:scale(${slamSc.toFixed(3)});">
          <div class="conf-pill">${esc(pill)}</div>
          <div class="conf-title">${esc(first)} <span style="color:#CEFF00;">${esc(rest)}</span></div>
        </div>
      </div>
    `;
    front = `<div style="opacity:${outAlpha};">${cFront}</div>`;
  } else if (fx === "speed-ramp") {
    const maxSpd = Number(fxObj.to || 4.8);
    // Smooth bell curve 1.0 -> maxSpd -> 1.0
    const bell = Math.pow(Math.sin(Math.PI * clamp01(p)), 1.6);
    const curSpd = (1.0 + (maxSpd - 1.0) * bell).toFixed(1);
    const dotX = Math.round(60 + clamp01(p) * 770);
    // Approximate y along cubic curve (192 -> 45 -> 192)
    const dotY = Math.round(192 - 147 * bell);
    back = `
      <div class="sr-panel" style="opacity:${outAlpha};transform:scale(${inAnim.toFixed(3)});">
        <div class="sr-hdr">
          <div style="display:flex;align-items:center;gap:14px;">
            <span style="font-size:26px;font-weight:800;">Speed</span>
            <span class="sr-tab">Normal</span>
            <span class="sr-tab active">Curve</span>
          </div>
          <div style="font-family:'JetBrains Mono',monospace;font-size:38px;font-weight:800;color:#CEFF00;">${curSpd}x</div>
        </div>
        <svg viewBox="0 0 840 230" style="width:100%;height:230px;overflow:visible;">
          <defs>
            <linearGradient id="srFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="rgba(250,204,21,0.38)"/>
              <stop offset="100%" stop-color="rgba(250,204,21,0.0)"/>
            </linearGradient>
          </defs>
          <g stroke="rgba(255,255,255,0.14)" stroke-width="1.5">
            <line x1="60" y1="30" x2="830" y2="30"/><line x1="60" y1="85" x2="830" y2="85"/>
            <line x1="60" y1="140" x2="830" y2="140"/><line x1="60" y1="195" x2="830" y2="195"/>
          </g>
          <g fill="rgba(255,255,255,0.55)" font-family="JetBrains Mono, monospace" font-size="18">
            <text x="8" y="36">8x</text><text x="8" y="91">4x</text>
            <text x="8" y="146">2x</text><text x="8" y="201">1x</text>
          </g>
          <path d="M60,192 C210,192 310,45 445,45 C580,45 685,192 830,192 L830,205 L60,205 Z" fill="url(#srFill)"/>
          <path d="M60,192 C210,192 310,45 445,45 C580,45 685,192 830,192" fill="none" stroke="#FACC15" stroke-width="6" stroke-linecap="round"/>
          <line x1="${dotX}" y1="20" x2="${dotX}" y2="215" stroke="#CEFF00" stroke-width="3" stroke-dasharray="6 6"/>
          <circle cx="${dotX}" cy="${dotY}" r="11" fill="#CEFF00" stroke="#090A0E" stroke-width="3"/>
        </svg>
        <div class="sr-bar">
          <div class="sr-seg" style="width:70%;background:rgba(250,204,21,0.22);border-color:#FACC15;">speed-ramp</div>
          <div class="sr-seg" style="width:30%;background:rgba(206,255,0,0.22);border-color:#CEFF00;">cut</div>
        </div>
      </div>
    `;
  }

  const dimHtml = dimStrong
    ? `<div class="dim-upper strong" style="opacity:${outAlpha};"></div>`
    : (dimUpper ? `<div class="dim-upper" style="opacity:${outAlpha};"></div>` : "");
  return { backHtml: dimHtml + back, frontHtml: front, lightHud };
}

const CSS = `
  @import url('https://fonts.googleapis.com/css2?family=Anton&family=Inter:wght@600;700;800&family=JetBrains+Mono:wght@500;700;800&family=Permanent+Marker&family=Playfair+Display:ital,wght@1,700&family=Space+Grotesk:wght@700;800&display=swap');
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { width: 1080px; height: 1920px; background: transparent; overflow: hidden; font-family: 'Inter', sans-serif; color: #FFFFFF; }
  .stage { position: relative; width: 1080px; height: 1920px; transform-origin: top left; }
  .dim-upper {
    position: absolute; inset: 0;
    background: linear-gradient(180deg, rgba(9,10,14,0.48) 0%, rgba(9,10,14,0.18) 52%, rgba(9,10,14,0.0) 80%);
  }
  .dim-upper.strong {
    background: linear-gradient(180deg, rgba(9,10,14,0.72) 0%, rgba(9,10,14,0.36) 55%, rgba(9,10,14,0.12) 100%);
  }
  .hud-bar {
    position: absolute; top: 56px; left: 44px; right: 44px;
    display: flex; justify-content: space-between; align-items: center;
    font-family: 'JetBrains Mono', monospace;
  }
  .hud-left { display: flex; align-items: center; gap: 10px; }
  .hud-num {
    background: #CEFF00; color: #090A0E; font-weight: 800; font-size: 22px;
    padding: 8px 16px; border-radius: 999px; box-shadow: 0 6px 20px rgba(206,255,0,0.35);
  }
  .hud-slug {
    color: #FFFFFF; font-weight: 700; font-size: 22px; padding: 8px 18px;
    border-radius: 999px; border: 1.5px solid rgba(255,255,255,0.22);
  }
  .hud-right {
    background: rgba(9,10,14,0.78); color: rgba(255,255,255,0.9); font-size: 20px; font-weight: 700;
    padding: 8px 18px; border-radius: 999px; border: 1.5px solid rgba(255,255,255,0.2);
  }
  .glass-card {
    position: absolute; border-radius: 30px;
    background: rgba(16, 20, 30, 0.80);
    border: 1.5px solid rgba(255,255,255,0.34);
    box-shadow: 0 18px 46px rgba(0,0,0,0.38), inset 0 1px 0 rgba(255,255,255,0.4);
  }
  .ios-red-badge {
    background: #EF4444; color: #FFFFFF; font-weight: 800; font-size: 28px;
    padding: 8px 20px; border-radius: 999px; display: flex; align-items: center;
  }
  .ios-switch { width: 78px; height: 42px; border-radius: 999px; background: rgba(255,255,255,0.2); padding: 4px; display: flex; justify-content: flex-start; }
  .ios-switch.on { background: #22C55E; justify-content: flex-end; }
  .ios-switch span { width: 34px; height: 34px; border-radius: 50%; background: #FFFFFF; box-shadow: 0 2px 6px rgba(0,0,0,0.25); }
  .ios-slider { height: 22px; border-radius: 999px; background: rgba(255,255,255,0.22); overflow: hidden; }
  .ios-slider-fill { height: 100%; background: linear-gradient(90deg, #FFFFFF, #CEFF00); border-radius: 999px; }
  .ios-seg {
    margin-top: 16px; display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px;
    background: rgba(0,0,0,0.28); padding: 6px; border-radius: 16px; font-size: 19px; font-weight: 700; text-align: center;
  }
  .ios-seg span { padding: 8px 0; border-radius: 12px; opacity: 0.78; }
  .ios-seg span.act { background: #CEFF00; color: #090A0E; opacity: 1; }
  .cc-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
  .cc-btn {
    height: 70px; border-radius: 20px; background: rgba(255,255,255,0.16); display: flex;
    align-items: center; justify-content: center; font-family: 'JetBrains Mono', monospace; font-weight: 800; font-size: 22px;
  }
  .cc-btn.blue { background: #2563EB; }
  .cc-pill {
    flex: 1; text-align: center; padding: 12px 10px; border-radius: 999px;
    background: rgba(255,255,255,0.18); font-weight: 700; font-size: 19px;
  }
  .cc-pill.volt { background: #CEFF00; color: #090A0E; }
  .wave-mini { margin-top: 22px; display: flex; align-items: flex-end; gap: 10px; height: 48px; }
  .wave-mini span { flex: 1; background: #CEFF00; border-radius: 6px; opacity: 0.9; }

  .nb-sheet {
    position: absolute; left: 84px; top: 155px; width: 912px; height: 820px;
    background: #F6F2E7; color: #14171F; border-radius: 24px;
    box-shadow: 0 28px 65px rgba(0,0,0,0.45);
    background-image:
      linear-gradient(rgba(30, 64, 175, 0.14) 1.5px, transparent 1.5px),
      linear-gradient(90deg, rgba(30, 64, 175, 0.08) 1.5px, transparent 1.5px);
    background-size: 46px 46px;
    overflow: hidden;
  }
  .nb-margin { position: absolute; left: 108px; top: 0; bottom: 0; width: 3px; background: rgba(239, 68, 68, 0.55); }
  .nb-rings { position: absolute; left: -12px; top: 36px; bottom: 36px; width: 42px; display: flex; flex-direction: column; justify-content: space-between; }
  .nb-rings span { width: 42px; height: 18px; border-radius: 999px; background: linear-gradient(90deg, #9CA3AF, #E5E7EB, #6B7280); box-shadow: 0 4px 6px rgba(0,0,0,0.35); }
  .nb-top { position: absolute; left: 132px; right: 44px; top: 38px; display: flex; justify-content: space-between; font-family: 'JetBrains Mono', monospace; font-size: 21px; font-weight: 700; color: #4B5563; }
  .nb-title { position: absolute; left: 0; right: 0; top: 68px; text-align: center; font-family: 'Permanent Marker', cursive; font-size: 98px; color: #111318; letter-spacing: 0.02em; }
  .nb-sub { position: absolute; left: 132px; top: 186px; font-family: 'JetBrains Mono', monospace; font-size: 21px; font-weight: 700; background: #CEFF00; color: #090A0E; padding: 6px 16px; border-radius: 10px; }
  .nb-doodle { position: absolute; right: 64px; top: 155px; width: 96px; height: 96px; }

  .gc-card {
    position: absolute; left: 78px; top: 155px; width: 924px; height: 615px; padding: 34px 38px;
    border-radius: 38px; background: rgba(14, 22, 18, 0.84); border: 2px solid rgba(206, 255, 0, 0.45);
    box-shadow: 0 24px 60px rgba(0,0,0,0.5), inset 0 1px 0 rgba(255,255,255,0.35);
  }
  .gc-head { display: flex; justify-content: space-between; align-items: center; }
  .gc-av-badge {
    width: 66px; height: 66px; border-radius: 50%; background: #CEFF00; color: #090A0E;
    display: flex; align-items: center; justify-content: center; font-family: 'Space Grotesk', sans-serif; font-weight: 800; font-size: 32px;
  }
  .gc-pill { background: #CEFF00; color: #090A0E; font-family: 'JetBrains Mono', monospace; font-size: 24px; font-weight: 800; padding: 10px 22px; border-radius: 999px; }
  .gc-num { font-family: 'Space Grotesk', sans-serif; font-size: 98px; font-weight: 800; line-height: 1.02; margin: 14px 0 6px; letter-spacing: -0.03em; color: #FFFFFF; }

  .nle-wrap {
    position: absolute; left: 48px; top: 160px; width: 984px; height: 590px;
    background: rgba(13, 16, 23, 0.92); border-radius: 30px; border: 2px solid rgba(206,255,0,0.45);
    box-shadow: 0 26px 65px rgba(0,0,0,0.55); overflow: hidden; padding: 24px 28px;
  }
  .nle-top { display: flex; justify-content: space-between; align-items: center; padding-bottom: 16px; border-bottom: 1.5px solid rgba(255,255,255,0.12); }
  .nle-title { font-family: 'JetBrains Mono', monospace; font-weight: 800; font-size: 22px; color: #FFFFFF; }
  .nle-tools { display: flex; gap: 10px; font-family: 'JetBrains Mono', monospace; font-size: 16px; font-weight: 700; }
  .nle-tools span { padding: 6px 12px; border-radius: 8px; background: rgba(255,255,255,0.1); }
  .nle-tools .nle-volt { background: #CEFF00; color: #090A0E; }
  .nle-tc { font-family: 'JetBrains Mono', monospace; font-size: 18px; font-weight: 700; color: #FACC15; background: rgba(250,204,21,0.14); padding: 6px 12px; border-radius: 8px; }
  .nle-ruler { display: flex; justify-content: space-between; padding: 10px 0 10px 145px; font-family: 'JetBrains Mono', monospace; font-size: 15px; color: rgba(255,255,255,0.5); }
  .nle-tracks { display: flex; flex-direction: column; gap: 16px; margin-top: 6px; }
  .nle-row { display: flex; align-items: center; height: 84px; gap: 14px; }
  .nle-lbl { width: 132px; font-family: 'JetBrains Mono', monospace; font-size: 16px; font-weight: 700; display: flex; align-items: center; gap: 8px; color: rgba(255,255,255,0.88); }
  .nle-lbl .dot { width: 10px; height: 10px; border-radius: 50%; flex-shrink: 0; }
  .nle-lane { position: relative; flex: 1; height: 100%; background: rgba(255,255,255,0.04); border-radius: 12px; border: 1px solid rgba(255,255,255,0.08); overflow: hidden; }
  .clip { position: absolute; top: 8px; bottom: 8px; border-radius: 10px; display: flex; align-items: center; justify-content: space-around; padding: 0 8px; }
  .clip-green { background: rgba(16, 185, 129, 0.22); border: 1.5px solid #34D399; }
  .clip-purp { background: rgba(139, 92, 246, 0.16); border: 1.5px solid #A78BFA; padding: 0; }
  .sfx-tag { position: absolute; top: 18px; padding: 8px 14px; border-radius: 10px; background: rgba(206,255,0,0.18); border: 1.5px solid #CEFF00; color: #CEFF00; font-family: 'JetBrains Mono', monospace; font-size: 16px; font-weight: 700; }
  .sfx-tag.amb { background: rgba(251,191,36,0.18); border-color: #FBBF24; color: #FBBF24; }
  .nle-playhead { position: absolute; top: 80px; bottom: 16px; display: flex; flex-direction: column; align-items: center; }
  .ph-cap { width: 18px; height: 18px; background: #CEFF00; clip-path: polygon(0 0, 100% 0, 50% 100%); }
  .ph-line { width: 3px; flex: 1; background: #CEFF00; box-shadow: 0 0 18px #CEFF00; }

  .sky-badge { position: absolute; width: 104px; height: 74px; border-radius: 18px; border: 2.5px solid; display: flex; align-items: center; justify-content: center; font-family: 'Space Grotesk', sans-serif; font-weight: 800; font-size: 24px; box-shadow: 0 12px 30px rgba(0,0,0,0.5); }

  .exp-glow { position: absolute; left: 540px; top: 380px; width: 820px; height: 520px; transform: translate(-50%, -50%); background: radial-gradient(circle, rgba(255,214,68,0.85) 0%, rgba(255,115,0,0.42) 45%, rgba(0,0,0,0) 74%); filter: blur(18px); }
  .exp-ring { position: absolute; left: 540px; top: 390px; width: 360px; height: 120px; transform: translate(-50%, -50%); border-radius: 50%; border: 4px solid rgba(255,235,130,0.75); box-shadow: 0 0 42px rgba(255,180,30,0.9); }
  .exp-char { position: absolute; font-family: 'Anton', sans-serif; color: #FFF3B0; text-shadow: 0 4px 0 #EA580C, 0 8px 0 #9A3412, 0 14px 28px rgba(0,0,0,0.55); }
  .exp-char.front { color: #FFFFFF; text-shadow: 0 4px 0 #F97316, 0 10px 24px rgba(0,0,0,0.65); }

  .conf-head { position: absolute; top: 155px; left: 0; width: 1080px; text-align: center; }
  .conf-pill { display: inline-block; background: rgba(9,10,14,0.86); border: 2px solid #CEFF00; color: #CEFF00; font-family: 'JetBrains Mono', monospace; font-size: 22px; font-weight: 800; padding: 8px 22px; border-radius: 999px; margin-bottom: 10px; }
  .conf-title { font-family: 'Anton', sans-serif; font-size: 162px; line-height: 0.95; letter-spacing: 0.02em; color: #FFFFFF; text-shadow: 0 16px 36px rgba(0,0,0,0.65); }
  .conf { position: absolute; border-radius: 3px; box-shadow: 0 4px 10px rgba(0,0,0,0.35); }

  .sr-panel { position: absolute; left: 82px; top: 155px; width: 916px; padding: 26px 32px; border-radius: 32px; background: rgba(14, 16, 22, 0.90); border: 2px solid rgba(250, 204, 21, 0.52); box-shadow: 0 24px 60px rgba(0,0,0,0.55); }
  .sr-hdr { display: flex; justify-content: space-between; align-items: center; margin-bottom: 14px; }
  .sr-tab { font-family: 'JetBrains Mono', monospace; font-size: 18px; font-weight: 700; padding: 7px 14px; border-radius: 10px; background: rgba(255,255,255,0.12); color: rgba(255,255,255,0.75); }
  .sr-tab.active { background: #FACC15; color: #090A0E; }
  .sr-bar { display: flex; gap: 8px; margin-top: 10px; }
  .sr-seg { padding: 8px 14px; border-radius: 10px; border: 1.5px solid; font-family: 'JetBrains Mono', monospace; font-size: 17px; font-weight: 700; }
`;

async function main() {
  const jobPath = process.argv[2];
  if (!jobPath) throw new Error("Usage: node render_effects.js <render_job.json>");
  const job = JSON.parse(fs.readFileSync(jobPath, "utf-8"));

  const W = job.width || 1080;
  const H = job.height || 1920;
  const fps = job.fps || 30;
  const totalFrames = job.total_frames;
  const outDir = job.overlays_dir;
  const showHud = Boolean(job.hud);
  const handle = job.handle || "@kmanafti";
  const effects = job.effects || [];
  fs.mkdirSync(outDir, { recursive: true });

  const scaleX = W / 1080.0;
  const scaleY = H / 1920.0;

  const browser = await puppeteer.launch({
    executablePath: findBrowserExecutable(),
    headless: "new",
    args: ["--no-sandbox", "--disable-gpu-sandbox"]
  });

  const manifest = [];
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: W, height: H, deviceScaleFactor: 1 });
    await page.setContent(
      `<!DOCTYPE html><html><head><meta charset="utf-8"><style>${CSS}</style></head><body><div id="root" class="stage" style="transform:scale(${scaleX},${scaleY});"></div></body></html>`,
      { waitUntil: "networkidle2", timeout: 60000 }
    );
    await page.evaluate(async () => {
      const specs = [
        "400 100px 'Anton'",
        "800 80px 'Space Grotesk'",
        "700 24px 'JetBrains Mono'",
        "400 90px 'Permanent Marker'",
        "italic 700 100px 'Playfair Display'",
        "700 26px 'Inter'"
      ];
      await Promise.all(specs.map(s => document.fonts.load(s)));
      await document.fonts.ready;
    });

    for (let f = 0; f < totalFrames; f++) {
      const t = f / fps;
      let activeIdx = -1;
      for (let i = 0; i < effects.length; i++) {
        if (t >= effects[i].start && t < effects[i].end) {
          activeIdx = i;
          break;
        }
      }
      if (activeIdx === -1) continue;

      const fxObj = effects[activeIdx];
      const dur = Math.max(0.1, fxObj.end - fxObj.start);
      const p = clamp01((t - fxObj.start) / dur);
      const layers = buildEffectLayers(fxObj, p, t, activeIdx + 1, effects.length);
      const hud = showHud ? hudHtml(activeIdx + 1, effects.length, fxObj.fx, handle, layers.lightHud) : "";

      const backFile = `back_${String(f).padStart(5, "0")}.png`;
      await page.evaluate(html => {
        document.getElementById("root").innerHTML = html;
      }, layers.backHtml + (layers.frontHtml ? "" : hud));
      await page.screenshot({ path: path.join(outDir, backFile), omitBackground: true });

      let frontFile = null;
      if (layers.frontHtml || hud) {
        if (layers.frontHtml) {
          frontFile = `front_${String(f).padStart(5, "0")}.png`;
          await page.evaluate(html => {
            document.getElementById("root").innerHTML = html;
          }, layers.frontHtml + hud);
          await page.screenshot({ path: path.join(outDir, frontFile), omitBackground: true });
        }
      }
      manifest.push({ frame: f, back: backFile, front: frontFile, fx: fxObj.fx, p });
    }
    fs.writeFileSync(path.join(outDir, "manifest.json"), JSON.stringify(manifest, null, 2), "utf-8");
    console.log(`Rendered ${manifest.length} active overlay frames -> ${outDir}`);
  } finally {
    await browser.close();
  }
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
