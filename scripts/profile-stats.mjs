// Describes the processor power and Firefox's CPU time in every run, to look for background activity.
// Prints one CSV row per run.
// Usage: node profile-stats.mjs <folder> checks.csv
//
// The visit is the last measured_seconds of the recording. The settle_ columns cover everything
// before the visit: the 3 s profiler settle, the page load and the waits after it.
//
// Columns:
//   run, firefox                       run label and Firefox version
//   visit_mWh                          package energy of the visit (same as in power.mjs)
//   floor_W, median_W, p90_W, max_W    package power in the visit, in 100 ms bins: 10th percentile,
//                                      median, 90th percentile, maximum
//   burst_s                            seconds of the visit more than 4 W above the median
//   settle_W, settle_floor_W           mean and 10th percentile of the package power before the visit
//   cpu_parent_ms ... cpu_other_ms     CPU time in the visit per Firefox process: parent, page (the test
//                                      page), other_tabs, gpu, rdd (media decoding), other
//   cpu_total_ms, settle_cpu_ms        CPU time of all processes, in the visit and before it
//
// CPU time covers only the threads the profiler samples (by default GeckoMain, Compositor and
// Renderer). A burst that is missing from it can come from another program or from another Firefox thread.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { join, relative } from "node:path";

const load = (f) => {
  const b = readFileSync(f);
  return JSON.parse(b[0] === 0x1f && b[1] === 0x8b ? gunzipSync(b) : b);
};
const readCsv = (f) => {
  const buf = readFileSync(f);
  const text = buf[0] === 0xff && buf[1] === 0xfe ? buf.toString("utf16le") : buf.toString("utf8");
  const [head, ...lines] = text.replace(/^\uFEFF/, "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const cols = head.split(",");
  return lines.map((l) => Object.fromEntries(l.split(",").map((v, i) => [cols[i], v])));
};
const visit = new Map();
for (const r of readCsv(process.argv[3])) if (+r.measured_seconds > 0) visit.set(r.run, +r.measured_seconds);

function* processes(p, base = p.meta.startTime) {
  yield [p, p.meta.startTime - base];
  for (const c of p.processes ?? []) yield* processes(c, base);
}
const pct = (a, q) => {
  const s = [...a].sort((x, y) => x - y);
  return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : NaN;
};
const group = (t) => {
  if (t.processType === "default") return "parent";
  if (t.processType === "tab") return t.processName === "Isolated Web Content" ? "page" : "other_tabs";
  if (t.processType === "gpu") return "gpu";
  if (t.processType === "rdd") return "rdd";
  return "other";
};
const GROUPS = ["parent", "page", "other_tabs", "gpu", "rdd", "other"];

const target = process.argv[2];
const files = readdirSync(target, { recursive: true })
  .filter((f) => /geckoProfile.*\.json(\.gz)?$/.test(f) && statSync(join(target, f)).isFile())
  .sort();

console.log(["run", "firefox", "visit_mWh", "floor_W", "median_W", "p90_W", "max_W", "burst_s", "settle_W", "settle_floor_W",
  ...GROUPS.map((g) => `cpu_${g}_ms`), "cpu_total_ms", "settle_cpu_ms"].join(","));
for (const f of files) {
  const run = relative(target, join(target, f)).split(/[\\/]/)[0];
  const p = load(join(target, f));
  const secs = visit.get(run);
  if (!secs) { console.error(`${run}: no measured_seconds in checks.csv, skipped`); continue; }

  // off: start time of the process relative to the parent process, in ms.
  let pkg = null, off = 0;
  for (const [q, o] of processes(p)) for (const c of q.counters ?? []) if (c.name === "Power: CPU package") { pkg = c; off = o; }
  if (!pkg) { console.error(`${run}: no package counter, skipped`); continue; }
  const samples = [];
  for (const { samples: { schema, data } } of pkg.sample_groups ?? [{ samples: pkg.samples }])
    for (let i = 1; i < data.length; i++) samples.push([data[i][schema.time] + off, data[i][schema.count]]);
  const t1 = Math.max(...samples.map((s) => s[0])), t0 = Math.min(...samples.map((s) => s[0]));
  const v0 = t1 - secs * 1000;
  const bins = (from, to) => {
    const n = Math.max(1, Math.floor((to - from) / 100)), e = new Array(n).fill(0);
    for (const [t, c] of samples) if (t >= from && t < from + n * 100) e[Math.floor((t - from) / 100)] += c;
    return e.map((pWh) => (pWh * 1e-12) / (0.1 / 3600)); // pWh per 0.1 s to W
  };
  const vb = bins(v0, t1), sb = bins(t0, v0);
  const visitWh = samples.filter(([t]) => t >= v0).reduce((s, [, c]) => s + c, 0) * 1e-12;
  const med = pct(vb, 0.5);

  // threadCPUDelta is in ns in our recordings; the unit is given in meta.sampleUnits.
  const cpu = Object.fromEntries(GROUPS.map((g) => [g, 0]));
  let settleCpu = 0;
  for (const [q, o] of processes(p))
    for (const t of q.threads ?? []) {
      const sc = t.samples?.schema;
      if (sc?.threadCPUDelta == null) continue;
      for (const d of t.samples.data) {
        const ns = d[sc.threadCPUDelta];
        if (!ns) continue;
        const time = d[sc.time] + o;
        if (time >= v0 && time <= t1) cpu[group(t)] += ns / 1e6;
        else if (time >= t0 && time < v0) settleCpu += ns / 1e6;
      }
    }
  const total = GROUPS.reduce((s, g) => s + cpu[g], 0);
  const version = (p.meta.misc ?? "").replace("rv:", "");
  console.log([run, version, (visitWh * 1000).toFixed(2), pct(vb, 0.1).toFixed(2), med.toFixed(2), pct(vb, 0.9).toFixed(2),
    Math.max(...vb).toFixed(2), (vb.filter((w) => w > med + 4).length / 10).toFixed(1),
    (sb.reduce((a, b) => a + b, 0) / sb.length).toFixed(2), pct(sb, 0.1).toFixed(2),
    ...GROUPS.map((g) => cpu[g].toFixed(0)), total.toFixed(0), settleCpu.toFixed(0)].join(","));
}
