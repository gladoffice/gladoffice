# SPDX-License-Identifier: Apache-2.0
# Office PDF export with N parallel Office instances (tools/office-ref/README.md): Word, Excel
# and PowerPoint files to PDF with the Office that is installed. It is the parallel version of
# a one-process-at-a-time script (export-pdf.ps1, same output layout, no longer kept here) and
# cut the corpus run (9,957 files) from ~15 h to ~5 h. CPU was ~7 % with one Office at a time;
# most of each file's ~5 s is Office start/quit.
# Keep this file ASCII: Windows PowerShell 5.1 reads a script without a BOM as ANSI.
# Put it next to files\docs, files\sheets, files\slides; it writes out\docs, out\sheets, out\slides.
#   powershell -NoProfile -ExecutionPolicy Bypass -File .\export-pdf-parallel.ps1 [-Workers 4]
# Differences from the one-at-a-time script:
# - N worker processes; worker k takes files k, k+N, k+2N, ... (per kind).
# - Each child reports the PID of its own Office process (Word: unique Caption -> window ->
#   PID; Excel/PowerPoint: Application.Hwnd -> PID), so the watchdog and dialog check touch
#   only that process. Unclaimed Office processes started by automation (/Automation on the
#   command line) during this run and older than 60 s (a hung start-up) are killed by the
#   launcher; an Office the user opens is never touched.
# - Each result is appended at once to out\parallel\results-w<k>.jsonl, so a stop loses nothing.
#   Office writes into out\parallel\w<k>.pdf, which moves into place only after its result is
#   written: a PDF in out\ always has a result, and a stop in between leaves the file to redo.
# - At the end the launcher merges these, plus results of earlier sequential runs recovered
#   from out\log.txt, into out\results.csv and out\results.json (same columns as before).
# Same as before: 180 s per file, 20 s dialog limit, files with a PDF are skipped,
# open read-only, never save.
param([int]$Workers = 4, [int]$Worker = -1, [string]$OneKind, [string]$OneFile, [string]$OnePdf, [string]$PidFile,
      [switch]$MergeOnly)
$ErrorActionPreference = 'Stop'

function Release($o) { if ($o) { try { [void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($o) } catch { } } }
# ids of the Office processes that COM started (their command line has /Automation -Embedding)
function AutomatedOffice {
  Get-CimInstance Win32_Process -Filter "Name='WINWORD.EXE' OR Name='EXCEL.EXE' OR Name='POWERPNT.EXE'" -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -match '/automation' } | ForEach-Object { [int]$_.ProcessId }
}

Add-Type @'
using System; using System.Text; using System.Runtime.InteropServices; using System.Collections.Generic;
public class Dlg {
  delegate bool CB(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(CB cb, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr p, CB cb, IntPtr l);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  static string Txt(IntPtr h) { var s = new StringBuilder(1024); GetWindowText(h, s, 1024); return s.ToString(); }
  static string Cls(IntPtr h) { var s = new StringBuilder(256); GetClassName(h, s, 256); return s.ToString(); }
  public static string Find(uint pid) {
    var r = new List<string>();
    EnumWindows((h, l) => {
      uint p; GetWindowThreadProcessId(h, out p);
      if (p != pid || !IsWindowVisible(h)) return true;
      string c = Cls(h);
      if (c == "OpusApp" || c == "XLMAIN" || c == "PPTFrameClass" || c == "CMsoProgressBarWindow") return true;
      var parts = new List<string>(); string t = Txt(h); if (t.Length > 0) parts.Add(t);
      EnumChildWindows(h, (ch, l2) => { if (IsWindowVisible(ch)) { string x = Txt(ch); if (x.Length > 0) parts.Add(x); } return true; }, IntPtr.Zero);
      if (parts.Count > 0) r.Add("[" + c + "] " + string.Join(" | ", parts));
      return true; }, IntPtr.Zero);
    return string.Join(" || ", r);
  }
  public static uint ByTitle(string part) { uint found = 0;
    EnumWindows((h, l) => { if (Txt(h).Contains(part)) { uint p; GetWindowThreadProcessId(h, out p); found = p; return false; } return true; }, IntPtr.Zero);
    return found; }
}
'@

# ---------- child: export one file, report own Office PID, print PAGES=<n> or ERROR=<message> ----------
if ($OneKind) {
  $app = $null
  function Claim($p) { if ($p) { Set-Content -Path $PidFile -Value $p -Encoding ASCII } }
  try {
    switch ($OneKind) {
      'word' {
        $app = New-Object -ComObject Word.Application
        $tag = 'GLADCHILD-' + [guid]::NewGuid().ToString('N')
        $app.Caption = $tag
        $app.Visible = $true
        $p = 0; for ($i = 0; $i -lt 50 -and -not $p; $i++) { $p = [Dlg]::ByTitle($tag); if (-not $p) { Start-Sleep -Milliseconds 100 } }
        Claim $p
        $app.DisplayAlerts = 0
        $app.AutomationSecurity = 3
        $app.Options.BackgroundSave = $false
        $app.Options.CheckSpellingAsYouType = $false
        $app.Options.CheckGrammarAsYouType = $false
        $doc = $app.Documents.Open($OneFile, $false, $true, $false)
        try {
          $pages = $doc.ComputeStatistics(2)
          $doc.ExportAsFixedFormat($OnePdf, 17)
        } finally { $doc.Close(0); Release $doc }
      }
      'excel' {
        $app = New-Object -ComObject Excel.Application
        $p = [uint32]0; [void][Dlg]::GetWindowThreadProcessId([IntPtr]$app.Hwnd, [ref]$p); Claim $p
        $app.Visible = $true
        $app.DisplayAlerts = $false
        $app.AutomationSecurity = 3
        $app.AskToUpdateLinks = $false
        $wb = $app.Workbooks.Open($OneFile, 0, $true)
        try {
          $app.CalculateFull()
          $pages = 0
          foreach ($ws in $wb.Worksheets) { try { $pages += [int]$ws.PageSetup.Pages.Count } catch { }; Release $ws }
          $wb.ExportAsFixedFormat(0, $OnePdf)
        } finally { $wb.Close($false); Release $wb }
      }
      'ppt' {
        # PowerPoint runs one instance: New-Object would join one that is open and Quit would
        # close it. The worker's previous PowerPoint may still be closing.
        for ($i = 0; $i -lt 20 -and (Get-Process POWERPNT -ErrorAction SilentlyContinue); $i++) { Start-Sleep -Milliseconds 500 }
        if (Get-Process POWERPNT -ErrorAction SilentlyContinue) { throw 'PowerPoint is already running: close it, this script needs its own' }
        $app = New-Object -ComObject PowerPoint.Application
        $p = [uint32]0; try { [void][Dlg]::GetWindowThreadProcessId([IntPtr]$app.HWND, [ref]$p) } catch { }; Claim $p
        $app.DisplayAlerts = 1
        $pres = $app.Presentations.Open($OneFile, -1, 0, 0)
        try { $pages = $pres.Slides.Count; $pres.SaveAs($OnePdf, 32) } finally { $pres.Close(); Release $pres }
      }
    }
    Write-Output "PAGES=$pages"
  } catch {
    Write-Output ("ERROR=" + ($_.Exception.Message -replace '\s+', ' '))
  } finally {
    if ($app) { try { $app.Quit() } catch { }; Release $app }
  }
  exit 0
}

$root = if ($PSScriptRoot) { $PSScriptRoot } else { (Get-Location).Path }
$self = $MyInvocation.MyCommand.Path
$in = Join-Path $root 'files'
$out = Join-Path $root 'out'
$par = Join-Path $out 'parallel'
$pids = Join-Path $par 'pids'
$kinds = @(@{ kind = 'word'; folder = 'docs'; filter = '*.docx'; proc = 'WINWORD' },
           @{ kind = 'excel'; folder = 'sheets'; filter = '*.xlsx'; proc = 'EXCEL' },
           @{ kind = 'ppt'; folder = 'slides'; filter = '*.pptx'; proc = 'POWERPNT' })
function Say($m) { Write-Host ("[{0}] {1}" -f (Get-Date).ToString('HH:mm:ss'), $m) }

# ---------- worker k ----------
if ($Worker -ge 0) {
  $limit = 180; $dialogLimit = 20
  $resFile = Join-Path $par "results-w$Worker.jsonl"
  Start-Transcript -Path (Join-Path $par "log-w$Worker.txt") -Append | Out-Null
  foreach ($k in $kinds) {
    $src = Join-Path $in $k.folder
    if (-not (Test-Path $src)) { continue }
    $dst = Join-Path $out $k.folder; New-Item -ItemType Directory -Force -Path $dst | Out-Null
    $list = @(Get-ChildItem $src -Filter $k.filter | Sort-Object Name)
    # one PowerPoint at a time (a single instance, see the child): worker 0 takes them all
    $first = $Worker; $step = $Workers
    if ($k.kind -eq 'ppt') { $first = if ($Worker) { $list.Count } else { 0 }; $step = 1 }
    for ($i = $first; $i -lt $list.Count; $i += $step) {
      $f = $list[$i]
      $pdf = Join-Path $dst ($f.BaseName + '.pdf')
      if (Test-Path $pdf) { continue }
      Say ("{0} {1}/{2} {3}" -f $k.kind, ($i + 1), $list.Count, $f.Name)
      $pidFile = Join-Path $pids ("w$Worker.pid")
      Remove-Item $pidFile -ErrorAction SilentlyContinue
      $tmpOut = Join-Path $par "child-w$Worker.out"
      Remove-Item $tmpOut -ErrorAction SilentlyContinue
      $tmpPdf = Join-Path $par "w$Worker.pdf"
      Remove-Item $tmpPdf -ErrorAction SilentlyContinue
      $sw = [Diagnostics.Stopwatch]::StartNew()
      $child = Start-Process powershell -PassThru -WindowStyle Hidden -RedirectStandardOutput $tmpOut -ArgumentList @(
        '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$self`"", '-OneKind', $k.kind,
        '-OneFile', "`"$($f.FullName)`"", '-OnePdf', "`"$tmpPdf`"", '-PidFile', "`"$pidFile`"")
      $dialog = ''; $seen = $null; $why = ''; $opid = 0
      while (-not $child.WaitForExit(1000)) {
        if (-not $opid -and (Test-Path $pidFile)) { $opid = [int](Get-Content $pidFile -ErrorAction SilentlyContinue | Select-Object -First 1) }
        if ($opid) {
          $d = [Dlg]::Find([uint32]$opid)
          if ($d) { $dialog = $d; if (-not $seen) { $seen = Get-Date } } else { $seen = $null }
        }
        if ($seen -and ((Get-Date) - $seen).TotalSeconds -gt $dialogLimit) { $why = "dialog blocked $dialogLimit s" }
        elseif ($sw.Elapsed.TotalSeconds -gt $limit) { $why = "gave up after $limit s" }
        if ($why) {
          if ($opid) { Stop-Process -Id $opid -Force -ErrorAction SilentlyContinue }
          Stop-Process -Id $child.Id -Force -ErrorAction SilentlyContinue
          break
        }
      }
      if (-not $opid -and (Test-Path $pidFile)) { $opid = [int](Get-Content $pidFile -ErrorAction SilentlyContinue | Select-Object -First 1) }
      Start-Sleep -Milliseconds 300
      # our Office process left behind (child died before Quit)
      if ($opid) { Get-Process -Id $opid -ErrorAction SilentlyContinue | Where-Object { $_.ProcessName -eq $k.proc } | Stop-Process -Force -ErrorAction SilentlyContinue }
      Remove-Item $pidFile -ErrorAction SilentlyContinue
      $text = if (Test-Path $tmpOut) { (Get-Content $tmpOut -Raw) } else { '' }
      $ms = $sw.ElapsedMilliseconds
      $note = @()
      if ($dialog) { $note += "Office dialog: $dialog" }
      if ($text -match 'PAGES=(\d+)' -and (Test-Path $tmpPdf)) {
        $r = [pscustomobject]@{ kind = $k.kind; file = $f.Name; ok = $true; pages = [int]$Matches[1]; note = ($note -join '; '); ms = $ms }
        Say ("   OK  pages={0}  {1:N1} s{2}" -f $r.pages, ($ms / 1000), $(if ($r.note) { "  ($($r.note))" }))
      } else {
        if ($why) { $note += $why }
        if ($text -match 'ERROR=(.*)') { $note += $Matches[1].Trim() }
        if (-not $note) { $note += 'no PDF written' }
        $r = [pscustomobject]@{ kind = $k.kind; file = $f.Name; ok = $false; pages = $null; note = ($note -join '; '); ms = $ms }
        Write-Host ("   FAILED: " + $r.note)
      }
      # Append with sharing and retries: a reader (progress count, merge, a watcher) holding
      # the file must not kill the worker (that happened in the first corpus run).
      $bytes = [Text.Encoding]::UTF8.GetBytes(($r | ConvertTo-Json -Compress) + "`r`n")
      $written = $false
      for ($try = 1; $try -le 60; $try++) {
        try {
          $fs = [IO.File]::Open($resFile, 'Append', 'Write', 'ReadWrite')
          try { $fs.Write($bytes, 0, $bytes.Length) } finally { $fs.Close() }
          $written = $true
          break
        } catch { if ($try -eq 60) { Write-Host "   could not write result: $_" } else { Start-Sleep -Milliseconds 500 } }
      }
      # the PDF goes in place only once its result is written (a stop in between redoes the file)
      if ($r.ok -and $written) { Move-Item $tmpPdf $pdf -Force } else { Remove-Item $tmpPdf -Force -ErrorAction SilentlyContinue }
    }
  }
  Remove-Item (Join-Path $par "child-w$Worker.out") -ErrorAction SilentlyContinue
  Stop-Transcript | Out-Null
  exit 0
}

# ---------- launcher ----------
New-Item -ItemType Directory -Force -Path $pids | Out-Null
$printer = (Get-CimInstance Win32_Printer -ErrorAction SilentlyContinue | Where-Object Default | Select-Object -First 1).Name
if (-not $MergeOnly) {
  $start = Get-Date
  $before = @(Get-Process WINWORD, EXCEL, POWERPNT -ErrorAction SilentlyContinue | ForEach-Object Id)
  Say "Default printer: $printer. Starting $Workers workers."
  $ws = @(0..($Workers - 1) | ForEach-Object {
    Start-Process powershell -PassThru -WindowStyle Hidden -ArgumentList @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$self`"", '-Workers', $Workers, '-Worker', $_) })
  while (@($ws | Where-Object { -not $_.HasExited }).Count) {
    Start-Sleep 15
    # orphans: Office started by automation during this run, not claimed by any worker, older
    # than 60 s. COM starts Office with /Automation; one the user opens has no such switch.
    $claimed = @(Get-ChildItem $pids -Filter *.pid -ErrorAction SilentlyContinue | ForEach-Object { [int](Get-Content $_.FullName -ErrorAction SilentlyContinue | Select-Object -First 1) })
    $automated = @(AutomatedOffice)
    Get-Process WINWORD, EXCEL, POWERPNT -ErrorAction SilentlyContinue | Where-Object {
      $automated -contains $_.Id -and $before -notcontains $_.Id -and $claimed -notcontains $_.Id -and $_.StartTime -gt $start -and ((Get-Date) - $_.StartTime).TotalSeconds -gt 60 } |
      ForEach-Object { Say "killing orphan $($_.ProcessName) $($_.Id) (started $($_.StartTime))"; Stop-Process -Id $_.Id -Force -ErrorAction SilentlyContinue }
    $n = 0; Get-ChildItem $par -Filter 'results-w*.jsonl' -ErrorAction SilentlyContinue | ForEach-Object { try { $fs = [IO.File]::Open($_.FullName, 'Open', 'Read', 'ReadWrite'); try { $t = (New-Object IO.StreamReader($fs)).ReadToEnd() } finally { $fs.Close() }; $n += @($t -split "`n" | Where-Object { $_.Trim() }).Count } catch {} }
    Write-Host ("`r[{0}] results so far this run: {1}   " -f (Get-Date).ToString('HH:mm:ss'), $n) -NoNewline
  }
  Write-Host ""
}

# ---------- merge ----------
$all = @{}
function PdfOf($r) { Join-Path (Join-Path $out @{ word = 'docs'; excel = 'sheets'; ppt = 'slides' }[$r.kind]) ([IO.Path]::GetFileNameWithoutExtension($r.file) + '.pdf') }
function Fits($r) { [bool]$r.ok -eq (Test-Path (PdfOf $r)) }
# A result that matches the disk (ok with its PDF, a failure without one) beats one that does
# not; among equals the later wins. The worker files do not say which was written last: a
# retry with fewer workers leaves an older failure in a higher worker's file.
function Keep($r) {
  $key = "$($r.kind)|$($r.file)"; $old = $all[$key]
  if (-not $old -or (Fits $r) -or -not (Fits $old)) { $all[$key] = $r }
}
# 1. earlier sequential runs (export-pdf.ps1), recovered from its transcript
$log = Join-Path $out 'log.txt'
if (Test-Path $log) {
  $cur = $null
  foreach ($line in Get-Content $log) {
    if ($line -match '^\[\d\d:\d\d:\d\d\] (word|excel|ppt) \d+/\d+ (.+?)(: PDF already there, skipped)?$') { $cur = if ($Matches[3]) { $null } else { @{ kind = $Matches[1]; file = $Matches[2] } }; continue }
    if ($cur -and $line -match '^\[\d\d:\d\d:\d\d\]\s+OK\s+pages=(\d+)\s+([\d.,]+) s(?:\s+\((.*)\))?') {
      Keep ([pscustomobject]@{ kind = $cur.kind; file = $cur.file; ok = $true; pages = [int]$Matches[1]; note = "$($Matches[3])"; ms = [int]([double]($Matches[2] -replace ',', '.') * 1000) }); $cur = $null
    } elseif ($cur -and $line -match '^\s+FAILED: (.*)') {
      Keep ([pscustomobject]@{ kind = $cur.kind; file = $cur.file; ok = $false; pages = $null; note = $Matches[1]; ms = $null }); $cur = $null
    }
  }
}
# 2. parallel runs
Get-ChildItem $par -Filter 'results-w*.jsonl' -ErrorAction SilentlyContinue | ForEach-Object {
  foreach ($l in Get-Content $_.FullName -Encoding UTF8) { if ($l.Trim()) { Keep ($l | ConvertFrom-Json) } }
}
# an OK without its PDF was interrupted before the PDF moved into place: the file is redone
$results = @($all.Values | Where-Object { (-not $_.ok) -or (Test-Path (PdfOf $_)) } | Sort-Object @{ e = { @('word', 'excel', 'ppt').IndexOf($_.kind) } }, file)
$info = [pscustomobject]@{
  when = (Get-Date).ToString('s'); machine = $env:COMPUTERNAME; printer = $printer
  office = (Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Office\ClickToRun\Configuration' -ErrorAction SilentlyContinue).VersionToReport
  results = $results
}
$info | ConvertTo-Json -Depth 4 | Set-Content -Encoding UTF8 (Join-Path $out 'results.json')
$results | Export-Csv -NoTypeInformation -Encoding UTF8 (Join-Path $out 'results.csv')
$bad = @($results | Where-Object { -not $_.ok }).Count
Say ("Merged: {0} results, {1} failed. {2}" -f $results.Count, $bad, $out)
