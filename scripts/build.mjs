// Builds the GitHub profile README: one SVG card per section, in light and dark,
// plus README.md (uses <picture> so GitHub swaps them with the viewer's theme)
// and preview.html (a local stand-in for github.com/aaxion).
//
//   node scripts/build.mjs
//
// Edit profile.config.json, not the generated files. Styling follows the Yara
// brand: Inter only, one serif accent word, ink on white, rounded islands and pills.

import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "profile", "generated");
const config = JSON.parse(readFileSync(join(ROOT, "profile.config.json"), "utf8"));
mkdirSync(OUT, { recursive: true });

const W = 880; // GitHub renders profile READMEs ~830-880px wide; cards scale down with width=100%.
const R = 22; // shell radius
const IN = 8; // inset of islands inside a card
const RI = 15; // island radius (concentric with R at IN)
const GAP = 16; // gap between side-by-side cards

// ---------- helpers ----------

const esc = (s) =>
  String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const read = (file) => readFileSync(join(ROOT, file));
const b64 = (file) => read(file).toString("base64");

const FONTS = {
  sans: { family: "Inter", file: "fonts/inter.woff2", weight: "100 900" },
  pixel: { family: "Jacquard 12", file: "fonts/jacquard-12.woff2", weight: "400" },
};
const fontFace = (key) => {
  const f = FONTS[key];
  return `@font-face{font-family:'${f.family}';font-weight:${f.weight};src:url(data:font/woff2;base64,${b64(f.file)}) format('woff2');}`;
};

// Rough Inter advance width (em) for wrapping and centering; SVG has no text layout.
const EM = 0.53;
const textWidth = (s, size) => s.length * size * EM;
function wrap(text, maxWidth, size) {
  const maxChars = Math.floor(maxWidth / (size * EM));
  const lines = [];
  let line = "";
  for (const word of text.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (next.length > maxChars && line) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

// Phosphor regular icons (256 grid), inlined.
const icon = (name, x, y, size, fill) => {
  const inner = read(`assets/icons/${name}.svg`).toString().replace(/^[\s\S]*?<svg[^>]*>/, "").replace(/<\/svg>\s*$/, "");
  return `<g transform="translate(${x} ${y}) scale(${size / 256})" fill="${fill}">${inner}</g>`;
};

function svg({ width, height, title, fonts = ["sans"], css = "", body, theme }) {
  const vars = Object.entries(config.theme[theme])
    .map(([k, v]) => `--${k}:${v}`)
    .join(";");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-labelledby="title"><title id="title">${esc(title)}</title><style>
${fonts.map(fontFace).join("\n")}
svg{${vars}}
text{font-family:'Inter',ui-sans-serif,system-ui,sans-serif;font-weight:450}
.pixel{font-family:'Jacquard 12','Inter',sans-serif;font-weight:400}
.t1{fill:var(--text1)}.t2{fill:var(--text2)}.t3{fill:var(--text3)}
.num{font-feature-settings:'tnum'}
${css}
@media (prefers-reduced-motion:reduce){*{animation:none!important}}
</style>
<defs><filter id="lift" x="-5%" y="-5%" width="110%" height="120%"><feDropShadow dx="0" dy="1" stdDeviation="1.2" flood-color="#000" style="flood-opacity:var(--liftOpacity)"/></filter></defs>
${body}
</svg>`;
}

// The gray shell every card sits in, and the lighter islands inside it.
const shell = (x, y, w, h) =>
  `<rect x="${x + 0.5}" y="${y + 0.5}" width="${w - 1}" height="${h - 1}" rx="${R}" fill="var(--shell)" stroke="var(--shellLine)"/>`;
const island = (x, y, w, h, extra = "") =>
  `<rect x="${x + 0.5}" y="${y + 0.5}" width="${w - 1}" height="${h - 1}" rx="${RI}" fill="var(--island)" stroke="var(--islandLine)" filter="url(#lift)"${extra}/>`;

function primaryPill({ right, y, h = 36, label, size = 13 }) {
  const iconSize = 14;
  const gap = 6;
  const tw = textWidth(label, size);
  const w = Math.round(tw + iconSize + gap + 32);
  const x = right - w;
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${h / 2}" fill="var(--button)"/><text x="${x + 16}" y="${y + h / 2 + size * 0.36}" font-size="${size}" font-weight="550" fill="var(--buttonText)">${esc(label)}</text>${icon("arrow-up-right", x + 16 + tw + gap, y + (h - iconSize) / 2, iconSize, "var(--buttonText)")}`;
}

// ---------- the clover, dithered and lit ----------
// The official mark (assets/clover.svg) is flattened to polygons and sampled on a
// pixel grid. A distance field turns the flat mark into a rounded surface, a
// light orbits it, and each light position is ordered-dithered into one frame.
// The frames crossfade in a loop. Deterministic, so builds are reproducible.

function cloverPolygons() {
  const paths = [...read("assets/clover.svg").toString().matchAll(/ d="([^"]+)"/g)].map((m) => m[1]);
  const d = paths.reduce((a, b) => (b.length > a.length ? b : a)); // the mark; the other path is a sliver
  const tokens = d.match(/[MLCZ]|-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?/gi);
  const rings = [];
  let ring = [];
  let i = 0;
  let cmd = "";
  let cur = [0, 0];
  const num = () => parseFloat(tokens[i++]);
  while (i < tokens.length) {
    if (/[MLCZ]/i.test(tokens[i])) cmd = tokens[i++].toUpperCase();
    if (cmd === "M") {
      if (ring.length) rings.push(ring);
      cur = [num(), num()];
      ring = [cur];
      cmd = "L";
    } else if (cmd === "L") {
      cur = [num(), num()];
      ring.push(cur);
    } else if (cmd === "C") {
      const [x1, y1, x2, y2, x, y] = [num(), num(), num(), num(), num(), num()];
      const [x0, y0] = cur;
      for (let s = 1; s <= 12; s++) {
        const t = s / 12;
        const u = 1 - t;
        ring.push([
          u * u * u * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x,
          u * u * u * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y,
        ]);
      }
      cur = [x, y];
    } else if (cmd === "Z") {
      if (ring.length) rings.push(ring);
      ring = [];
    }
  }
  if (ring.length) rings.push(ring);
  return rings;
}

function insideNonzero(rings, x, y) {
  let wn = 0;
  for (const r of rings) {
    for (let k = 0; k < r.length; k++) {
      const [x1, y1] = r[k];
      const [x2, y2] = r[(k + 1) % r.length];
      const cross = (x2 - x1) * (y - y1) - (x - x1) * (y2 - y1);
      if (y1 <= y) {
        if (y2 > y && cross > 0) wn++;
      } else if (y2 <= y && cross < 0) wn--;
    }
  }
  return wn !== 0;
}

const BAYER = [
  [0, 32, 8, 40, 2, 34, 10, 42],
  [48, 16, 56, 24, 50, 18, 58, 26],
  [12, 44, 4, 36, 14, 46, 6, 38],
  [60, 28, 52, 20, 62, 30, 54, 22],
  [3, 35, 11, 43, 1, 33, 9, 41],
  [51, 19, 59, 27, 49, 17, 57, 25],
  [15, 47, 7, 39, 13, 45, 5, 37],
  [63, 31, 55, 23, 61, 29, 53, 21],
];

function rand(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const FRAMES = 12;
const CYCLE = 9; // seconds per orbit of the light

// Precompute the lit surface once; themes only change how it is dithered.
function cloverSurface({ size, cell }) {
  const rings = cloverPolygons();
  const scale = size / 793;
  const cols = Math.ceil((796 * scale) / cell);
  const rows = Math.ceil((793 * scale) / cell);
  const pad = 2;
  const gw = cols + pad * 2;
  const gh = rows + pad * 2;
  const inside = new Uint8Array(gw * gh);
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++)
      inside[(j + pad) * gw + i + pad] = insideNonzero(rings, ((i + 0.5) * cell) / scale, ((j + 0.5) * cell) / scale) ? 1 : 0;

  // two-pass chamfer distance to the edge, in cells
  const dist = new Float32Array(gw * gh).map((_, k) => (inside[k] ? 1e9 : 0));
  const relax = (k, n, w) => {
    if (dist[n] + w < dist[k]) dist[k] = dist[n] + w;
  };
  for (let y = 1; y < gh - 1; y++)
    for (let x = 1; x < gw - 1; x++) {
      const k = y * gw + x;
      relax(k, k - 1, 1);
      relax(k, k - gw, 1);
      relax(k, k - gw - 1, Math.SQRT2);
      relax(k, k - gw + 1, Math.SQRT2);
    }
  for (let y = gh - 2; y > 0; y--)
    for (let x = gw - 2; x > 0; x--) {
      const k = y * gw + x;
      relax(k, k + 1, 1);
      relax(k, k + gw, 1);
      relax(k, k + gw + 1, Math.SQRT2);
      relax(k, k + gw - 1, Math.SQRT2);
    }

  // rounded profile, then normals from its gradient
  const D = 10;
  const hgt = new Float32Array(gw * gh).map((_, k) => {
    const t = Math.min(dist[k] / D, 1);
    return Math.sqrt(1 - (1 - t) ** 2) * D;
  });
  const cells = [];
  for (let y = 1; y < gh - 1; y++)
    for (let x = 1; x < gw - 1; x++) {
      const k = y * gw + x;
      if (!inside[k]) continue;
      const hx = (hgt[k + 1] - hgt[k - 1]) / 2;
      const hy = (hgt[k + gw] - hgt[k - gw]) / 2;
      const n = Math.hypot(hx, hy, 1);
      cells.push({ i: x - pad, j: y - pad, nx: -hx / n, ny: -hy / n, nz: 1 / n });
    }
  return { cells, w: cols * cell, h: rows * cell };
}

function ditherFrame(surface, x0, y0, cell, value) {
  let solid = "";
  let soft = "";
  for (const c of surface.cells) {
    const v = value(c);
    const t = (BAYER[c.j % 8][c.i % 8] + 0.5) / 64;
    const rect = `M${x0 + c.i * cell} ${y0 + c.j * cell}h${cell - 1}v${cell - 1}h-${cell - 1}z`;
    if (v > t) solid += rect;
    else if (v > t * 0.5) soft += rect;
  }
  return { solid, soft };
}

function lighting(c, angle) {
  const L = [Math.cos(angle) * 0.75, Math.sin(angle) * 0.75, 0.66];
  const ln = Math.hypot(...L);
  const [lx, ly, lz] = L.map((v) => v / ln);
  const hn = Math.hypot(lx, ly, lz + 1);
  const diffuse = Math.max(0, c.nx * lx + c.ny * ly + c.nz * lz);
  const spec = Math.max(0, c.nx * (lx / hn) + c.ny * (ly / hn) + c.nz * ((lz + 1) / hn)) ** 28;
  return { diffuse, spec };
}

// The clover: a still, top-left-lit dither, a dithered glint that sweeps across
// it, and dotted rings that pulse outward from it.
function cloverArt({ surface, x0, y0, cell, theme, cx, cy }) {
  const angle = -Math.PI * 0.75;
  const dark = theme === "dark";
  const base = ditherFrame(surface, x0, y0, cell, (c) => {
    const { diffuse, spec } = lighting(c, angle);
    return dark
      ? Math.min(1, 0.1 + 0.6 * diffuse ** 1.6 + 0.9 * spec)
      : Math.min(0.97, Math.max(0.12, 1 - (0.7 * diffuse ** 2.2 + 0.95 * spec)));
  });
  const hot = ditherFrame(surface, x0, y0, cell, (c) => {
    const { diffuse } = lighting(c, angle);
    return dark ? Math.min(1, 0.55 + 0.6 * diffuse) : Math.max(0, 0.45 - 0.5 * diffuse);
  });
  const silhouette = surface.cells.map((c) => `M${x0 + c.i * cell} ${y0 + c.j * cell}h${cell}v${cell}h-${cell}z`).join("");

  const svg = `<path d="${silhouette}" fill="var(--island)"/><path d="${base.soft}" fill="var(--inkSoft)"/><path d="${base.solid}" fill="var(--ink)"/>
<mask id="glint" maskUnits="userSpaceOnUse"><g transform="rotate(22 ${cx} ${cy})"><rect class="band" x="${cx - 470}" y="${cy - 300}" width="110" height="600" fill="url(#bandFade)"/></g></mask>
<linearGradient id="bandFade" x1="0" x2="1" y1="0" y2="0"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
<g mask="url(#glint)"><path d="${silhouette}" fill="var(--island)"/><path d="${hot.soft}" fill="var(--inkSoft)"/><path d="${hot.solid}" fill="var(--ink)"/></g>`;

  const css = `.band{animation:sweep 5.5s cubic-bezier(.45,0,.25,1) infinite}
@keyframes sweep{0%{transform:translateX(120px)}50%{transform:translateX(820px)}100%{transform:translateX(820px)}}`;
  return { svg, css };
}

// Drifting dust at three depths. Each layer is drawn twice, one width apart, and
// slides left by exactly one width per loop, so the motion never jumps. Nearer
// layers are brighter, larger and faster.
function starfield({ x0, y0, w, h }) {
  const next = rand(11);
  const layers = [
    { cell: 2, density: 0.005, opacity: 0.25, secs: 140 },
    { cell: 3, density: 0.003, opacity: 0.4, secs: 90 },
    { cell: 3, density: 0.0012, opacity: 0.7, secs: 55 },
  ];
  const step = 3;
  const svg = layers
    .map((l, k) => {
      let d = "";
      for (let y = y0 + 4; y < y0 + h - 6; y += step)
        for (let x = x0; x < x0 + w; x += step) {
          if (next() >= l.density) continue;
          for (const dx of [0, w]) d += `M${x + dx} ${y}h${l.cell - 1}v${l.cell - 1}h-${l.cell - 1}z`;
        }
      return `<path class="drift d${k}" d="${d}" fill="var(--ink)" opacity="${l.opacity}"/>`;
    })
    .join("");
  const css =
    layers.map((l, k) => `.d${k}{animation:drift ${l.secs}s linear infinite}`).join("\n") +
    `\n@keyframes drift{from{transform:translateX(0)}to{transform:translateX(-${w}px)}}`;
  return { svg, css };
}

// ---------- cards ----------

function statusPill(x, y, label) {
  const h = 28;
  const size = 12.5;
  const tw = textWidth(label, size);
  const w = Math.round(tw + 26 + 26);
  const dots = [0, 1, 2]
    .map((k) => `<circle class="dot" style="animation-delay:${k * 0.14}s" cx="${x + 12 + tw + 8 + k * 6}" cy="${y + h / 2 + 1}" r="1.8" fill="var(--text2)"/>`)
    .join("");
  return {
    svg: `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${h / 2}" fill="var(--shell)"/>
<text x="${x + 12}" y="${y + h / 2 + 4.5}" font-size="${size}" font-weight="550" class="t1">${esc(label)}</text>${dots}`,
    css: `.dot{transform-box:fill-box;transform-origin:center;animation:bounce 1.1s ease-in-out infinite}
@keyframes bounce{0%,60%,100%{transform:translateY(0)}30%{transform:translateY(-3.5px)}}`,
  };
}

function header(theme) {
  const p = config.profile;
  const artH = 300;
  const cell = 3;
  const size = 222;
  const surface = (header.surface ??= cloverSurface({ size, cell }));
  const cx = W / 2;
  const cy = IN + artH / 2;
  const x0 = Math.round(cx - surface.w / 2);
  const y0 = Math.round(cy - surface.h / 2);
  // The art panel is black in both themes: render it with the dark palette.
  const art = cloverArt({ surface, x0, y0, cell, theme: "dark", cx, cy });
  const darkVars = Object.entries(config.theme.dark)
    .filter(([k]) => ["island", "islandLine", "ink", "inkSoft", "shell", "text1", "text2"].includes(k))
    .map(([k, v]) => `--${k}:${v}`)
    .join(";");
  const stars = starfield({ x0: IN, y0: IN, w: W - IN * 2, h: artH });
  const status = statusPill(IN + 14, IN + 14, p.status);

  const nameY = IN + artH + 66;
  const introLines = wrap(p.intro, W - 48 - 120, 15);
  const intro = introLines
    .map((l, i) => `<text x="24" y="${nameY + 34 + i * 24}" font-size="15" class="t2">${esc(l)}</text>`)
    .join("");
  const H = nameY + 34 + (introLines.length - 1) * 24 + 28;

  const body = `${shell(0, 0, W, H)}
<clipPath id="art"><rect x="${IN}" y="${IN}" width="${W - IN * 2}" height="${artH}" rx="${RI}"/></clipPath>
<g style="${darkVars}">
${island(IN, IN, W - IN * 2, artH)}
<g clip-path="url(#art)">
${stars.svg}
${art.svg}
</g>
${status.svg}
</g>
<text x="22" y="${nameY}" font-size="60" class="pixel t1">${esc(p.name)}</text>
${intro}`;

  return svg({
    width: W,
    height: H,
    theme,
    title: p.name,
    fonts: ["sans", "pixel"],
    css: `${art.css}\n${stars.css}\n${status.css}`,
    body,
  });
}

function projectCard(project, index, theme) {
  const w = W / 2;
  const cw = w - GAP / 2;
  const x = index === 0 ? 0 : GAP / 2;
  const bannerH = 196;
  const titleY = IN + bannerH + 38;
  const descY = titleY + 26;
  const lines = wrap(project.description, cw - 44, 14).slice(0, 2);
  const footY = descY + 2 * 22 + 4;
  const H = footY + 36 + 16;

  const body = `${shell(x, 0, cw, H)}
<clipPath id="b"><rect x="${x + IN + 1}" y="${IN + 1}" width="${cw - IN * 2 - 2}" height="${bannerH - 2}" rx="${RI - 1}"/></clipPath>
${island(x + IN, IN, cw - IN * 2, bannerH)}
<image href="data:image/jpeg;base64,${b64(project.banner[theme])}" x="${x + IN + 1}" y="${IN + 1}" width="${cw - IN * 2 - 2}" height="${bannerH - 2}" preserveAspectRatio="xMidYMid slice" clip-path="url(#b)"/>
<text x="${x + 22}" y="${titleY}" font-size="20" font-weight="600" letter-spacing="-0.35" class="t1">${esc(project.name)}</text>
${lines.map((l, i) => `<text x="${x + 22}" y="${descY + i * 22}" font-size="14" class="t2">${esc(l)}</text>`).join("")}
<text x="${x + 22}" y="${footY + 23}" font-size="13" class="t3 num">${esc(project.meta)}</text>
${primaryPill({ right: x + cw - 16, y: footY, label: project.cta })}`;

  return svg({ width: w, height: H, theme, title: `${project.name}: ${project.description}`, body });
}

function writing(theme) {
  const rows = config.writing.rows;
  const rowH = 48;
  const listTop = 50;
  const listH = rows.length * rowH;
  const H = listTop + listH + IN;
  const list = rows
    .map((r, i) => {
      const y = listTop + i * rowH;
      const sep = i ? `<line x1="${IN + 16}" y1="${y + 0.5}" x2="${W - IN - 16}" y2="${y + 0.5}" stroke="var(--islandLine)"/>` : "";
      return `${sep}<text x="${IN + 16}" y="${y + 29}" font-size="14.5" class="t1">${esc(r.title)}</text><text x="${W - IN - 16}" y="${y + 29}" font-size="13.5" class="t3 num" text-anchor="end">${esc(r.date)}</text>`;
    })
    .join("");
  const body = `${shell(0, 0, W, H)}
<text x="22" y="32" font-size="15" font-weight="600" letter-spacing="-0.2" class="t1">Writing</text>
${island(IN, listTop, W - IN * 2, listH)}
${list}`;
  return svg({ width: W, height: H, theme, title: "Writing", body });
}

// Link pills: four images side by side, laid out as one row of equal pills with even gaps.
function linkPill(link, index, theme) {
  const n = config.links.length;
  const slot = W / n;
  const gap = 12;
  const pw = (W - gap * (n - 1)) / n;
  const x = index * (pw + gap) - index * slot;
  const h = 48;
  const size = 14;
  const iconSize = 18;
  const contentW = iconSize + 8 + textWidth(link.label, size);
  const cx = x + (pw - contentW) / 2;
  const body = `<rect x="${x + 0.5}" y="0.5" width="${pw - 1}" height="${h - 1}" rx="${h / 2}" fill="var(--shell)" stroke="var(--shellLine)"/>
${icon(link.icon, cx, (h - iconSize) / 2, iconSize, "var(--text1)")}
<text x="${cx + iconSize + 8}" y="${h / 2 + 5}" font-size="${size}" font-weight="550" class="t1">${esc(link.label)}</text>`;
  return svg({ width: slot, height: h, theme, title: link.label, body });
}

// ---------- build ----------

const cards = []; // { name, href, width, alt, row? }
for (const f of readdirSync(OUT)) if (f.endsWith(".svg")) rmSync(join(OUT, f));
function emit(name, render, meta) {
  const out = { light: render("light"), dark: render("dark") };
  const hash = createHash("sha1").update(out.light).update(out.dark).digest("hex").slice(0, 8);
  const file = (t) => `${name}-${t}-${hash}.svg`;
  for (const t of ["light", "dark"]) writeFileSync(join(OUT, file(t)), out[t]);
  cards.push({ name, light: file("light"), dark: file("dark"), ...meta });
}

emit("header", header, { href: config.profile.siteUrl, width: "100%", alt: config.profile.name });
config.projects.forEach((project, i) =>
  emit(`project-${i + 1}`, (t) => projectCard(project, i, t), {
    href: project.url,
    width: "50%",
    alt: `${project.name}: ${project.description}`,
    row: "projects",
  }),
);
emit("writing", writing, { href: config.writing.url, width: "100%", alt: "Writing" });
config.links.forEach((link, i) =>
  emit(`link-${i + 1}`, (t) => linkPill(link, i, t), { href: link.url, width: "25%", alt: link.label, row: "links" }),
);

const version = createHash("sha1").update(cards.map((c) => c.dark).join()).digest("hex").slice(0, 10);

function picture(c) {
  const src = (t) => `./profile/generated/${c[t]}`;
  return `<a href="${esc(c.href)}"><picture><source media="(prefers-color-scheme: dark)" srcset="${src("dark")}"><source media="(prefers-color-scheme: light)" srcset="${src("light")}"><img src="${src("dark")}" width="${c.width}" alt="${esc(c.alt)}"></picture></a>`;
}

// Images on one line with no whitespace between them sit side by side on GitHub.
const groups = [];
for (const c of cards) {
  const last = groups[groups.length - 1];
  if (c.row && last && last.row === c.row) last.items.push(c);
  else groups.push({ row: c.row, items: [c] });
}

writeFileSync(
  join(ROOT, "README.md"),
  `<!-- Generated by scripts/build.mjs. Edit profile.config.json, not this file. -->
${groups.map((g) => g.items.map(picture).join("")).join("\n\n")}
`,
);

// preview.html: GitHub-ish profile page with a theme switch, reading the same SVGs.
const previewCards = groups
  .map(
    (g) =>
      `<div class="row">${g.items
        .map(
          (c) =>
            `<a href="${esc(c.href)}" style="width:${c.width}"><img data-light="${c.light}" data-dark="${c.dark}" src="profile/generated/${c.dark}" alt="${esc(c.alt)}"></a>`,
        )
        .join("")}</div>`,
  )
  .join("\n");

writeFileSync(
  join(ROOT, "preview.html"),
  `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>aaxion · GitHub profile preview</title>
<style>
  :root{color-scheme:dark;--bg:#0d1117;--fg:#e6edf3;--muted:#9198a1;--border:#3d444d;--card:#151b23}
  :root[data-theme=light]{color-scheme:light;--bg:#ffffff;--fg:#1f2328;--muted:#59636e;--border:#d1d9e0;--card:#f6f8fa}
  *{box-sizing:border-box}
  body{margin:0;background:var(--bg);color:var(--fg);font:14px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI","Noto Sans",Helvetica,Arial,sans-serif}
  .bar{position:sticky;top:0;z-index:1;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 24px;border-bottom:1px solid var(--border);background:var(--bg)}
  .bar b{font-weight:600}
  .switch{display:flex;border:1px solid var(--border);border-radius:8px;overflow:hidden}
  .switch button{border:0;padding:5px 12px;background:transparent;color:var(--muted);font:inherit;cursor:pointer}
  .switch button[aria-pressed=true]{background:var(--card);color:var(--fg)}
  .layout{display:grid;grid-template-columns:296px minmax(0,1fr);gap:24px;max-width:1280px;margin:0 auto;padding:32px 24px}
  .avatar{width:100%;aspect-ratio:1;border-radius:50%;border:1px solid var(--border);background:var(--card);display:grid;place-items:center;font-size:64px;color:var(--muted)}
  .side h1{margin:16px 0 0;font-size:24px;line-height:1.25;font-weight:600}
  .side .login{font-size:20px;font-weight:300;color:var(--muted)}
  .side p{margin:16px 0}
  .readme{border:1px solid var(--border);border-radius:6px;padding:24px}
  .readme .crumb{font-size:12px;color:var(--muted);margin:0 0 16px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace}
  .row{display:flex;margin:0 0 16px}
  .row a{display:block}
  .row img{display:block;width:100%;height:auto}
  @media (max-width:860px){.layout{grid-template-columns:1fr}.side{display:flex;gap:16px;align-items:center}.avatar{width:72px;font-size:28px}}
</style>
</head>
<body>
<div class="bar"><span><b>Preview</b> · github.com/aaxion</span>
<div class="switch" role="group" aria-label="Theme"><button data-theme="light">Light</button><button data-theme="dark">Dark</button></div></div>
<div class="layout">
<aside class="side"><div class="avatar">A</div><div><h1>Abdullah</h1><div class="login">aaxion</div><p>helping a billion people find work they love</p></div></aside>
<main><div class="readme"><p class="crumb">aaxion / README.md</p>
${previewCards}
</div></main>
</div>
<script>
  const setTheme = (t) => {
    document.documentElement.dataset.theme = t;
    document.querySelectorAll('img[data-dark]').forEach((img) => {
      img.src = 'profile/generated/' + img.dataset[t];
    });
    document.querySelectorAll('.switch button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.theme === t)));
  };
  document.querySelectorAll('.switch button').forEach((b) => b.addEventListener('click', () => setTheme(b.dataset.theme)));
  setTheme(matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
</script>
</body>
</html>
`,
);

console.log(`Built ${cards.length} cards x 2 themes (v=${version}) -> profile/generated, README.md, preview.html`);
