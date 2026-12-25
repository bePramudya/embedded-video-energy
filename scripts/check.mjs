// Flags runs in checks.csv whose recorded state is wrong (viewport, visit length, video playback).
// Energy values are not used.
// Usage: node check.mjs [checks.csv]
import { readFileSync } from "node:fs";

// Expected visit length in s: 7 scroll steps of 1 s plus overhead. A Stay run adds
// (ms_at_video - ms_per_screen), a Pass-by run adds ms_after_scroll.
const BASE = 7.1, WINDOW_TOL = 0.5;

// Allowed playback time in s at the end of the visit. The clip is 10.03 s long.
const CLIP_END = [10.03, 10.04];
const T = {
  V1: CLIP_END, V3: CLIP_END,                             // Pass-by, pause off: plays to its end off-screen
  V2: [0, 1.5], V4: [0, 1.5],                             // Pass-by, pause on: paused when it leaves the screen
  V5: CLIP_END, V6: CLIP_END, V7: CLIP_END, V8: CLIP_END, // Stay: plays to its end in view
  V0p: [0, 0], V0s: [0, 0],                               // no video source
};
const MUST_END = new Set(["V1", "V3", "V5", "V6", "V7", "V8"]);

// Accepts UTF-8 and UTF-16 (some PowerShell versions write UTF-16).
const buf = readFileSync(process.argv[2] ?? "checks.csv");
const text = buf[0] === 0xff && buf[1] === 0xfe ? buf.toString("utf16le") : buf.toString("utf8");
const [head, ...lines] = text.replace(/^\uFEFF/, "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
const cols = head.split(",");
const missing = ["run", "ms_per_screen", "ms_at_video", "ms_after_scroll", "video_visible_fraction", "video_time_s",
  "video_ended", "viewport", "measured_seconds"].filter((c) => !cols.includes(c));
if (missing.length) {
  console.log(`The header lacks ${missing.join(", ")}. It reads: ${head}`);
  process.exit(1);
}
const wrong = lines.findIndex((l) => l.split(",").length !== cols.length);
if (wrong >= 0) {
  console.log(`The header has ${cols.length} columns but row ${wrong + 1} has ${lines[wrong].split(",").length}. Fix the first line of the file (see the header in measure.mjs).`);
  process.exit(1);
}
let bad = 0;
for (const line of lines) {
  const r = Object.fromEntries(line.split(",").map((v, i) => [cols[i], v]));
  const id = r.run.split("-")[0];
  const [lo, hi] = T[id] ?? [NaN, NaN]; // an unknown variant is always flagged
  const dwellExtra = +r.ms_at_video > 0 ? (+r.ms_at_video - +r.ms_per_screen) / 1000 : 0;
  const expectedWindow = BASE + dwellExtra + +(r.ms_after_scroll ?? 0) / 1000;
  const why = [];
  if (+r.video_visible_fraction !== 1) why.push(`video_visible_fraction ${r.video_visible_fraction}`);
  if (r.viewport !== "1904x987") why.push(`viewport ${r.viewport}`);
  if (!(Math.abs(+r.measured_seconds - expectedWindow) <= WINDOW_TOL)) why.push(`measured_seconds ${r.measured_seconds} (expected about ${expectedWindow.toFixed(1)})`);
  if (!(+r.video_time_s >= lo && +r.video_time_s <= hi)) why.push(`video_time_s ${r.video_time_s}`);
  if (MUST_END.has(id) && r.video_ended !== "true") why.push("clip did not end");
  if (why.length) { bad++; console.log(r.run, "->", why.join(", ")); }
}
console.log(`${lines.length} runs, ${bad} flagged`);
