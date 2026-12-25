// Sums the processor energy in every Firefox profile of a folder and prints one CSV row per run.
// Usage: node power.mjs <folder> [checks.csv]
//   without checks.csv: the full recording (profiler settle, page load and visit)
//   with checks.csv:    the visit only, i.e. the last measured_seconds of each recording, plus the
//                       load phase (load_mWh, load_s), i.e. the load_seconds just before the visit
// Reads the Windows counters "Power: CPU package" and "Power: CPU core N"; rest = package - cores.
// The energy sum follows computeCounterPowerSum() in Browsertime 28.3.1 (lib/firefox/geckoProfiler.js).
import { readFileSync, readdirSync, statSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { join, relative } from "node:path";

const samplesOf = (c) => (c.sample_groups ?? [{ samples: c.samples }]).map(({ samples }) => samples);

// Energy in Wh (counts are in pWh) of the samples at or after fromMs. The first sample is skipped, as in Browsertime.
const sum = (c, fromMs = -Infinity) => {
  let s = 0;
  for (const { schema, data } of samplesOf(c))
    for (let i = 1; i < data.length; i++) if (data[i][schema.time] >= fromMs) s += data[i][schema.count];
  return s * 1e-12;
};

// First and last sample time of a counter, in ms.
const range = (c) => {
  let lo = Infinity, hi = -Infinity;
  for (const { schema, data } of samplesOf(c))
    for (const d of data) { const t = d[schema.time]; if (t < lo) lo = t; if (t > hi) hi = t; }
  return [lo, hi];
};

const counters = (p, out = []) => {
  for (const c of p.counters ?? []) if (c.category === "power") out.push(c);
  for (const sub of p.processes ?? []) counters(sub, out);
  return out;
};

const load = (f) => {
  const b = readFileSync(f);
  return JSON.parse(b[0] === 0x1f && b[1] === 0x8b ? gunzipSync(b) : b); // gzip or plain JSON
};

// Visit and load length per run. If a label occurs twice, the later row is used.
const windows = new Map(), loads = new Map();
if (process.argv[3]) {
  const [head, ...lines] = readFileSync(process.argv[3], "utf8").replace(/^\uFEFF/, "").trim().split(/\r?\n/);
  const cols = head.split(",");
  for (const line of lines) {
    const r = Object.fromEntries(line.split(",").map((v, i) => [cols[i], v]));
    if (+r.measured_seconds > 0) windows.set(r.run, +r.measured_seconds);
    if (+r.load_seconds > 0) loads.set(r.run, +r.load_seconds);
  }
}

const target = process.argv[2];
const isDir = statSync(target).isDirectory();
const files = isDir
  ? readdirSync(target, { recursive: true }).filter((f) => /geckoProfile.*\.json(\.gz)?$/.test(f)).map((f) => join(target, f))
  : [target];

console.log("run,package_mWh,cores_mWh,rest_mWh,duration_s,package_mW,window,load_mWh,load_s");
for (const f of files.sort()) {
  const cs = counters(load(f));
  const run = isDir ? relative(target, f).split(/[\\/]/)[0] : f;
  const pkgCounter = cs.find((c) => /^Power: CPU package$/.test(c.name));
  const [lo, hi] = pkgCounter ? range(pkgCounter) : [0, 0];
  const win = windows.get(run);
  if (process.argv[3] && !win) console.error(`no measured_seconds in checks.csv for ${run}; using the whole recording`);
  // The recording ends when measure.stop pauses the profiler, right after the visit ends.
  const fromMs = win ? hi - win * 1000 : -Infinity;
  const mwh = (re) => cs.filter((c) => re.test(c.name)).reduce((s, c) => s + sum(c, fromMs), 0) * 1000;
  const loadSec = win ? loads.get(run) : undefined;
  const loadMwh = loadSec && pkgCounter ? (sum(pkgCounter, fromMs - loadSec * 1000) - sum(pkgCounter, fromMs)) * 1000 : NaN;
  const pkg = mwh(/^Power: CPU package$/), cores = mwh(/^Power: CPU core \d+$/);
  const seconds = win ?? (hi - lo) / 1000;
  console.log([run, pkg.toFixed(2), cores.toFixed(2), (pkg - cores).toFixed(2), seconds.toFixed(2),
    seconds ? (pkg / (seconds / 3600)).toFixed(0) : "", win ? "visit" : "recording",
    Number.isNaN(loadMwh) ? "" : loadMwh.toFixed(2), loadSec ? loadSec.toFixed(2) : ""].join(","));
}
