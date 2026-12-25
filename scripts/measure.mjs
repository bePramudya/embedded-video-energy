/**
 * Browsertime script: one measured visit to one test page.
 *
 * Adapted from measure.mjs by J. Kalliola and J. Vepsäläinen
 * (https://github.com/bebraw/green-computing-result-parser), used in "Evaluating Front-end Web
 * Energy Consumption", ACM Trans. Web, 2026.
 *
 * Changes from the original:
 *  - Cookie handling and the second, cached measurement are removed.
 *  - The scroll loop is written out so the visit can stay at the video. It repeats scroll.toBottom()
 *    of Browsertime 28.3.1, plus a visibility check on each step until the video has been seen.
 *  - The visit can wait at the bottom of the page after the last scroll step.
 *  - The page load and the visit are timed separately, and one row per run is added to checks.csv.
 *
 * Options (--browsertime.<name>):
 *   url, suffix   page address and run label, e.g. V5-r2
 *   scroll        ms to wait after each screen (0 = no scrolling)
 *   dwell         ms to stay at the first screen that shows the video (Stay: 12000, Pass-by: 0)
 *   afterScroll   ms to wait after the last scroll step (Pass-by: 6000, Stay: 0)
 */
import { appendFileSync, existsSync, writeFileSync } from 'node:fs';

// Runs in the page: fraction of the video's height inside the viewport (0 to 1).
const GET_VIDEO_VISIBLE_FRACTION =
    "const r = document.querySelector('.about-video').getBoundingClientRect(); " +
    "return Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, 0)) / r.height;";

// Runs in the page: playback time (s), ended, viewport size, device pixel ratio.
const GET_VIDEO_STATE =
    "const v = document.querySelector('.about-video'); " +
    "return [v.currentTime, v.ended, innerWidth + 'x' + innerHeight, devicePixelRatio].join(',');";

/**
 * @param {import('browsertime').BrowsertimeContext} context
 * @param {import('browsertime').BrowsertimeCommands} commands
 */
export default async function (context, commands) {
    try {
        const { url, suffix, scroll: msPerScreen, dwell: msAtVideo, afterScroll: msAfterScroll } = context.options;

        await commands.navigate('about:blank');

        // The recording starts before the page load, so it also contains the load phase.
        await commands.measure.start(url.substring(8) + ' [' + suffix + 'F]');
        const loadStartedAt = Date.now();
        await commands.navigate(url);
        await commands.wait.byTime(2000);

        // The visit starts here. power.mjs sums the last measured_seconds of the recording.
        const measureStartedAt = Date.now();

        let videoVisibleFraction = 0; // set once, at the first step that shows the video
        if (msPerScreen > 0) {
            const pageHeightInScreens = await commands.js.run('return document.body.scrollHeight / window.innerHeight;');
            for (let step = 0; step < pageHeightInScreens; step++) {
                await commands.js.run('window.scrollBy(0, window.innerHeight);');

                // Same calls in every variant, including the no-video pages; only the wait differs.
                const visibleFractionNow = videoVisibleFraction ? 0 : await commands.js.run(GET_VIDEO_VISIBLE_FRACTION);
                const videoJustAppeared = visibleFractionNow > 0;
                if (videoJustAppeared) videoVisibleFraction = visibleFractionNow;

                await commands.wait.byTime(videoJustAppeared && msAtVideo > 0 ? msAtVideo : msPerScreen);
            }
        }

        // Pass-by: lets a video that is not paused play to its end off-screen.
        if (msAfterScroll > 0) await commands.wait.byTime(msAfterScroll);

        const videoState = await commands.js.run(GET_VIDEO_STATE);
        const measuredSeconds = (Date.now() - measureStartedAt) / 1000;
        // Includes Browsertime's page-complete wait and the 2 s wait above.
        const loadSeconds = (measureStartedAt - loadStartedAt) / 1000;
        if (!existsSync('checks.csv'))
            writeFileSync('checks.csv', 'time,run,ms_per_screen,ms_at_video,ms_after_scroll,video_visible_fraction,video_time_s,video_ended,viewport,pixel_ratio,measured_seconds,load_seconds\n');
        appendFileSync('checks.csv',
            [new Date().toISOString(), suffix, msPerScreen, msAtVideo ?? 0, msAfterScroll ?? 0, videoVisibleFraction, videoState, measuredSeconds, loadSeconds].join(',') + '\n');

        return commands.measure.stop();
    } catch (e) {
        console.error('measure.mjs failed:', e);
        throw e;
    }
}
