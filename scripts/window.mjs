// Checks the visit window that power.mjs sums against the commands the test script actually sent.
// Prints one CSV row per run.
// Usage: node window.mjs <folder> checks.csv
//
// Every script command (page height, scroll, visibility check, video state) leaves a
// "Marionette: Command" marker (WebDriver:ExecuteScript) in Firefox's parent process.
//
// Columns (times in s from the start of the recording):
//   run, recording_s
//   visit_start_s       where power.mjs starts summing: end of the recording minus measured_seconds
//   first_cmd_s         first command of the visit (page height, sent just before the first scroll)
//   start_offset_ms     visit_start_s minus first_cmd_s; positive = the window starts after the command
//   commands_in_visit   number of commands inside the window
//   last_cmd_s          last command of the recording (video state)
//   end_gap_ms          end of the recording minus last_cmd_s
import { readFileSync, readdirSync, statSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { join, relative } from "node:path";

const load = (f) => {
  const b = readFileSync(f);
  return JSON.parse(b[0] === 0x1f && b[1] === 0x8b ? gunzipSync(b) : b);
};

const visitSeconds = new Map();
const [head, ...lines] = readFileSync(process.argv[3], "utf8").replace(/^\uFEFF/, "").trim().split(/\r?\n/);
const cols = head.split(",");
for (const line of lines) {
  const r = Object.fromEntries(line.split(",").map((v, i) => [cols[i], v]));
  visitSeconds.set(r.run, +r.measured_seconds);
}

const target = process.argv[2];
const files = readdirSync(target, { recursive: true })
  .filter((f) => /geckoProfile.*\.json(\.gz)?$/.test(f) && statSync(join(target, f)).isFile())
  .sort();

console.log("run,recording_s,visit_start_s,first_cmd_s,start_offset_ms,commands_in_visit,last_cmd_s,end_gap_ms");
for (const f of files) {
  const run = relative(target, join(target, f)).split(/[\\/]/)[0];
  const p = load(join(target, f));
  const pkg = (p.counters ?? []).find((c) => c.name === "Power: CPU package");
  const main = (p.threads ?? []).find((t) => t.name === "GeckoMain");
  if (!pkg || !main) { console.error(`${run}: missing package counter or main thread`); continue; }

  let t0 = Infinity, t1 = -Infinity;
  for (const { samples: { schema, data } } of pkg.sample_groups ?? [{ samples: pkg.samples }])
    for (const d of data) { t0 = Math.min(t0, d[schema.time]); t1 = Math.max(t1, d[schema.time]); }
  const visit = visitSeconds.get(run);
  const v0 = visit ? t1 - visit * 1000 : NaN;

  const strs = main.stringTable ?? [];
  const ms = main.markers.schema;
  const cmds = [];
  for (const d of main.markers.data) {
    if (strs[d[ms.name]] !== "Marionette: Command") continue;
    const data = d[ms.data] ?? {};
    const name = typeof data.name === "number" ? strs[data.name] : data.name;
    if (/^WebDriver:ExecuteScript/.test(name ?? "")) cmds.push(d[ms.startTime] ?? d[ms.endTime]);
  }
  cmds.sort((a, b) => a - b);
  // The page load also contains commands (Browsertime's page-complete checks), so the search starts
  // 0.5 s before the visit. Without a visit length, it starts 1 s into the recording.
  const first = cmds.find((t) => (visit ? t >= v0 - 500 : t > t0 + 1000));
  const last = cmds.at(-1);
  const inVisit = cmds.filter((t) => t >= v0 && t <= t1).length;
  const s = (t) => (t == null || Number.isNaN(t) ? "" : ((t - t0) / 1000).toFixed(3));
  console.log([run, s(t1), s(v0), s(first), first != null && visit ? (v0 - first).toFixed(0) : "",
    inVisit, s(last), last != null ? (t1 - last).toFixed(0) : ""].join(","));
}
