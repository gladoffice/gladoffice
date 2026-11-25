# SPDX-License-Identifier: Apache-2.0
<#
  Robust batch .docx -> PDF with Microsoft Word (COM). Windows PowerShell 5.1. ASCII only
  (5.1 reads a BOM-less file as ANSI): keep this file ASCII.
  Part of the Word reference kit (tools/docs-fidelity/word-ref/README.md).

  Design: this script (the supervisor) never touches Word. It starts a worker process
  (this same file with -Worker) that drives Word and writes one line per step to a
  progress file. If one document takes longer than -TimeoutSec, the supervisor kills the
  worker and its WINWORD process, logs a timeout and starts a fresh worker at the next
  document. Nothing can block forever once the first document has begun.

  Safety: no network call, no registry write (the registry is only read, for env.txt and
  fonts.txt), no macro (AutomationSecurity = 3), documents opened read-only and never saved.
  The script writes only into OutDir (default .\out): PDFs, log.tsv, report.md, env.txt, the
  fonts files and the .work folder it deletes at the end. Outside it: PowerShell's Add-Type
  compiles one small helper (SetThreadExecutionState keeps the PC awake) in %TEMP%, and Word
  keeps its own recovery files and settings. For the print fallback the script switches
  Word's active printer to "Microsoft Print to PDF" for one document and puts the old one back.
  It kills only the worker process and the WINWORD process that worker started, and refuses
  to start while another WINWORD runs.

  Run:    powershell -NoProfile -ExecutionPolicy Bypass -File .\convert.ps1
  Trial:  add -Limit 3          Timeout per file: -TimeoutSec 300
  Other folders: -DocsDir <dir> -OutDir <dir> (without manifest.tsv: every .doc/.docx/.rtf
                 in DocsDir, PDF named <file>.pdf)
  Resume: run again; documents with an existing PDF are skipped, failed ones retried.

  Output (OutDir, default .\out): <pdf>, log.tsv (id, status, seconds, pages, word_version,
  error, method), report.md, env.txt (Windows, Word, printer, locale), fonts.txt (installed
  fonts from the registry, read only) and fonts-families.txt (installed font families).
#>
[CmdletBinding()]
param(
  [int]$TimeoutSec = 300,
  [int]$Limit = 0,
  [int]$RestartEvery = 50,
  [string]$DocsDir = '',
  [string]$OutDir = '',
  [switch]$NoPause,
  [switch]$NoPrintFallback,
  [switch]$Worker,
  [string]$JobFile = '',
  [string]$ProgressFile = ''
)

$ErrorActionPreference = 'Stop'
$Utf8 = New-Object System.Text.UTF8Encoding($false)
$Inv = [System.Globalization.CultureInfo]::InvariantCulture

function Clean-Cell([string]$s) {
  if ($null -eq $s) { return '' }
  $s = $s -replace '[\r\n\t]+', ' '
  if ($s.Length -gt 400) { $s = $s.Substring(0, 400) }
  return $s.Trim()
}

# =================================== worker =====================================
if ($Worker) {
  function P([string]$line) { [System.IO.File]::AppendAllText($ProgressFile, $line + "`n", $Utf8) }
  $jobs = [System.IO.File]::ReadAllLines($JobFile, $Utf8) | Where-Object { $_.Length -gt 0 }
  $before = @(Get-Process -Name WINWORD -ErrorAction SilentlyContinue | ForEach-Object { $_.Id })
  try {
    $w = New-Object -ComObject Word.Application
  } catch {
    P ("FATAL`tCannot start Word through COM: " + (Clean-Cell $_.Exception.Message))
    exit 2
  }
  for ($t = 0; $t -lt 20; $t++) {
    $ids = @(Get-Process -Name WINWORD -ErrorAction SilentlyContinue | ForEach-Object { $_.Id } | Where-Object { $before -notcontains $_ })
    if ($ids.Count -gt 0) { break }
    Start-Sleep -Milliseconds 300
  }
  P ("WORDPID`t" + ($ids -join ','))
  $w.Visible = $false
  $w.DisplayAlerts = 0
  $w.AutomationSecurity = 3
  $ver = ''
  try { $ver = '{0} ({1})' -f $w.Version, $w.Build } catch { }
  P ("VERSION`t" + $ver)
  # what env.txt says about Word (the supervisor never touches Word itself)
  $info = @()
  foreach ($prop in @('Name', 'Version', 'Build', 'Path', 'ActivePrinter')) {
    $value = ''
    try { $value = [string]$w.$prop } catch { }
    $info += (Clean-Cell $value)
  }
  P ("WORDINFO`t" + ($info -join "`t"))
  $missing = [System.Reflection.Missing]::Value

  foreach ($job in $jobs) {
    $c = $job.Split("`t")   # id, docPath, pdfPath
    $id = $c[0]; $docPath = $c[1]; $pdfPath = $c[2]
    $part = $pdfPath + '.partial.pdf'
    P ("BEGIN`t" + $id)
    $sw = [System.Diagnostics.Stopwatch]::StartNew()
    $status = 'error'; $pages = ''; $err = ''; $methodName = ''
    $doc = $null
    try {
      if (Test-Path -LiteralPath $part) { Remove-Item -LiteralPath $part -Force }
      $pw = 'gladoffice-' + [guid]::NewGuid().ToString('N')
      $doc = $w.Documents.Open($docPath, $false, $true, $false, $pw, $missing, $false, $missing, $missing, 0, $missing, $false, $false)
      try { $doc.ShowRevisions = $false } catch { }
      try {
        $v = $doc.ActiveWindow.View
        $v.Type = 3; $v.RevisionsView = 0; $v.ShowRevisionsAndComments = $false; $v.RevisionsFilter.Markup = 0
      } catch { }
      try { $pages = [int]$doc.ComputeStatistics(2) } catch { }
      # 1) export; 2) export without doc properties, missing fonts as bitmaps; 3) Save As PDF;
      # 4) print with 'Microsoft Print to PDF' (skipped with -NoPrintFallback)
      $exportErr = @()
      $methods = @(1, 2, 3, 4)
      if ($NoPrintFallback) { $methods = @(1, 2, 3) }
      foreach ($method in $methods) {
        try {
          if (Test-Path -LiteralPath $part) { Remove-Item -LiteralPath $part -Force }
          if ($method -eq 1) { $doc.ExportAsFixedFormat($part, 17, $false, 0, 0, 1, 1, 0, $true, $false, 0, $false, $false, $false) }
          if ($method -eq 2) { $doc.ExportAsFixedFormat($part, 17, $false, 0, 0, 1, 1, 0, $false, $false, 0, $false, $true, $false) }
          if ($method -eq 3) { $doc.SaveAs2($part, 17) }
          if ($method -eq 4) {
            # print with the "Microsoft Print to PDF" printer (works for some files the exporter rejects)
            $oldPrinter = $w.ActivePrinter
            try {
              # printing needs an active document window: reopen with a window (Word itself stays hidden)
              try { $doc.Close([ref]0) } catch { }
              $doc = $w.Documents.Open($docPath, $false, $true, $false, $pw, $missing, $false, $missing, $missing, 0, $missing, $true, $false)
              try { $doc.Activate() } catch { }
              try { $doc.ShowRevisions = $false } catch { }
              try {
                $v = $doc.ActiveWindow.View
                $v.Type = 3; $v.RevisionsView = 0; $v.ShowRevisionsAndComments = $false; $v.RevisionsFilter.Markup = 0
              } catch { }
              $w.ActivePrinter = 'Microsoft Print to PDF'
              # PrintOut(Background, Append, Range, OutputFileName, From, To, Item, Copies, Pages, PageType, PrintToFile)
              $doc.PrintOut($false, $false, 0, $part, $missing, $missing, 0, 1, $missing, 0, $true)
              for ($k = 0; $k -lt 60 -and -not ((Test-Path -LiteralPath $part) -and (Get-Item -LiteralPath $part).Length -gt 0); $k++) { Start-Sleep -Milliseconds 500 }
              Start-Sleep -Milliseconds 500
            } finally {
              try { if ($w.ActivePrinter -ne $oldPrinter) { $w.ActivePrinter = $oldPrinter } } catch { }
            }
          }
          if ((Test-Path -LiteralPath $part) -and (Get-Item -LiteralPath $part).Length -gt 0) {
            $methodName = @('', 'export', 'export-alt', 'saveas', 'print')[$method]
            if ($method -gt 1) { $err = 'converted with fallback method ' + $method + ' (' + $methodName + ') after: ' + ($exportErr -join ' | ') }
            break
          }
          $exportErr += ('m' + $method + ': Word wrote no PDF')
        } catch {
          $exportErr += ('m' + $method + ': ' + $_.Exception.Message)
        }
      }
      if (-not (Test-Path -LiteralPath $part) -or (Get-Item -LiteralPath $part).Length -le 0) { $methodName = ''; throw ($exportErr -join ' | ') }
      Move-Item -LiteralPath $part -Destination $pdfPath -Force
      $status = 'ok'
    } catch {
      $err = $_.Exception.Message
      if ($err -match 'password') { $status = 'password' }
    }
    if ($null -ne $doc) { try { $doc.Close([ref]0) } catch { } }
    $doc = $null
    if ($status -ne 'ok') { $methodName = '' }
    P (("END`t{0}`t{1}`t{2}`t{3}`t{4}`t{5}`t{6}" -f $id, $status, $sw.Elapsed.TotalSeconds.ToString('0.0', $Inv), $pages, (Clean-Cell $ver), (Clean-Cell $err), $methodName))
  }
  try { $w.Quit([ref]0) } catch { }
  P 'EXIT'
  exit 0
}

# ================================= supervisor ===================================
$Root = $PSScriptRoot
if (-not $Root) { $Root = Split-Path -Parent $MyInvocation.MyCommand.Path }
if (-not $DocsDir) { $DocsDir = Join-Path $Root 'docs' }
if (-not $OutDir) { $OutDir = Join-Path $Root 'out' }
$DocsDir = [System.IO.Path]::GetFullPath($DocsDir)
$OutDir = [System.IO.Path]::GetFullPath($OutDir)
$Manifest = Join-Path $Root 'manifest.tsv'
$LogFile = Join-Path $OutDir 'log.tsv'
$Self = $MyInvocation.MyCommand.Path

# report.md: the final state of every document in the list (last log row per id)
function Write-Report($rows) {
  $last = @{}
  if (Test-Path -LiteralPath $LogFile) {
    $ll = [System.IO.File]::ReadAllLines($LogFile, $Utf8)
    for ($i = 1; $i -lt $ll.Length; $i++) {
      if ($ll[$i].Length -eq 0) { continue }
      $c = $ll[$i].Split("`t")
      while ($c.Count -lt 7) { $c += '' }
      $last[$c[0]] = $c
    }
  }
  $byMethod = @{}; $byStatus = @{}
  $fb = @(); $bad = @(); $ver = ''
  foreach ($r in $rows) {
    $hasPdf = (Test-Path -LiteralPath $r.pdf) -and ((Get-Item -LiteralPath $r.pdf).Length -gt 0)
    $c = $last[$r.id]
    if ($null -eq $c) { $c = @($r.id, '', '', '', '', '', '') }
    if ($c[4]) { $ver = $c[4] }
    if ($hasPdf) {
      $m = $c[6]; if (-not $m) { $m = 'export (no log row)' }
      $byMethod[$m] = 1 + [int]$byMethod[$m]
      if ($m -ne 'export' -and $m -ne 'export (no log row)') { $fb += , @($r.id, $m, $c[2], $c[3], $c[5]) }
    } else {
      $st = $c[1]; if (-not $st) { $st = 'not run' }
      $byStatus[$st] = 1 + [int]$byStatus[$st]
      $bad += , @($r.id, $st, $c[5])
    }
  }
  $ok = 0; foreach ($k in $byMethod.Keys) { $ok += $byMethod[$k] }
  $L = New-Object System.Collections.Generic.List[string]
  $L.Add('# Word -> PDF conversion report')
  $L.Add('')
  $L.Add('Generated by convert.ps1 on ' + (Get-Date).ToString('yyyy-MM-dd HH:mm:ss zzz', $Inv) + ' on ' + $env:COMPUTERNAME + ', Microsoft Word ' + $ver + '.')
  $L.Add('Source: ' + $DocsDir + '  ->  output: ' + $OutDir)
  $L.Add('')
  $L.Add('## Summary')
  $L.Add('')
  $L.Add('| | count |')
  $L.Add('|---|---|')
  $L.Add('| documents in the list | ' + $rows.Count + ' |')
  $L.Add('| PDF produced | ' + $ok + ' |')
  foreach ($k in ($byMethod.Keys | Sort-Object)) { $L.Add('| - by method `' + $k + '` | ' + $byMethod[$k] + ' |') }
  $L.Add('| no PDF | ' + $bad.Count + ' |')
  foreach ($k in ($byStatus.Keys | Sort-Object)) { $L.Add('| - status `' + $k + '` | ' + $byStatus[$k] + ' |') }
  $L.Add('')
  $L.Add('Methods: `export` = Document.ExportAsFixedFormat (the normal Word PDF export, the reference output);')
  $L.Add('`export-alt` = ExportAsFixedFormat without document properties and with missing fonts as bitmaps;')
  $L.Add('`saveas` = Document.SaveAs2 as PDF; `print` = printed with the "Microsoft Print to PDF" printer.')
  $L.Add('')
  $L.Add('## PDFs NOT made by the normal export (' + $fb.Count + ')')
  $L.Add('')
  if ($fb.Count -eq 0) { $L.Add('None.') } else {
    $L.Add('These PDFs were produced by a fallback method because the normal export failed. A `print` PDF has the')
    $L.Add('same page layout but no hyperlinks, bookmarks, document properties or tags, and its text may be encoded')
    $L.Add('differently. Treat them separately when comparing text, links or PDF structure.')
    $L.Add('')
    $L.Add('| id | method | seconds | pages | why the normal export failed |')
    $L.Add('|---|---|---|---|---|')
    foreach ($x in $fb) { $L.Add('| ' + $x[0] + ' | **' + $x[1] + '** | ' + $x[2] + ' | ' + $x[3] + ' | ' + (($x[4] -replace '^converted with fallback method \d+ \(?[a-z-]*\)? ?after: ', '') -replace '\|', '/') + ' |') }
  }
  $L.Add('')
  $L.Add('## Documents without a PDF (' + $bad.Count + ')')
  $L.Add('')
  if ($bad.Count -eq 0) { $L.Add('None.') } else {
    $L.Add('| id | status | error |')
    $L.Add('|---|---|---|')
    foreach ($x in $bad) { $L.Add('| ' + $x[0] + ' | ' + $x[1] + ' | ' + ($x[2] -replace '\|', '/') + ' |') }
  }
  $L.Add('')
  $L.Add('Per-attempt details: log.tsv (one row per attempt; the last row of an id is its final state).')
  [System.IO.File]::WriteAllText((Join-Path $OutDir 'report.md'), (($L -join "`n") + "`n"), $Utf8)
}

# env.txt: where the PDFs came from (the import names the reference folder after its Office
# product and Word build). $info is the worker's WORDINFO line: Name, Version, Build, Path, ActivePrinter.
# Everything here is a read; a failure of any part only leaves its line out.
function Write-Env($info) {
  $lines = New-Object System.Collections.Generic.List[string]
  $lines.Add('Generated: ' + (Get-Date).ToString('yyyy-MM-dd HH:mm:ss zzz', $Inv))
  $lines.Add('Computer: ' + $env:COMPUTERNAME)
  try {
    $cv = Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion'
    $lines.Add(('Windows: {0} | version {1} | build {2}.{3} | edition {4}' -f $cv.ProductName, $cv.DisplayVersion, $cv.CurrentBuild, $cv.UBR, $cv.EditionID))
  } catch { $lines.Add('Windows: ' + [System.Environment]::OSVersion.VersionString) }
  $lines.Add('OS bitness: ' + $(if ([Environment]::Is64BitOperatingSystem) { '64-bit' } else { '32-bit' }))
  $lines.Add('PowerShell: ' + $PSVersionTable.PSVersion.ToString())
  try { $lines.Add('Culture: ' + (Get-Culture).Name + ' | UI culture: ' + (Get-UICulture).Name + ' | system locale: ' + (Get-WinSystemLocale).Name) } catch { }
  $lines.Add('Word: ' + $info[0] + ' | Version ' + $info[1] + ' | Build ' + $info[2])
  $lines.Add('Word path: ' + $info[3])
  try {
    $c2r = Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Office\ClickToRun\Configuration'
    $lines.Add(('Office Click-to-Run: products {0} | version {1} | channel {2} | platform {3}' -f $c2r.ProductReleaseIds, $c2r.VersionToReport, $c2r.CDNBaseUrl, $c2r.Platform))
  } catch { $lines.Add('Office Click-to-Run: not found (MSI install or other)') }
  $lines.Add('Word active printer: ' + $info[4])
  try {
    $def = Get-CimInstance -ClassName Win32_Printer | Where-Object { $_.Default } | Select-Object -First 1
    if ($def) { $lines.Add('Windows default printer: ' + $def.Name + ' | driver ' + $def.DriverName) }
  } catch { }
  $lines.Add('Export: ExportAsFixedFormat PDF, wdExportOptimizeForPrint, wdExportDocumentContent (no markup), document properties, fonts not bitmapped; fallbacks export-alt, saveas, print (log.tsv method)')
  $lines.Add('Timeout per file (s): ' + $TimeoutSec)
  [System.IO.File]::WriteAllText((Join-Path $OutDir 'env.txt'), (($lines -join "`n") + "`n"), $Utf8)
}

# fonts.txt (the registry's font lists, HKLM and HKCU) and fonts-families.txt (System.Drawing's
# installed families): the fonts Word could draw with, to read a layout difference against.
function Write-Fonts {
  $out = New-Object System.Collections.Generic.List[string]
  foreach ($scope in @(@('HKLM', 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Fonts'), @('HKCU', 'HKCU:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Fonts'))) {
    try {
      $key = Get-ItemProperty -Path $scope[1]
      $items = $key.PSObject.Properties | Where-Object { @('PSPath', 'PSParentPath', 'PSChildName', 'PSDrive', 'PSProvider') -notcontains $_.Name } | Sort-Object Name
      foreach ($i in $items) { $out.Add($scope[0] + "`t" + $i.Name + "`t" + $i.Value) }
    } catch { }
  }
  [System.IO.File]::WriteAllText((Join-Path $OutDir 'fonts.txt'), (($out -join "`n") + "`n"), $Utf8)
  try {
    Add-Type -AssemblyName System.Drawing
    $fc = New-Object System.Drawing.Text.InstalledFontCollection
    $names = $fc.Families | ForEach-Object { $_.Name } | Sort-Object -Unique
    [System.IO.File]::WriteAllText((Join-Path $OutDir 'fonts-families.txt'), (($names -join "`n") + "`n"), $Utf8)
  } catch { }
}

Write-Host ''
Write-Host 'Word -> PDF converter (supervised)' -ForegroundColor Cyan
$exitCode = 0
try {
  if (-not (Test-Path -LiteralPath $OutDir)) { [void](New-Item -ItemType Directory -Path $OutDir) }

  $rows = @()
  if ((Test-Path -LiteralPath $Manifest) -and ($DocsDir -eq [System.IO.Path]::GetFullPath((Join-Path $Root 'docs')))) {
    $lines = [System.IO.File]::ReadAllLines($Manifest, $Utf8)
    for ($i = 1; $i -lt $lines.Length; $i++) {
      if ($lines[$i].Trim().Length -eq 0) { continue }
      $c = $lines[$i].Split("`t")
      # the file and PDF names are bare names: nothing may lead outside docs\ and out\
      if ($c.Count -lt 6 -or $c[4] -notmatch '^(?!\.+$)[^\\/:*?"<>|]+$' -or $c[5] -notmatch '^(?!\.+$)[^\\/:*?"<>|]+$') {
        throw ('manifest.tsv line ' + ($i + 1) + ': the file and pdf columns must be bare file names')
      }
      $rows += [pscustomobject]@{ id = $c[0]; doc = (Join-Path $DocsDir $c[4]); pdf = (Join-Path $OutDir $c[5]) }
    }
  } else {
    Get-ChildItem -LiteralPath $DocsDir -File | Where-Object { $_.Extension -match '^\.(docx?|docm|rtf|odt)$' -and $_.Name -notlike '~$*' } | Sort-Object Name | ForEach-Object {
      $rows += [pscustomobject]@{ id = $_.Name; doc = $_.FullName; pdf = (Join-Path $OutDir ($_.Name + '.pdf')) }
    }
  }
  if ($Limit -gt 0) { $rows = @($rows | Select-Object -First $Limit) }
  Get-ChildItem -LiteralPath $OutDir -Filter '*.partial.pdf' -ErrorAction SilentlyContinue | Remove-Item -Force
  $todo = @($rows | Where-Object { -not ((Test-Path -LiteralPath $_.pdf) -and ((Get-Item -LiteralPath $_.pdf).Length -gt 0)) })
  Write-Host ('Documents: ' + $rows.Count + ' | already done: ' + ($rows.Count - $todo.Count) + ' | to do: ' + $todo.Count)
  $LogHeader = "id`tstatus`tseconds`tpages`tword_version`terror`tmethod"
  if (-not (Test-Path -LiteralPath $LogFile)) {
    [System.IO.File]::WriteAllText($LogFile, $LogHeader + "`n", $Utf8)
  }

  if ($todo.Count -gt 0) {
    if (@(Get-Process -Name WINWORD -ErrorAction SilentlyContinue).Count -gt 0) {
      throw 'Word (WINWORD.EXE) is already running. Close every Word window first, then run this again.'
    }
    try {
      Add-Type -Namespace WordPdf -Name Power -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint esFlags);'
      [void][WordPdf.Power]::SetThreadExecutionState([uint32]2147483649)
    } catch { }

    $tmp = Join-Path $OutDir '.work'
    if (-not (Test-Path -LiteralPath $tmp)) { [void](New-Item -ItemType Directory -Path $tmp) }
    $counts = @{ ok = 0; timeout = 0; error = 0; password = 0 }
    $failed = New-Object System.Collections.Generic.List[string]
    $fallback = New-Object System.Collections.Generic.List[string]
    $color = 'Gray'
    $clock = [System.Diagnostics.Stopwatch]::StartNew()
    $n = 0
    $idx = 0
    $fatalStreak = 0
    $envWritten = $false
    while ($idx -lt $todo.Count) {
      $batch = @($todo[$idx..([Math]::Min($idx + $RestartEvery, $todo.Count) - 1)])
      $jobFile = Join-Path $tmp 'jobs.tsv'
      $progFile = Join-Path $tmp 'progress.tsv'
      [System.IO.File]::WriteAllText($jobFile, (($batch | ForEach-Object { $_.id + "`t" + $_.doc + "`t" + $_.pdf }) -join "`n") + "`n", $Utf8)
      [System.IO.File]::WriteAllText($progFile, '', $Utf8)
      $workerArgs = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ('"' + $Self + '"'), '-Worker', '-JobFile', ('"' + $jobFile + '"'), '-ProgressFile', ('"' + $progFile + '"'))
      if ($NoPrintFallback) { $workerArgs += '-NoPrintFallback' }
      $proc = Start-Process -FilePath 'powershell.exe' -ArgumentList $workerArgs -WindowStyle Hidden -PassThru

      $seen = 0; $wordPids = @(); $curId = $null; $curStart = $null; $done = 0
      while ($true) {
        Start-Sleep -Milliseconds 300
        $lines = @()
        try { $lines = @([System.IO.File]::ReadAllLines($progFile, $Utf8) | Where-Object { $_.Length -gt 0 }) } catch { }
        for (; $seen -lt $lines.Count; $seen++) {
          $f = $lines[$seen].Split("`t")
          switch ($f[0]) {
            'WORDPID' { $wordPids = @($f[1].Split(',') | Where-Object { $_ } | ForEach-Object { [int]$_ }) }
            'WORDINFO' {
              # the first worker of the run says what Word it is: env.txt and the font lists
              if (-not $envWritten) {
                $envWritten = $true
                $wordInfo = @($f[1..5])
                try { Write-Env $wordInfo } catch { }
                try { Write-Fonts } catch { }
              }
            }
            'BEGIN' { $curId = $f[1]; $curStart = [DateTime]::UtcNow }
            'END' {
              $curId = $null; $done++; $n++; $fatalStreak = 0
              $st = $f[2]
              $counts[$st]++
              while ($f.Count -lt 8) { $f += '' }
              [System.IO.File]::AppendAllText($LogFile, (($f[1..7]) -join "`t") + "`n", $Utf8)
              $shown = $st
              if ($st -eq 'ok' -and $f[7] -ne 'export') { $shown = 'ok(' + $f[7] + ')'; $color = 'Magenta'; [void]$fallback.Add($f[1] + ' (' + $f[7] + ')') }
              if ($st -eq 'ok' -and $f[7] -eq 'export') { $color = 'Gray' }
              if ($st -ne 'ok') { $color = 'Yellow'; [void]$failed.Add($f[1] + ' (' + $st + ')') }
              $left = ($clock.Elapsed.TotalSeconds / $n) * ($todo.Count - $n)
              Write-Host ('[{0}/{1}] {2} {3} {4}s pages={5} eta {6}' -f $n, $todo.Count, $shown, $f[1], $f[3], $f[4], [TimeSpan]::FromSeconds($left).ToString('hh\:mm\:ss')) -ForegroundColor $color
            }
            'FATAL' { throw $f[1] }
          }
        }
        if ($null -ne $curId -and ([DateTime]::UtcNow - $curStart).TotalSeconds -gt $TimeoutSec) {
          try { Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue } catch { }
          foreach ($p in $wordPids) { try { Stop-Process -Id $p -Force -ErrorAction SilentlyContinue } catch { } }
          $n++; $done++; $counts['timeout']++; [void]$failed.Add($curId + ' (timeout)')
          [System.IO.File]::AppendAllText($LogFile, ($curId + "`ttimeout`t" + $TimeoutSec + "`t`t`tkilled after timeout`t") + "`n", $Utf8)
          Write-Host ('[{0}/{1}] timeout {2}' -f $n, $todo.Count, $curId) -ForegroundColor Yellow
          Start-Sleep -Seconds 2
          break
        }
        if ($proc.HasExited) {
          Start-Sleep -Milliseconds 300
          # read any last lines once more
          $lines = @([System.IO.File]::ReadAllLines($progFile, $Utf8) | Where-Object { $_.Length -gt 0 })
          if ($seen -lt $lines.Count) { continue }
          foreach ($p in $wordPids) { try { Stop-Process -Id $p -Force -ErrorAction SilentlyContinue } catch { } }
          if ($null -ne $curId) {
            # worker died in the middle of a document
            $n++; $done++; $counts['error']++; [void]$failed.Add($curId + ' (error)')
            [System.IO.File]::AppendAllText($LogFile, ($curId + "`terror`t`t`t`tworker process died`t") + "`n", $Utf8)
            Write-Host ('[{0}/{1}] error {2} (worker died)' -f $n, $todo.Count, $curId) -ForegroundColor Yellow
          }
          break
        }
      }
      if ($done -eq 0) {
        $fatalStreak++
        if ($fatalStreak -ge 3) { throw 'The Word worker failed 3 times in a row without converting anything.' }
      }
      $idx += $done
    }
    Write-Host ''
    Write-Host ('Done in {0}. ok={1} timeout={2} error={3} password={4}' -f $clock.Elapsed.ToString('hh\:mm\:ss'), $counts.ok, $counts.timeout, $counts.error, $counts.password) -ForegroundColor Cyan
    if ($fallback.Count -gt 0) {
      Write-Host 'Converted with a fallback method, NOT the normal export (see report.md):' -ForegroundColor Magenta
      $fallback | ForEach-Object { Write-Host ('  ' + $_) -ForegroundColor Magenta }
    }
    if ($failed.Count -gt 0) {
      Write-Host 'Not converted (see log.tsv):'
      $failed | ForEach-Object { Write-Host ('  ' + $_) }
    }
    try { [void][WordPdf.Power]::SetThreadExecutionState([uint32]2147483648) } catch { }
    try { Remove-Item -LiteralPath $tmp -Recurse -Force } catch { }
  } else {
    Write-Host 'Nothing to do.' -ForegroundColor Green
  }
  Write-Report $rows
  Write-Host ('Report: ' + (Join-Path $OutDir 'report.md'))
} catch {
  $exitCode = 1
  Write-Host ''
  Write-Host ('ERROR: ' + $_.Exception.Message) -ForegroundColor Red
}
if (-not $NoPause) { [void](Read-Host 'Press Enter to close') }
exit $exitCode
