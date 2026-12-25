# Turns the raw recordings in results\ and checks.csv into the published CSV files.
# Run after all blocks are finished:  .\process.ps1
# The raw recordings are not in this repository, so stop before overwriting the published CSV files.
if (-not (Test-Path results) -or -not (Test-Path checks.csv)) { throw "results\ or checks.csv not found" }

node check.mjs checks.csv | Out-File -Encoding utf8 check-results.csv
node bursts.mjs results checks.csv | Out-File -Encoding utf8 bursts-results.csv
node window.mjs results checks.csv | Out-File -Encoding utf8 window-results.csv
node power.mjs results checks.csv | Out-File -Encoding utf8 energy-results-visit.csv      # visit only
node power.mjs results | Out-File -Encoding utf8 energy-results-recording.csv             # full recording
node transfer.mjs results checks.csv | Out-File -Encoding utf8 transfer-results.csv
node profile-stats.mjs results checks.csv | Out-File -Encoding utf8 stats-results.csv
