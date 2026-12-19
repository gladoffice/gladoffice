# SPDX-License-Identifier: Apache-2.0
# GladOffice connector, Alpha install by command (docs/spec/agent-connector.md#alpha-scope):
#   irm https://gladoffice.com/connector.ps1 | iex
# Checks for Node.js 22.12 or newer, then runs `npx -y 'gladoffice@0.0.0 - <version>' setup`, which
# connects this computer's browsers and coding agents to GladOffice. To remove it again:
#   & ([scriptblock]::Create((irm https://gladoffice.com/connector.ps1))) --remove

$GladOfficeVersion = '1.0.0-alpha.0.dev.1'
$NodeMinMajor = 22
$NodeMinMinor = 12

# never `exit`: run through `iex`, that would close the user's PowerShell window
function Show-NoNode([string] $Reason) {
  Write-Host $Reason
  Write-Host "The GladOffice connector needs Node.js $NodeMinMajor.$NodeMinMinor or newer."
  Write-Host 'Install it from https://nodejs.org (the LTS version), or with: winget install OpenJS.NodeJS.LTS'
  Write-Host 'then open a new PowerShell window and run this command again.'
  $global:LASTEXITCODE = 1
}

function Install-GladOfficeConnector([string[]] $SetupArgs) {
  # set here, not in the session that runs `iex`
  $ErrorActionPreference = 'Stop'
  if (-not (Get-Command node -ErrorAction SilentlyContinue)) { Show-NoNode 'Node.js was not found.'; return }
  $version = (& node -p 'process.versions.node' 2>$null | Out-String).Trim()
  if ($version -notmatch '^(\d+)\.(\d+)') { Show-NoNode 'Node.js did not report its version.'; return }
  $major = [int] $Matches[1]
  $minor = [int] $Matches[2]
  if ($major -lt $NodeMinMajor -or ($major -eq $NodeMinMajor -and $minor -lt $NodeMinMinor)) {
    Show-NoNode "Node.js $version is too old."
    return
  }
  if (-not (Get-Command npx -ErrorAction SilentlyContinue)) { Show-NoNode "npx was not found beside Node.js $version."; return }
  Write-Host "Setting up the GladOffice connector (up to $GladOfficeVersion) with Node.js $version"
  # the newest npm release up to the site's version: the site may deploy before npm has it.
  # The hyphen range, not <=: when npx is npx.cmd, cmd.exe would read a bare < as a
  # redirection; an argument with spaces reaches it quoted.
  & npx -y "gladoffice@0.0.0 - $GladOfficeVersion" setup @SetupArgs
}

Install-GladOfficeConnector $args
