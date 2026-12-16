# SPDX-License-Identifier: Apache-2.0
# Repair-prompt check (tools/office-ref/README.md): opens chosen files with Office alerts ON
# (the export scripts turn them off, which can let Word/Excel repair a file silently) and
# records any dialog Office shows.
# Usage: powershell -NoProfile -ExecutionPolicy Bypass -File .\prompt-check.ps1 [-List paths.txt]
#   -List FILE   the files to open: one path per line (a relative path is read from this
#                script's folder), # starts a comment, .xlsx opens in Excel, anything else in Word.
#                Without -List: the round-2 office-check set (files\docs\saved2-*, repaired-*,
#                the kitchen-sink originals, and files\sheets\12-dynamic-arrays-errors.xlsx).
# Output: out\prompt-check.csv (file, result, dialog). Each file: a child opens it read-only; the
# parent watches for windows of that Office process for $wait s, records their text, then kills it.
# Keep this file ASCII: Windows PowerShell 5.1 reads a script without a BOM as ANSI.
# The -List option was added in the repository after the round-2 run: smoke it with one file first.
param([string]$OneKind, [string]$OneFile, [string]$List)
$ErrorActionPreference = 'Stop'

if ($OneKind) {
  try {
    if ($OneKind -eq 'word') {
      $app = New-Object -ComObject Word.Application
      $app.Visible = $true
      $app.DisplayAlerts = -1                       # wdAlertsAll
      $app.AutomationSecurity = 3
      $doc = $app.Documents.Open($OneFile, $false, $true, $false)
      Write-Output ("OPENED pages=" + $doc.ComputeStatistics(2))
    } else {
      $app = New-Object -ComObject Excel.Application
      $app.Visible = $true
      $app.DisplayAlerts = $true
      $app.AutomationSecurity = 3
      $wb = $app.Workbooks.Open($OneFile, 0, $true)
      Write-Output ("OPENED caption=" + $app.Caption)
    }
  } catch { Write-Output ("ERROR=" + ($_.Exception.Message -replace '\s+', ' ')) }
  Start-Sleep 3600   # stay open; the parent kills us
  exit 0
}

$root = $PSScriptRoot
$self = $MyInvocation.MyCommand.Path
$wait = 25
# reuse the window-finder class [Dlg] from the export script next to this one
$exporter = @('export-pdf-parallel.ps1', 'export-pdf.ps1') | ForEach-Object { Join-Path $root $_ } | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $exporter) { throw 'export-pdf-parallel.ps1 (or export-pdf.ps1) must be in the same folder: it holds the Dlg class' }
$src = Get-Content $exporter -Raw
if ($src -notmatch "(?s)Add-Type @'\r?\n(.*?)\r?\n'@") { throw "Dlg class not found in $exporter" }
Add-Type $Matches[1]

$targets = @()
if ($List) {
  foreach ($line in Get-Content $List) {
    $path = $line.Trim()
    if (-not $path -or $path.StartsWith('#')) { continue }
    if (-not [IO.Path]::IsPathRooted($path)) { $path = Join-Path $root $path }
    $item = Get-Item -LiteralPath $path
    if ($item.Extension -ieq '.xlsx') { $targets += @{ kind = 'excel'; proc = 'EXCEL'; f = $item } }
    else { $targets += @{ kind = 'word'; proc = 'WINWORD'; f = $item } }
  }
} else {
  $targets += Get-ChildItem (Join-Path $root 'files\docs') -Filter *.docx | Where-Object Name -match '^(saved2|repaired)-|^(corpus|saved)-(fixture-)?kitchen-sink' | ForEach-Object { @{ kind = 'word'; proc = 'WINWORD'; f = $_ } }
  $targets += @{ kind = 'excel'; proc = 'EXCEL'; f = Get-Item (Join-Path $root 'files\sheets\12-dynamic-arrays-errors.xlsx') }
}

# Office processes of $proc started since $before by automation: COM starts Office with
# /Automation, one the user opens meanwhile has no such switch and is never touched.
function Started($proc, $before) {
  @(Get-CimInstance Win32_Process -Filter "Name='$proc.EXE'" -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -match '/automation' -and $before -notcontains [int]$_.ProcessId } | ForEach-Object { [int]$_.ProcessId })
}

$rows = @()
foreach ($t in $targets) {
  $before = @(Get-Process $t.proc -ErrorAction SilentlyContinue | ForEach-Object Id)
  $tmp = Join-Path $env:TEMP 'prompt-check.out'; Remove-Item $tmp -ErrorAction SilentlyContinue
  $child = Start-Process powershell -PassThru -WindowStyle Hidden -RedirectStandardOutput $tmp -ArgumentList @(
    '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$self`"", '-OneKind', $t.kind, '-OneFile', "`"$($t.f.FullName)`"")
  $dialogs = @(); $opened = ''
  $sw = [Diagnostics.Stopwatch]::StartNew()
  while ($sw.Elapsed.TotalSeconds -lt $wait) {
    Start-Sleep 1
    foreach ($p in (Started $t.proc $before)) { $d = [Dlg]::Find([uint32]$p); if ($d -and $dialogs -notcontains $d) { $dialogs += $d } }
    if (Test-Path $tmp) { $opened = (Get-Content $tmp -Raw) -replace '\s+', ' ' }
    if ($opened -and $sw.Elapsed.TotalSeconds -gt 8) { break }   # opened, and 8 s without blocking
  }
  foreach ($p in (Started $t.proc $before)) { Stop-Process -Id $p -Force -ErrorAction SilentlyContinue }
  Stop-Process -Id $child.Id -Force -ErrorAction SilentlyContinue
  Start-Sleep 1
  if (Test-Path $tmp) { $opened = (Get-Content $tmp -Raw) -replace '\s+', ' ' }
  $row = [pscustomobject]@{ file = $t.f.Name; result = ([string]($opened -join ' ')).Trim(); dialog = ($dialogs -join ' || ') }
  $rows += $row
  Write-Host ("{0}: {1} {2}" -f $row.file, $row.result, $(if ($row.dialog) { "DIALOG: " + $row.dialog } else { '(no dialog)' }))
}
New-Item -ItemType Directory -Force -Path (Join-Path $root 'out') | Out-Null
$rows | Export-Csv -NoTypeInformation -Encoding UTF8 (Join-Path $root 'out\prompt-check.csv')
