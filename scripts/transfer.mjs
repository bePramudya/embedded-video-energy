// Sums the data transferred in every run from the HAR files. Prints CSV.
// Usage: node transfer.mjs <folder> checks.csv     one row per run, split into visit and page load
//        node transfer.mjs <folder>                one row per run, whole recording
//        node transfer.mjs <folder> --list [run]   one row per request, optionally only runs whose
//                                                  label contains [run]
//
// Columns (1 kB = 1,000 bytes):
//   requests, total_kB                       requests started during the visit
//   video_requests, video_kB, video_status   the video file; status 206 = partial content
//   size_field                               HAR field the sizes come from, see size() below
//   load_requests, load_kB                   requests started before the visit (page load)
import { readFileSync, readdirSync, statSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { join, relative } from "node:path";

const load = (f) => {
  const b = readFileSync(f);
  return JSON.parse(b[0] === 0x1f && b[1] === 0x8b ? gunzipSync(b) : b); // gzip or plain JSON
};

// Bytes of one request and the field used: bytes on the wire if recorded, else bodySize, else the
// decoded size. In Browsertime 28.3.1's Firefox HAR files, bodySize already includes the headers.
const size = (e) => {
  const r = e.response ?? {};
  if (r._transferSize > 0) return [r._transferSize, "_transferSize"];
  if (r.bodySize > 0) return [r.bodySize, "bodySize"];
  if (r.content?.size > 0) return [r.content.size, "content.size"];
  return [0, "none"];
};
const isVideo = (e) =>
  /^video\//.test(e.response?.content?.mimeType ?? "") || /\.(mp4|webm)(\?|$)/i.test(e.request?.url ?? "");

const target = process.argv[2];
const list = process.argv[3] === "--list", only = process.argv[4] ?? "";
// Visit start per run (clock time in ms). The row in checks.csv is written at the end of the visit,
// so the visit started measured_seconds earlier.
const visitStart = new Map();
if (process.argv[3] && !list) {
  const buf = readFileSync(process.argv[3]);
  const text = buf[0] === 0xff && buf[1] === 0xfe ? buf.toString("utf16le") : buf.toString("utf8");
  const [head, ...lines] = text.replace(/^\uFEFF/, "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const cols = head.split(",");
  for (const l of lines) {
    const r = Object.fromEntries(l.split(",").map((v, i) => [cols[i], v]));
    if (r.time && +r.measured_seconds > 0) visitStart.set(r.run, Date.parse(r.time) - +r.measured_seconds * 1000);
  }
}
const csvField = (x) => (/[",\n]/.test(String(x)) ? `"${String(x).replace(/"/g, '""')}"` : x);
const files = readdirSync(target, { recursive: true })
  .filter((f) => /\.har(\.gz)?$/.test(f) && statSync(join(target, f)).isFile())
  .sort();

console.log(list ? "run,url,status,mime_type,kB,video,size_field"
                 : "run,requests,total_kB,video_requests,video_kB,video_status,size_field,load_requests,load_kB");
for (const f of files) {
  const run = relative(target, join(target, f)).split(/[\\/]/)[0];
  const entries = load(join(target, f)).log?.entries ?? [];
  if (list) {
    if (!run.includes(only)) continue;
    for (const e of entries) {
      const [bytes, field] = size(e);
      console.log([run, csvField(e.request?.url ?? ""), e.response?.status ?? "", csvField(e.response?.content?.mimeType ?? ""),
        (bytes / 1000).toFixed(1), isVideo(e), field].join(","));
    }
    continue;
  }
  let total = 0, video = 0, videoN = 0, loadN = 0, loadBytes = 0;
  const fields = new Set(), status = new Set();
  const v0 = visitStart.get(run);
  for (const e of entries) {
    if (v0 && Date.parse(e.startedDateTime) < v0) { loadN++; loadBytes += size(e)[0]; continue; }
    const [bytes, field] = size(e);
    total += bytes; fields.add(field);
    if (isVideo(e)) { video += bytes; videoN++; status.add(e.response?.status); }
  }
  console.log([run, entries.length - loadN, (total / 1000).toFixed(1), videoN, (video / 1000).toFixed(1),
    [...status].join("/"), [...fields].join("/"), v0 ? loadN : "", v0 ? (loadBytes / 1000).toFixed(1) : ""].join(","));
}
