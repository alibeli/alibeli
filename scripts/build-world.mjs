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
const FISH_PATH = join(ROOT, "assets/fish.png");

function fishDataUri() {
  const b64 = readFileSync(FISH_PATH).toString("base64");
  return `data:image/png;base64,${b64}`;
}

/** 5×7-ish pixel glyphs for the beige cube greeting (GitHub strips custom fonts). */
const GLYPHS = {
  H: ["#...#", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
  i: ["..#..", ".....", "###..", "..#..", "..#..", "..#..", ".###."],
  I: [".###.", "..#..", "..#..", "..#..", "..#..", "..#..", ".###."],
  "'": ["#.", "#.", "..", "..", "..", "..", ".."],
  m: [".....", ".....", "##.##", "#.#.#", "#.#.#", "#.#.#", "#.#.#"],
  A: [".###.", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
  l: ["#....", "#....", "#....", "#....", "#....", "#....", "####."],
  c: [".....", ".....", ".###.", "#....", "#....", "#....", ".###."],
  e: [".....", ".....", ".###.", "#...#", "#####", "#....", ".###."],
  "!": ["#", "#", "#", "#", ".", ".", "#"],
  " ": ["...", "...", "...", "...", "...", "...", "..."],
};

const GREETING = "Hi I'm Alice!";

function greetingLayout(cell) {
  const gap = 1;
  const rows = 7;
  let cursor = 0;
  const pixels = [];
  for (let gi = 0; gi < GREETING.length; gi++) {
    const g = GLYPHS[GREETING[gi]];
    if (!g) continue;
    const w = Math.max(...g.map((r) => r.length));
    for (let r = 0; r < rows; r++) {
      const line = g[r] ?? "";
      for (let c = 0; c < w; c++) {
        if (line[c] === "#") pixels.push([cursor + c, r]);
      }
    }
    cursor += w + (gi < GREETING.length - 1 ? gap : 0);
  }
  const titleW = cursor * cell;
  const titleH = rows * cell;
  const originX = Math.floor((W - titleW) / 2);
  const originY = 0;
  return { pixels, cell, titleW, titleH, originX, originY };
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

const CELL = 8; // Natural Earth is 2:1 (96×48)
const TITLE_CELL = 11; // larger beige cubes so the greeting reads on white README
const PAD_X = 0;
const MAP_W = COLS * CELL;
const MAP_H = ROWS * CELL;
const W = MAP_W;
const TITLE = greetingLayout(TITLE_CELL);
const PAD_Y = TITLE.titleH + CELL; // greeting + one-cell gap above the map
const H = PAD_Y + MAP_H;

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

function beigeCube(x, y, cell = CELL, { ink = false } = {}) {
  // Beige land — CubeSendButton cream faces, soft ink edge
  // Title cubes get a stronger edge so letterforms read on white README embeds.
  const s = cell - 0.5;
  const hi = Math.max(1.5, cell * 0.28);
  const face = ink ? "#E0D9CC" : "#E8E4DA";
  const stroke = ink ? "#8A8376" : "#C8C2B4";
  const strokeW = ink ? Math.max(0.9, cell * 0.08) : 0.55;
  const top = ink ? "#F3EEE4" : "#F7F5F0";
  const side = ink ? "#C4BBAE" : "#D2CEC4";
  return `<rect x="${x}" y="${y}" width="${s}" height="${s}" fill="${face}" stroke="${stroke}" stroke-width="${strokeW}"/>
<rect x="${x}" y="${y}" width="${s}" height="${hi}" fill="${top}"/>
<rect x="${x}" y="${y}" width="${Math.max(1.2, cell * 0.22)}" height="${s}" fill="${side}" opacity="0.9"/>`;
}

function landCube(x, y) {
  return beigeCube(x, y, CELL);
}

function titleCube(x, y) {
  return beigeCube(x, y, TITLE_CELL, { ink: true });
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

  const title = TITLE.pixels.map(([c, r]) =>
    titleCube(TITLE.originX + c * TITLE.cell, TITLE.originY + r * TITLE.cell)
  );
  const fish = renderFish(fishDataUri());

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="t d">
  <title id="t">Hi I'm Alice!</title>
  <desc id="d">Pixel world map — blue cubes mark commits; Walnut fish swims the oceans.</desc>
  <defs>
    <style><![CDATA[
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

  ${title.join("\n")}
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
