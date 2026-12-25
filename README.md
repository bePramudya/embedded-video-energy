# Front-End Energy Cost of Embedded Autoplay Video

Measurement scripts and data for the paper "Front-End Energy Cost of Embedded Autoplay Video: The Effects of Compression, Off-Screen Pausing, and Viewing Behavior".

## Run the measurements

Needs Windows, Firefox, Node.js and sitespeed.io (`npm install -g sitespeed.io@42.8.0`). The study used Firefox 160.0, Browsertime 28.3.1 and Node.js 24.15.0.

In PowerShell, from the `scripts` folder:

```powershell
. .\setup.ps1
1..10 | ForEach-Object { Invoke-Block "r$_" "fresults" }
.\process.ps1
```

`setup.ps1` defines the variants, `measure.mjs` runs one visit, and `process.ps1` turns the recordings into the CSV files. The pages used in the study are no longer online. To measure your own pages, put their address in `setup.ps1` and give the video element the class `about-video`, also on the page without a video. The limits in `check.mjs` fit only the page and clip of the study.

## Data

The CSV files in `data` have one row per run. In the energy files, `package` is the whole processor and `rest` is the package without the CPU cores. `checks.csv` holds the scroll settings, video playback and timing of each run, with times in UTC. The columns of the other files are explained at the start of the script that makes them. The raw recordings are not included.

Runs are named `<variant>-r<block>`, for example `V5-r3`:

| Page | Pass-by | Stay |
|---|---|---|
| No video | V0p | V0s |
| CRF 17, no pause | V1 | V5 |
| CRF 17, pause | V2 | V6 |
| CRF 28, no pause | V3 | V7 |
| CRF 28, pause | V4 | V8 |

- All 100 runs are included. The paper leaves out block 2 because of run V1-r2.
- `burst_in_visit` is "yes" in every run, but no sync took place: a single marker is only a routine check by Firefox.
- This dataset replaced earlier ones, in which background activity made the power consumption unstable. The last cause found was a background driver that caused repeated power bursts. In the earlier datasets, the effects of compression and pausing were not consistent.

`qq-plots` contains the Q-Q plots of the nine comparisons.

## Video

The clip is [Tiny Faces](https://lottiefiles.com/free-animation/tiny-faces-DyVnUlHWzB) by Sanjib Paul, from LottieFiles, exported as MP4 (1200 × 1200, 30 fps). The video files are not included because of its license. To encode them:

```bash
for crf in 17 28; do ffmpeg -i tiny-faces.mp4 -an -vf scale=600:600 -c:v libx264 -pix_fmt yuv420p -crf $crf -x264-params keyint=60:min-keyint=60:scenecut=0 -movflags +faststart crf$crf.mp4; done
```

## Credits and license

`measure.mjs` is adapted from the [script by Kalliola and Vepsäläinen](https://github.com/bebraw/green-computing-result-parser), whose [paper](https://doi.org/10.1145/3836737) states that the toolkit can be freely used.
