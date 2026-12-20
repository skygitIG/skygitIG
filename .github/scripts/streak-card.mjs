// Builds streak cards (light + dark SVG) straight from GitHub's own contribution calendar.
// Usage: GITHUB_TOKEN=... node streak-card.mjs <username> <output-dir>
import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

const [user, outDir = "."] = process.argv.slice(2);
const token = process.env.GITHUB_TOKEN;
if (!user || !token) {
  console.error("Usage: GITHUB_TOKEN=... node streak-card.mjs <username> <output-dir>");
  process.exit(1);
}

async function gql(query, variables) {
  const res = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: { Authorization: `bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ query, variables }),
  });
  const json = await res.json();
  if (!res.ok || json.errors) throw new Error(JSON.stringify(json.errors ?? json));
  return json.data;
}

// 1. Which years have contributions?
const { user: meta } = await gql(
  `query($login:String!){ user(login:$login){ contributionsCollection { contributionYears } } }`,
  { login: user }
);
const years = [...meta.contributionsCollection.contributionYears].sort();

// 2. Pull every day of every year (one year per query is the API limit).
const days = [];
for (const year of years) {
  const data = await gql(
    `query($login:String!,$from:DateTime!,$to:DateTime!){
      user(login:$login){ contributionsCollection(from:$from,to:$to){
        contributionCalendar { weeks { contributionDays { date contributionCount } } } } } }`,
    { login: user, from: `${year}-01-01T00:00:00Z`, to: `${year}-12-31T23:59:59Z` }
  );
  for (const w of data.user.contributionsCollection.contributionCalendar.weeks)
    for (const d of w.contributionDays) days.push({ date: d.date, count: d.contributionCount });
}

// Dedupe and sort; drop future days the calendar pads with.
const today = new Date().toISOString().slice(0, 10);
const byDate = new Map(days.filter((d) => d.date <= today).map((d) => [d.date, d.count]));
const all = [...byDate.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([date, count]) => ({ date, count }));

// 3. Stats
const total = all.reduce((s, d) => s + d.count, 0);
const first = all.find((d) => d.count > 0)?.date ?? today;

let longest = { len: 0, start: null, end: null };
let run = { len: 0, start: null };
for (const d of all) {
  if (d.count > 0) {
    if (run.len === 0) run.start = d.date;
    run.len++;
    if (run.len > longest.len) longest = { len: run.len, start: run.start, end: d.date };
  } else run = { len: 0, start: null };
}

// Current streak: today with no contributions yet doesn't break it.
let i = all.length - 1;
if (i >= 0 && all[i].count === 0) i--;
let current = { len: 0, start: null, end: i >= 0 ? all[i].date : null };
while (i >= 0 && all[i].count > 0) {
  current.len++;
  current.start = all[i].date;
  i--;
}

// 4. Render
const fmt = (iso, withYear = false) => {
  const d = new Date(iso + "T00:00:00Z");
  const opts = { month: "short", day: "numeric", timeZone: "UTC", ...(withYear ? { year: "numeric" } : {}) };
  return d.toLocaleDateString("en-US", opts);
};
const range = (s) => {
  if (!s.len) return "No streak yet";
  const showYear = s.start.slice(0, 4) !== today.slice(0, 4) || s.end.slice(0, 4) !== today.slice(0, 4);
  return s.start === s.end ? fmt(s.start, showYear) : `${fmt(s.start, showYear)} - ${fmt(s.end, showYear)}`;
};
const num = (n) => n.toLocaleString("en-US");

const themes = {
  dark: { num: "#FFFFFF", side: "#A78BFA", main: "#EC4899", dates: "#9CA3AF", stroke: "#374151", ring: "#EC4899" },
  light: { num: "#111827", side: "#7C3AED", main: "#DB2777", dates: "#6B7280", stroke: "#D1D5DB", ring: "#EC4899" },
};

const svg = (t) => `<svg xmlns="http://www.w3.org/2000/svg" width="495" height="195" viewBox="0 0 495 195" role="img" aria-label="${current.len} day current streak, ${longest.len} day longest streak, ${num(total)} total contributions">
  <style>
    text { font-family: "Segoe UI", Ubuntu, "Helvetica Neue", Sans-Serif; text-anchor: middle; }
    .num { font-size: 28px; font-weight: 700; fill: ${t.num}; }
    .label { font-size: 14px; fill: ${t.side}; }
    .main { font-size: 14px; font-weight: 700; fill: ${t.main}; }
    .date { font-size: 12px; fill: ${t.dates}; }
    .fade { opacity: 0; animation: fade .6s ease-out forwards; }
    .d1 { animation-delay: .1s } .d2 { animation-delay: .3s } .d3 { animation-delay: .5s }
    @keyframes fade { to { opacity: 1 } }
  </style>
  <line x1="165" y1="28" x2="165" y2="170" stroke="${t.stroke}" stroke-width="1"/>
  <line x1="330" y1="28" x2="330" y2="170" stroke="${t.stroke}" stroke-width="1"/>

  <g class="fade d1">
    <text x="82.5" y="79" class="num">${num(total)}</text>
    <text x="82.5" y="115" class="label">Total Contributions</text>
    <text x="82.5" y="143" class="date">${fmt(first, true)} - Present</text>
  </g>

  <g class="fade d2">
    <mask id="ringMask">
      <rect width="495" height="195" fill="white"/>
      <circle cx="247.5" cy="32" r="13" fill="black"/>
    </mask>
    <circle cx="247.5" cy="71" r="40" fill="none" stroke="${t.ring}" stroke-width="5" mask="url(#ringMask)"/>
    <path transform="translate(239.5 19) scale(0.7)" fill="${t.ring}" d="M11.5 0C11.5 5 6 7 6 13a6 6 0 0 0 12 0c0-3.2-1.6-5.2-3-6.6.2 2-.6 3.6-2 4.1.6-3.7-.3-7.5-1.5-10.5z M12 22a3 3 0 0 1-3-3c0-2 1.5-3 2.5-4.5.5 1.5 1.4 2.2 2.2 3a3 3 0 0 1-1.7 4.5z"/>
    <text x="247.5" y="81" class="num">${current.len}</text>
    <text x="247.5" y="138" class="main">Current Streak</text>
    <text x="247.5" y="163" class="date">${range(current)}</text>
  </g>

  <g class="fade d3">
    <text x="412.5" y="79" class="num">${longest.len}</text>
    <text x="412.5" y="115" class="label">Longest Streak</text>
    <text x="412.5" y="143" class="date">${range(longest)}</text>
  </g>
</svg>
`;

mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, "streak.svg"), svg(themes.light));
writeFileSync(join(outDir, "streak-dark.svg"), svg(themes.dark));
console.log(`total=${total} first=${first} current=${current.len} (${range(current)}) longest=${longest.len} (${range(longest)})`);
