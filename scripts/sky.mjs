// Draws the contribution graph as a night sky: one star per day, a small
// constellation per month, and a Milky Way that thickens in busy weeks.
// Usage: GITHUB_TOKEN=... node scripts/sky.mjs <login> <outdir>
//        node scripts/sky.mjs --data calendar.json <outdir>
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const args = process.argv.slice(2);
const outdir = args.at(-1);

async function fetchCalendar(login) {
  const query = `query($login:String!){user(login:$login){contributionsCollection{contributionCalendar{
    totalContributions weeks{contributionDays{date contributionCount contributionLevel weekday}}}}}}`;
  const res = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: { authorization: `bearer ${process.env.GITHUB_TOKEN}`, "user-agent": "contribution-sky" },
    body: JSON.stringify({ query, variables: { login } }),
  });
  const json = await res.json();
  if (!res.ok || json.errors || !json.data?.user) throw new Error(`GitHub API ${res.status}: ${JSON.stringify(json)}`);
  return json.data.user.contributionsCollection.contributionCalendar;
}

const calendar = args[0] === "--data"
  ? JSON.parse(readFileSync(args[1], "utf8")).data.viewer.contributionsCollection.contributionCalendar
  : await fetchCalendar(args[0]);

const THEMES = {
  dark: { bg: "#0a0e1a", border: "#1d2436", title: "#f4f6fc", text: "#8a96b8", line: "#93a7dc", empty: "#4a5678",
          haze: "#6f86d6", hazeMax: 0.2, glow: [0.22, 0.5], stars: ["#8fa3d6", "#b5ccff", "#fff6e6", "#ffb071"] },
  light: { bg: "#eef2f8", border: "#d3dbe9", title: "#141c33", text: "#56607a", line: "#5b74b8", empty: "#a9b3c9",
           haze: "#7d97dc", hazeMax: 0.17, glow: [0, 0.35], stars: ["#7382a8", "#46557f", "#141c33", "#c4602a"] },
};
const LEVELS = ["NONE", "FIRST_QUARTILE", "SECOND_QUARTILE", "THIRD_QUARTILE", "FOURTH_QUARTILE"];
const W = 1280, H = 320, X0 = 42, Y0 = 74, STEP = 23;
const CYCLE = 24, SWEEP = 0.085; // seconds per loop, seconds per week column
const FIGURE_STARS = 7; // most stars joined in one month's constellation

// Stable pseudo-random number in [-1, 1], so a day keeps its place between runs.
function noise(text) {
  let h = 2166136261;
  for (const c of text) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  h = Math.imul(h ^ (h >>> 15), 2246822507);
  return ((h ^ (h >>> 13)) >>> 0) / 2147483647.5 - 1;
}

const max = Math.max(1, ...calendar.weeks.flatMap((w) => w.contributionDays.map((d) => d.contributionCount)));
const days = calendar.weeks.flatMap((week, col) => week.contributionDays.map((d) => ({
  ...d, col,
  x: +(X0 + col * STEP + noise(`${d.date}x`) * 5).toFixed(1),
  y: +(Y0 + d.weekday * STEP + noise(`${d.date}y`) * 5).toFixed(1),
  r: +(1.5 + 5 * Math.log1p(d.contributionCount) / Math.log1p(max)).toFixed(1),
  level: LEVELS.indexOf(d.contributionLevel),
})));
const active = days.filter((d) => d.level > 0);
const months = Map.groupBy ? Map.groupBy(days, (d) => d.date.slice(0, 7)) : days.reduce((m, d) => {
  const k = d.date.slice(0, 7);
  return m.set(k, [...(m.get(k) ?? []), d]);
}, new Map());

// Join a month's busiest days with the shortest set of lines (Prim's algorithm).
function figure(month) {
  const rest = month.filter((d) => d.level > 0)
    .sort((a, b) => b.contributionCount - a.contributionCount || a.date.localeCompare(b.date)).slice(0, FIGURE_STARS);
  if (rest.length < 3) return [];
  const joined = [rest.shift()], edges = [];
  while (rest.length) {
    let best = { dist: Infinity };
    for (const a of joined) for (const b of rest) {
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      if (dist < best.dist) best = { a, b, dist };
    }
    edges.push(best);
    joined.push(...rest.splice(rest.indexOf(best.b), 1));
  }
  return edges;
}

// Stop lines short of the stars, as printed star charts do.
function segment({ a, b, dist }) {
  const ga = a.r + 3, gb = b.r + 3;
  if (dist <= ga + gb + 2) return "";
  const p = (t) => `${(a.x + (b.x - a.x) * t).toFixed(1)} ${(a.y + (b.y - a.y) * t).toFixed(1)}`;
  return `M${p(ga / dist)}L${p(1 - gb / dist)}`;
}

const figures = [...months].map(([key, list]) => ({
  name: new Date(`${key}-01T00:00:00Z`).toLocaleString("en", { month: "short", timeZone: "UTC" }),
  x: (list[0].col + list.at(-1).col) / 2 * STEP + X0,
  span: list.length, end: list.at(-1).col,
  lines: figure(list).map(segment).filter(Boolean),
}));

const weekTotals = calendar.weeks.map((w) => w.contributionDays.reduce((n, d) => n + d.contributionCount, 0));
const maxWeek = Math.max(1, ...weekTotals);

function render(t) {
  const delay = (s) => `style="animation-delay:${s.toFixed(2)}s"`;
  const total = calendar.totalContributions.toLocaleString("en");
  const font = `font-family="-apple-system,BlinkMacSystemFont,'Segoe UI','Noto Sans',Helvetica,Arial,sans-serif"`;
  const midY = Y0 + 3 * STEP;
  const haze = weekTotals.map((n, col) => {
    const k = Math.sqrt(n / maxWeek);
    if (k === 0) return "";
    return `<ellipse cx="${X0 + col * STEP}" cy="${(midY + Math.sin(col / 7) * 16).toFixed(1)}" rx="48" ry="${(20 + 50 * k).toFixed(1)}" opacity="${(t.hazeMax * k * k).toFixed(3)}"/>`;
  }).join("");
  const star = (d) => {
    const fill = t.stars[d.level - 1];
    const glow = d.level > 2 && t.glow[d.level - 3] ? `<circle cx="${d.x}" cy="${d.y}" r="${(d.r * 3.2).toFixed(1)}" fill="url(#h${d.level})" class="t" style="animation-delay:${(noise(d.date) * 3 - 3).toFixed(1)}s"/>` : "";
    const k = d.r * 2.7;
    const spikes = d.level === 4 ? `<path d="M${(d.x - k).toFixed(1)} ${d.y}h${(2 * k).toFixed(1)}M${d.x} ${(d.y - k).toFixed(1)}v${(2 * k).toFixed(1)}" stroke="${fill}" stroke-width=".8" stroke-opacity=".6"/>` : "";
    return `<g class="s" ${delay(d.col * SWEEP)}>${glow}${spikes}<circle cx="${d.x}" cy="${d.y}" r="${d.r}" fill="${fill}"/></g>`;
  };
  const halo = (level) => `<radialGradient id="h${level}"><stop stop-color="${t.stars[level - 1]}" stop-opacity="${t.glow[level - 3]}"/><stop offset="1" stop-color="${t.stars[level - 1]}" stop-opacity="0"/></radialGradient>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${total} contributions in the last year, drawn as a night sky with one constellation per month">
<style>
.s{transform-box:fill-box;transform-origin:center;animation:s ${CYCLE}s ease-out infinite backwards}
.l{stroke-dasharray:1;animation:l ${CYCLE}s ease-out infinite backwards}
.z{animation:z ${CYCLE}s ease-in-out infinite}
.t{animation:t 5s ease-in-out infinite}
.m{opacity:0;animation:m ${CYCLE}s linear infinite}
@keyframes s{0%{opacity:.18;transform:scale(.5)}1.5%{opacity:1;transform:scale(1.5)}4%,78%{opacity:1;transform:scale(1)}83%,100%{opacity:.18;transform:scale(.5)}}
@keyframes l{0%{stroke-dashoffset:1;opacity:1}5%,75%{stroke-dashoffset:0;opacity:1}79%{stroke-dashoffset:0;opacity:0}100%{stroke-dashoffset:1;opacity:0}}
@keyframes z{0%,100%{opacity:.25}26%,78%{opacity:1}84%{opacity:.25}}
@keyframes t{50%{opacity:.45}}
@keyframes m{0%,45%{opacity:0;transform:translate(0,0)}45.8%{opacity:1}48%{opacity:0;transform:translate(-330px,120px)}100%{opacity:0;transform:translate(-330px,120px)}}
@media(prefers-reduced-motion:reduce){.s,.l,.z,.t,.m{animation:none}}
</style>
<defs>${halo(3)}${halo(4)}
<linearGradient id="g"><stop stop-color="${t.title}"/><stop offset="1" stop-color="${t.title}" stop-opacity="0"/></linearGradient>
<filter id="b" x="-10%" y="-40%" width="120%" height="180%"><feGaussianBlur stdDeviation="30"/></filter>
<clipPath id="c"><rect x="1" y="1" width="${W - 2}" height="${H - 2}" rx="17"/></clipPath></defs>
<rect x=".5" y=".5" width="${W - 1}" height="${H - 1}" rx="18" fill="${t.bg}" stroke="${t.border}"/>
<g clip-path="url(#c)"><g class="z" filter="url(#b)" fill="${t.haze}">${haze}</g>
<path class="m" d="M560 36L650 3.3" stroke="url(#g)" stroke-width="2" stroke-linecap="round"/></g>
<g fill="${t.empty}">${days.filter((d) => d.level === 0).map((d) => `<circle cx="${d.x}" cy="${d.y}" r="${(1 + noise(d.date) * 0.35).toFixed(2)}"/>`).join("")}</g>
<g stroke="${t.line}" stroke-width="1.6" fill="none">
${figures.map((f) => f.lines.map((d, i) => `<path class="l" pathLength="1" d="${d}" ${delay(f.end * SWEEP + 0.3 + i * 0.12)}/>`).join("")).filter(Boolean).join("\n")}
</g>
${active.map(star).join("\n")}
<g ${font} font-size="17" fill="${t.text}" text-anchor="middle">${figures.filter((f) => f.span > 13).map((f) => `<text x="${f.x.toFixed(1)}" y="38">${f.name}</text>`).join("")}</g>
<text x="${X0 - 5}" y="${H - 32}" ${font} font-size="18" fill="${t.text}"><tspan font-size="34" font-weight="700" fill="${t.title}">${total}</tspan><tspan dx="10">contributions in the last year</tspan></text>
<text x="${W - X0 + 5}" y="${H - 32}" text-anchor="end" ${font} font-size="18" fill="${t.text}">Each month is a constellation</text>
</svg>
`;
}

mkdirSync(outdir, { recursive: true });
for (const [name, theme] of Object.entries(THEMES)) writeFileSync(`${outdir}/sky-${name}.svg`, render(theme));
