# Defines the variants and the commands that run them.
# Load once per PowerShell session, from the measurement folder:  . .\setup.ps1
# Then, for example:  1..5 | ForEach-Object { Invoke-Block "r$_" "fresults" }
$ss = "$(npm prefix -g)\node_modules\sitespeed.io\bin\sitespeed.js"

# Makes Firefox release builds use Browsertime's placeholder settings server (Mozilla bug 1598562).
# Without it, Firefox's remote-settings sync can run during the measured visit.
$env:MOZ_REMOTE_SETTINGS_DEVTOOLS = "1"

# Put the address of your own pages here;
# {0} is replaced by the site name below.
$pageUrl = "https://page-{0}.example"

# site  = page version (CRF 17 or 28; p = pauses off-screen, np = does not; nosrc = no video)
# dwell = ms to stay at the video; after = ms to wait after the last scroll step
$variants = @(
  @{ id = "V1";  site = "17-np"; dwell = 0;     after = 6000 },
  @{ id = "V2";  site = "17-p";  dwell = 0;     after = 6000 },
  @{ id = "V3";  site = "28-np"; dwell = 0;     after = 6000 },
  @{ id = "V4";  site = "28-p";  dwell = 0;     after = 6000 },
  @{ id = "V5";  site = "17-np"; dwell = 12000; after = 0 },
  @{ id = "V6";  site = "17-p";  dwell = 12000; after = 0 },
  @{ id = "V7";  site = "28-np"; dwell = 12000; after = 0 },
  @{ id = "V8";  site = "28-p";  dwell = 12000; after = 0 },
  @{ id = "V0p"; site = "nosrc"; dwell = 0;     after = 6000 },
  @{ id = "V0s"; site = "nosrc"; dwell = 12000; after = 0 }
)

# One run, saved in <folder>\<id>-<label>, e.g. fresults\V5-r2.
# pageCompleteCheckStartWait: with the default 500 ms, the first check can run while Firefox is still
# on about:blank, which adds a wait of 10 s or more to the load phase.
function Invoke-Variant($v, $label, $folder, $script = "measure.mjs") {
  $name = "$($v.id)-$label"
  node $ss $script -b firefox -n 1 `
    --viewPort 1920x1080 `
    --browsertime.pageCompleteCheckStartWait 2000 `
    --firefox.geckoProfiler --firefox.geckoProfilerParams.features "power" --firefox.powerConsumption `
    --browsertime.url ($pageUrl -f $v.site) `
    --browsertime.suffix $name --browsertime.scroll 1000 --browsertime.dwell $v.dwell --browsertime.afterScroll $v.after `
    --outputFolder "$folder\$name"
}

# One block: every variant once, in random order, with a cooldown (s) after each run.
# Use a new label for every block; a repeated label overwrites the earlier recordings.
function Invoke-Block($label, $folder, $cooldown = 80, $script = "measure.mjs") {
  $variants | Get-Random -Count $variants.Count | ForEach-Object {
    Invoke-Variant $_ $label $folder $script
    Start-Sleep -Seconds $cooldown
  }
  Copy-Item checks.csv "$folder\checks-after-$label.csv"
}

# Starts an empty checks.csv; refuses if one already exists.
function New-Checks {
  if (Test-Path checks.csv) { "checks.csv already exists - rename or move it first"; return }
  Set-Content checks.csv "time,run,ms_per_screen,ms_at_video,ms_after_scroll,video_visible_fraction,video_time_s,video_ended,viewport,pixel_ratio,measured_seconds,load_seconds"
}
