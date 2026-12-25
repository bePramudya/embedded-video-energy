// Looks in every Firefox profile for Firefox's own remote-settings sync (Remote Settings / Nimbus)
// and reports whether it fell inside the visit. Prints one CSV row per run.
// Usage: node bursts.mjs <folder> checks.csv
//
// Columns (times in s from the start of the recording):
//   run, recording_s, visit_start_s   the visit is the last measured_seconds of the recording
//   burst_start_s, burst_end_s        first and last sync marker, empty if there is none
//   burst_in_visit                    yes / partly / no / none: position of the markers
//   parent_cpu_visit_ms               CPU time of the main thread of Firefox's parent process in the visit
//   update_markers                    number of sync markers
//
// Read burst_in_visit together with update_markers. One marker is only Nimbus checking its state.
// A real sync left hundreds of markers and raised parent_cpu_visit_ms above 300 in earlier test runs.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { join, relative } from "node:path";

const load = (f) => {
  const b = readFileSync(f);
  return JSON.parse(b[0] === 0x1f && b[1] === 0x8b ? gunzipSync(b) : b);
};

// Visit length per run.
const visitSeconds = new Map();
const [head, ...lines] = readFileSync(process.argv[3], "utf8").replace(/^\uFEFF/, "").trim().split(/\r?\n/);
const cols = head.split(",");
for (const line of lines) {
  const r = Object.fromEntries(line.split(",").map((v, i) => [cols[i], v]));
  visitSeconds.set(r.run, +r.measured_seconds);
}

// Marker fields are plain strings or, in newer Firefox versions, indexes into the string table.
const str = (v, strs) => (typeof v === "number" ? strs[v] : v) ?? "";
const isUpdateMarker = (name, data, strs) =>
  (name === "SpeculativeConnect" && /settings\.services\.mozilla\.com|settings-attachments|content-signature/.test(str(data?.url, strs))) ||
  (name === "Preference Read" && str(data?.prefName, strs) === "nimbus.firstUpdateComplete");

const target = process.argv[2];
const files = readdirSync(target, { recursive: true })
  .filter((f) => /geckoProfile.*\.json(\.gz)?$/.test(f) && statSync(join(target, f)).isFile())
  .sort();

console.log("run,recording_s,visit_start_s,burst_start_s,burst_end_s,burst_in_visit,parent_cpu_visit_ms,update_markers");
for (const f of files) {
  const run = relative(target, join(target, f)).split(/[\\/]/)[0];
  const p = load(join(target, f));

  // Start and end of the recording, in ms, from the package power counter.
  const pkg = (p.counters ?? []).find((c) => c.name === "Power: CPU package");
  if (!pkg) { console.error(`${run}: no package counter`); continue; }
  const times = (pkg.sample_groups ?? [{ samples: pkg.samples }])
    .flatMap(({ samples: { schema, data } }) => data.map((d) => d[schema.time]));
  const t0 = Math.min(...times), t1 = Math.max(...times);
  const visit = visitSeconds.get(run);
  const v0 = visit ? t1 - visit * 1000 : NaN;

  // The top-level threads belong to the parent process. threadCPUDelta is in ns in our
  // recordings; the unit is given in meta.sampleUnits.
  const main = (p.threads ?? []).find((t) => t.name === "GeckoMain");
  let b0 = Infinity, b1 = -Infinity, cpuNs = 0, n = 0;
  if (main) {
    const strs = main.stringTable ?? [];
    const ms = main.markers.schema;
    for (const d of main.markers.data) {
      const t = d[ms.startTime] ?? d[ms.endTime];
      if (t == null) continue;
      if (isUpdateMarker(strs[d[ms.name]], d[ms.data], strs)) { b0 = Math.min(b0, t); b1 = Math.max(b1, t); n++; }
    }
    const ss = main.samples.schema;
    if (ss.threadCPUDelta != null)
      for (const d of main.samples.data)
        if (d[ss.time] >= v0 && d[ss.time] <= t1 && d[ss.threadCPUDelta]) cpuNs += d[ss.threadCPUDelta];
  }
  const found = b0 !== Infinity;
  const inVisit = !found ? "none" : b0 >= v0 ? "yes" : b1 >= v0 ? "partly" : "no";
  const s = (t) => ((t - t0) / 1000).toFixed(2);
  console.log([run, s(t1), visit ? s(v0) : "", found ? s(b0) : "", found ? s(b1) : "", inVisit,
    (cpuNs / 1e6).toFixed(0), n].join(","));
}
