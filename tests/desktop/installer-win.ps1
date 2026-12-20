# Windows installer test (runs on the GitHub Windows runner after the installer is built; see build-desktop.yml).
# 1. A fresh install for the current user, silently (as the in-app updater runs it).
# 2. The installer started by hand over that installation: its first page offers Update / Uninstall; Next with the
#    default (Update) installs without any further page and starts Kubiro by itself (no "Run Kubiro" finish page).
# 3. Started by hand again, "Uninstall Kubiro" opens the uninstaller of the installed app.
param([Parameter(Mandatory = $true)][string]$Setup)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
Add-Type -Namespace Win32 -Name User -MemberDefinition '[DllImport("user32.dll")] public static extern System.IntPtr PostMessage(System.IntPtr hWnd, uint msg, System.IntPtr w, System.IntPtr l);'

$Setup = (Resolve-Path $Setup).Path
$installDir = Join-Path $env:LOCALAPPDATA 'Programs\Kubiro'
$exe = Join-Path $installDir 'Kubiro.exe'
$root = [System.Windows.Automation.AutomationElement]::RootElement
$tree = [System.Windows.Automation.TreeScope]

function Fail($msg) { Write-Host "::error::$msg"; exit 1 }

function Wait-Window([string]$pattern, [int]$seconds = 60) {
  $until = (Get-Date).AddSeconds($seconds)
  while ((Get-Date) -lt $until) {
    foreach ($w in $root.FindAll($tree::Children, [System.Windows.Automation.Condition]::TrueCondition)) {
      if ($w.Current.Name -match $pattern) { return $w }
    }
    Start-Sleep -Milliseconds 500
  }
  return $null
}

function Find-Named($win, [string]$pattern) {
  foreach ($e in $win.FindAll($tree::Descendants, [System.Windows.Automation.Condition]::TrueCondition)) {
    if ($e.Current.Name -match $pattern) { return $e }
  }
  return $null
}

function Click($el) {
  if (-not $el) { Fail 'nothing to click' }
  # the installer's buttons and radio buttons are plain Win32 controls: BM_CLICK presses them like a mouse click
  $h = $el.Current.NativeWindowHandle
  if ($h -eq 0) { Fail "cannot click $($el.Current.Name) (no window handle)" }
  [void][Win32.User]::PostMessage([System.IntPtr]$h, 0x00F5, [System.IntPtr]::Zero, [System.IntPtr]::Zero)
  Start-Sleep -Milliseconds 300
}

function Stop-Kubiro { Get-Process Kubiro -ErrorAction SilentlyContinue | Stop-Process -Force; Start-Sleep 2 }

Write-Host '1. Fresh silent install for the current user'
$p = Start-Process $Setup -ArgumentList '/S', '/currentuser' -PassThru -Wait
if (-not (Test-Path $exe)) { Fail "Kubiro.exe not installed at $exe (exit $($p.ExitCode))" }
Stop-Kubiro

Write-Host '2. Installer run by hand over the installation: Update (default) asks nothing more and starts Kubiro'
$p = Start-Process $Setup -PassThru
$win = Wait-Window '^Kubiro Setup'
if (-not $win) { Fail 'installer window did not open' }
if (-not (Find-Named $win 'already installed')) { Fail 'the "Kubiro is already installed" page is missing' }
if (-not (Find-Named $win '^Update to Kubiro')) { Fail 'the Update choice is missing' }
if (-not (Find-Named $win '^Uninstall Kubiro')) { Fail 'the Uninstall choice is missing' }
Click (Find-Named $win '^Next')
$until = (Get-Date).AddSeconds(180)
while (-not $p.HasExited -and (Get-Date) -lt $until) {
  $w = Wait-Window '^Kubiro Setup' 1
  if ($w -and (Find-Named $w 'Completing|Choose Installation Options|Choose Install Location')) { Fail "the update showed a page it should skip: $((Find-Named $w 'Completing|Choose Installation Options|Choose Install Location').Current.Name)" }
  Start-Sleep 1
}
if (-not $p.HasExited) { Fail 'the installer did not finish by itself' }
$until = (Get-Date).AddSeconds(60)
while (-not (Get-Process Kubiro -ErrorAction SilentlyContinue) -and (Get-Date) -lt $until) { Start-Sleep 1 }
if (-not (Get-Process Kubiro -ErrorAction SilentlyContinue)) { Fail 'Kubiro did not start after the update' }
Stop-Kubiro

Write-Host '3. Installer run by hand again: Uninstall opens the uninstaller'
$p = Start-Process $Setup -PassThru
$win = Wait-Window '^Kubiro Setup'
if (-not $win) { Fail 'installer window did not open (second time)' }
Click (Find-Named $win '^Uninstall Kubiro')
Click (Find-Named $win '^Next')
$un = Wait-Window 'Uninstall' 60
if (-not $un) { Fail 'the uninstaller did not open' }
$cancel = Find-Named $un '^Cancel'
if ($cancel) { Click $cancel }
$confirm = Wait-Window 'Uninstall' 5
if ($confirm) { $yes = Find-Named $confirm '^Yes'; if ($yes) { Click $yes } }
Write-Host 'Installer test passed'
