// Draws the contribution graph as a night sky: one star per day, and a
// constellation through the busiest day of each month.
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
  dark: { bg: "#0a0e1a", border: "#1d2436", text: "#8a96b8", line: "#7f93c9", empty: "#39435f",
          stars: ["#7f93c9", "#b5ccff", "#fff6e6", "#ffb071"] },
  light: { bg: "#eef2f8", border: "#d3dbe9", text: "#5b6377", line: "#5a6a99", empty: "#c3c1ba",
           stars: ["#7d88a8", "#4a5880", "#141c33", "#b8560f"] },
};
const LEVELS = ["NONE", "FIRST_QUARTILE", "SECOND_QUARTILE", "THIRD_QUARTILE", "FOURTH_QUARTILE"];
const RADII = [1.3, 2.8, 4, 5.4, 7];
const W = 1280, H = 270, X0 = 42, Y0 = 60, STEP = 23;
const CYCLE = 18, SWEEP = 0.11; // seconds per loop, seconds per week column

const days = calendar.weeks.flatMap((week, col) => week.contributionDays.map((d) => ({
  ...d, col, x: X0 + col * STEP, y: Y0 + d.weekday * STEP, level: LEVELS.indexOf(d.contributionLevel),
})));

const peaks = new Map();
for (const d of days) {
  const month = d.date.slice(0, 7);
  if (d.contributionCount > (peaks.get(month)?.contributionCount ?? 0)) peaks.set(month, d);
}
const line = [...peaks.values()];

// Label a month at its first full column, skipping a leading stub.
const labels = [];
calendar.weeks.forEach((week, col) => {
  const month = week.contributionDays[0].date.slice(0, 7);
  if (labels.at(-1)?.month === month) return;
  if (labels.length && col - labels.at(-1).col < 3) labels.pop();
  if (col < calendar.weeks.length - 1) labels.push({ month, col });
});
const monthName = (m) => new Date(`${m}-01T00:00:00Z`).toLocaleString("en", { month: "short", timeZone: "UTC" });

function render(t) {
  const at = (col) => `style="animation-delay:${(col * SWEEP).toFixed(2)}s"`;
  const total = calendar.totalContributions.toLocaleString("en");
  const sweepEnd = ((calendar.weeks.length * SWEEP / CYCLE) * 100).toFixed(1);
  const font = `font-family="-apple-system,BlinkMacSystemFont,'Segoe UI','Noto Sans',Helvetica,Arial,sans-serif" font-size="18" fill="${t.text}"`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${total} contributions in the last year, drawn as a night sky">
<style>
.s{transform-box:fill-box;transform-origin:center;animation:s ${CYCLE}s ease-out infinite backwards}
.l{stroke-dasharray:1;animation:l ${CYCLE}s linear infinite backwards}
.w{animation:w ${CYCLE}s linear infinite backwards}
@keyframes s{0%{opacity:.1;transform:scale(.3)}1.5%{opacity:1;transform:scale(1.6)}5%,62%{opacity:1;transform:scale(1)}68%,100%{opacity:.1;transform:scale(.3)}}
@keyframes l{0%{stroke-dashoffset:1;opacity:1}3%,62%{stroke-dashoffset:0;opacity:1}68%{stroke-dashoffset:0;opacity:0}100%{stroke-dashoffset:1;opacity:0}}
@keyframes w{0%{transform:translateX(0);opacity:1}${sweepEnd}%{transform:translateX(${calendar.weeks.length * STEP}px);opacity:1}${+sweepEnd + 1}%,100%{transform:translateX(${calendar.weeks.length * STEP}px);opacity:0}}
@media(prefers-reduced-motion:reduce){.s,.l{animation:none}.w{display:none}}
</style>
<defs><linearGradient id="g"><stop stop-color="${t.line}" stop-opacity="0"/><stop offset=".7" stop-color="${t.line}" stop-opacity=".16"/><stop offset="1" stop-color="${t.line}" stop-opacity="0"/></linearGradient>
<clipPath id="c"><rect x="1" y="1" width="${W - 2}" height="${H - 2}" rx="18"/></clipPath></defs>
<rect x=".5" y=".5" width="${W - 1}" height="${H - 1}" rx="18" fill="${t.bg}" stroke="${t.border}"/>
<g clip-path="url(#c)"><rect class="w" x="${X0 - 150}" y="0" width="200" height="${H}" fill="url(#g)"/></g>
${labels.map((l) => `<text x="${X0 + l.col * STEP - 5}" y="33" ${font}>${monthName(l.month)}</text>`).join("\n")}
${line.slice(1).map((b, i) => { const a = line[i]; return `<path class="l" pathLength="1" d="M${a.x} ${a.y}L${b.x} ${b.y}" stroke="${t.line}" stroke-width="1.6" fill="none" ${at(a.col)}/>`; }).join("\n")}
${days.map((d) => d.level === 0
    ? `<circle cx="${d.x}" cy="${d.y}" r="${RADII[0]}" fill="${t.empty}"/>`
    : `<circle class="s" cx="${d.x}" cy="${d.y}" r="${RADII[d.level]}" fill="${t.stars[d.level - 1]}" ${at(d.col)}/>`).join("\n")}
<text x="${X0 - 5}" y="${H - 23}" ${font}>${total} contributions in the last year</text>
<text x="${W - X0 + 5}" y="${H - 23}" text-anchor="end" ${font}>The line joins each month’s busiest day</text>
</svg>
`;
}

mkdirSync(outdir, { recursive: true });
for (const [name, theme] of Object.entries(THEMES)) writeFileSync(`${outdir}/sky-${name}.svg`, render(theme));
