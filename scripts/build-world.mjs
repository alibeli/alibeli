#!/usr/bin/env node
/**
 * Builds assets/world.svg — pixel cube world map (alicecv palette).
 * Optional: GITHUB_TOKEN + USERNAME → blue commit cubes from contribution calendar.
 * How others do live READMEs without a Worker: regenerate SVG in CI, commit it.
 */
import { writeFileSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ANCHORS, COLS, LAND, ROWS } from "./land.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");
const OUT = join(ROOT, "assets", "world.svg");
const FONT_PATH = join(ROOT, "assets/fonts/Newsreader-latin-500.woff2");
const FISH_PATH = join(ROOT, "assets/fish.png");

/** Portfolio serif — embedded so README <img> still renders Newsreader. */
function newsreaderFace() {
  const b64 = readFileSync(FONT_PATH).toString("base64");
  return `@font-face{font-family:'Newsreader';font-style:normal;font-weight:500;font-display:swap;src:url(data:font/woff2;base64,${b64}) format('woff2');}`;
}

function fishDataUri() {
  const b64 = readFileSync(FISH_PATH).toString("base64");
  return `data:image/png;base64,${b64}`;
}

/** Snap grid cell to nearest ocean (non-land). */
function nearestWater(c, r) {
  if (!LAND[r]?.[c]) return [c, r];
  for (let rad = 1; rad < 12; rad++) {
    for (let dr = -rad; dr <= rad; dr++) {
      for (let dc = -rad; dc <= rad; dc++) {
        const rr = r + dr;
        const cc = c + dc;
        if (rr < 0 || rr >= ROWS || cc < 0 || cc >= COLS) continue;
        if (!LAND[rr][cc]) return [cc, rr];
      }
    }
  }
  return [c, r];
}

/**
 * Zip path through the oceans (Pacific → Atlantic → Indian → back).
 * Waypoints are snapped onto water so the fish never crosses land cubes.
 */
function oceanSwimPath() {
  const hints = [
    [6, 16],
    [8, 24],
    [12, 30],
    [22, 28],
    [28, 20],
    [30, 12],
    [36, 8],
    [42, 16],
    [46, 26],
    [54, 30],
    [62, 24],
    [72, 18],
    [82, 14],
    [88, 22],
    [90, 28],
    [78, 32],
    [58, 34],
    [40, 32],
    [24, 34],
    [10, 28],
    [4, 20],
    [6, 16],
  ];
  const pts = hints.map(([c, r]) => nearestWater(c, r));
  // SVG centers of cells
  return pts.map(([c, r]) => {
    const x = PAD_X + c * CELL + CELL / 2;
    const y = PAD_Y + r * CELL + CELL / 2;
    return { x, y, c, r };
  });
}

function renderFish(src) {
  const path = oceanSwimPath();
  const d = path
    .map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(" ");
  const size = 34;
  return `
  <path id="swim" d="${d}" fill="none" stroke="none"/>
  <g class="fish" aria-hidden="true">
    <animateMotion dur="28s" repeatCount="indefinite" rotate="auto">
      <mpath href="#swim" xlink:href="#swim"/>
    </animateMotion>
    <g class="fish-bob">
      <!-- Walnut fish faces left; flip so the nose leads along the path -->
      <image href="${src}" xlink:href="${src}" x="${-size / 2}" y="${-size / 2}" width="${size}" height="${size}" transform="scale(-1 1)"/>
    </g>
  </g>`;
}

// Don't use USERNAME — macOS sets that to the local account name.
const USER =
  process.env.WORLD_USER || process.env.GITHUB_ACTOR || "alibeli";
const TOKEN = process.env.GITHUB_TOKEN || "";

const W = 820;
const CELL = Math.floor((W - 40) / COLS); // fill width; Natural Earth is 2:1
const MAP_W = COLS * CELL;
const MAP_H = ROWS * CELL;
const PAD_X = Math.floor((W - MAP_W) / 2);
const PAD_Y = 78;
const H = PAD_Y + MAP_H + 16;

async function fetchContributions(login, token) {
  if (!token) return { total: 0, days: [] };
  const query = `
    query($login: String!) {
      user(login: $login) {
        contributionsCollection {
          contributionCalendar {
            totalContributions
            weeks { contributionDays { contributionCount date } }
          }
        }
      }
    }`;
  const res = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      "User-Agent": "alibeli-world",
    },
    body: JSON.stringify({ query, variables: { login } }),
  });
  if (!res.ok) {
    console.warn("GraphQL failed", res.status);
    return { total: 0, days: [] };
  }
  const json = await res.json();
  const cal = json?.data?.user?.contributionsCollection?.contributionCalendar;
  if (!cal) return { total: 0, days: [] };
  const days = cal.weeks.flatMap((w) => w.contributionDays);
  return { total: cal.totalContributions, days };
}

/** Land cells as [c,r] list for placing commit cubes. */
function landCells() {
  const cells = [];
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      if (LAND[r][c]) cells.push([c, r]);
    }
  }
  return cells;
}

/**
 * Sparse blue cubes — not 1:1 with commits (that would paint half the map).
 * ~1 cube per 12 commits, capped so continents stay readable.
 * Prefer city anchors first, then spread across land.
 */
function pickCommits(days, anchors, total) {
  if (total <= 0) return [];
  const target = Math.min(55, Math.max(8, Math.round(total / 12)));
  const cells = landCells();
  const picked = [];
  const used = new Set();

  const prefer = [...anchors];
  for (const [c, r] of prefer) {
    if (picked.length >= target) break;
    const key = `${c},${r}`;
    if (used.has(key) || !LAND[r]?.[c]) continue;
    used.add(key);
    picked.push({ c, r, delay: (picked.length * 0.08).toFixed(2) });
  }

  // Deterministic spread across remaining land from contribution days / index.
  const active = days.filter((d) => d.contributionCount > 0);
  let i = 0;
  while (picked.length < target && cells.length) {
    const seed = active[i % Math.max(active.length, 1)]?.date ?? `i${i}`;
    let h = 0;
    for (let k = 0; k < seed.length; k++) h = (h * 33 + seed.charCodeAt(k) + i * 17) >>> 0;
    const [c, r] = cells[h % cells.length];
    const key = `${c},${r}`;
    i++;
    if (used.has(key)) {
      if (i > cells.length * 3) break;
      continue;
    }
    used.add(key);
    picked.push({ c, r, delay: (picked.length * 0.08).toFixed(2) });
  }
  return picked;
}

function landCube(x, y) {
  // Beige land — CubeSendButton cream faces, soft ink edge
  const s = CELL - 0.5;
  const hi = Math.max(1.5, CELL * 0.28);
  return `<rect x="${x}" y="${y}" width="${s}" height="${s}" fill="#E8E4DA" stroke="#C8C2B4" stroke-width="0.55"/>
<rect x="${x}" y="${y}" width="${s}" height="${hi}" fill="#F7F5F0"/>
<rect x="${x}" y="${y}" width="${Math.max(1.2, CELL * 0.22)}" height="${s}" fill="#D2CEC4" opacity="0.85"/>`;
}

function commitCube(x, y, delay) {
  // Single-cell light blue cube + soft ping (weixijia-style marker)
  const s = CELL - 0.5;
  const hi = Math.max(1.5, CELL * 0.28);
  return `<g class="commit">
  <rect x="${x}" y="${y}" width="${s}" height="${s}" fill="#7EAFD2" stroke="#5A8FB8" stroke-width="0.7"/>
  <rect x="${x}" y="${y}" width="${s}" height="${hi}" fill="#A9C8E0"/>
  <rect x="${x}" y="${y}" width="${Math.max(1.2, CELL * 0.22)}" height="${s}" fill="#5A8FB8" opacity="0.8"/>
  <circle class="ring" cx="${x + CELL / 2}" cy="${y + CELL / 2}" r="${CELL * 0.35}" fill="#7EAFD2" opacity="0.8"/>
</g>`;
}

function render({ total, commits, utc }) {
  const land = [];
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      if (!LAND[r][c]) continue;
      const x = PAD_X + c * CELL;
      const y = PAD_Y + r * CELL;
      land.push(landCube(x, y));
    }
  }

  const blues = commits.map(({ c, r, delay }) => {
    const x = PAD_X + c * CELL;
    const y = PAD_Y + r * CELL;
    return commitCube(x, y, delay);
  });

  const totalLabel = total > 0 ? total.toLocaleString() : "—";
  const face = newsreaderFace();
  const fish = renderFish(fishDataUri());

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="t d">
  <title id="t">Alice's commit map</title>
  <desc id="d">${total} contributions this year — blue cubes mark commits; Walnut fish swims the oceans.</desc>
  <defs>
    <style><![CDATA[
      ${face}
      .ring{transform-box:fill-box;transform-origin:center;animation:ping 2.8s ease-out infinite}
      .fish{filter:drop-shadow(0 4px 8px rgba(10,10,10,.18))}
      .fish-bob{animation:fish-bob 1.6s ease-in-out infinite}
      @keyframes ping{0%{transform:scale(1);opacity:.75}80%,100%{transform:scale(4.2);opacity:0}}
      @keyframes fish-bob{
        0%,100%{transform:translate(0,0) rotate(-4deg)}
        40%{transform:translate(0,-5px) rotate(3deg)}
        70%{transform:translate(0,-2px) rotate(-2deg)}
      }
      @media (prefers-reduced-motion:reduce){
        .ring,.fish-bob{animation:none!important}
        .fish animateMotion{display:none}
      }
    ]]></style>
  </defs>

  <rect x="16" y="10" width="168" height="56" rx="8" fill="#F7F5F0" fill-opacity="0.95"/>
  <text x="28" y="38" font-family="Newsreader, Georgia, 'Times New Roman', serif" font-size="32" font-weight="500" fill="#0A0A0A">${totalLabel}</text>
  <text x="28" y="54" font-family="Newsreader, Georgia, 'Times New Roman', serif" font-size="12" font-weight="500" fill="#404040" letter-spacing="0.04em">commits</text>

  ${land.join("\n")}
  ${blues.join("\n")}
  ${fish}
</svg>
`;
}

const { total, days } = await fetchContributions(USER, TOKEN);
const commits = pickCommits(days, ANCHORS, total);
const utc = new Date().toISOString().slice(11, 16);

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, render({ total, commits, utc }));
console.log(`Wrote ${OUT} · ${total} contributions · ${commits.length} blue cubes`);
