# Runs a script with Node as somebody who is no administrator. GitHub's own account may do everything on its Windows
# machines and is never asked. Most people's accounts may not, and some programs notice.
#
#   jobs/without-rights.ps1 Ada jobs/check-setup.mjs --shell powershell --apps
#
# It makes an account of that name, so it is meant for the throwaway machines on GitHub.

param($name)

$password = "Aa1-$("$(New-Guid)".Substring(0, 8))"
net.exe user $name $password /add
icacls.exe (Split-Path (Split-Path $PWD)) /grant "${name}:(OI)(CI)RX" /Q

function Invoke-AsPerson($line) {
  $start = [Diagnostics.ProcessStartInfo]::new("$env:SystemRoot\System32\cmd.exe", "/d /s /c `"$line 2>&1`"")
  $start.UserName = $name
  $start.PasswordInClearText = $password
  $start.LoadUserProfile = $true
  $start.UseShellExecute = $false
  $start.WorkingDirectory = "$PWD"
  $start.RedirectStandardOutput = $true
  $start.StandardOutputEncoding = [Text.Encoding]::UTF8
  # Reading or changing its variables here would hand over those of this account.
  $process = [Diagnostics.Process]::Start($start)
  while ($null -ne ($text = $process.StandardOutput.ReadLine())) { Write-Host $text }
  $process.WaitForExit()
  $process.ExitCode
}

# winget gets its list of programs as an app, and those only work for somebody who has signed in to the desktop. A copy
# of winget outside of the folder for apps does without. Such a copy cannot save the list for somebody whose folder has
# a letter such as é in its name, so they get it from here. That goes for the copy alone, not for the winget that people have.
$winget = 'C:\winget'
Copy-Item (powershell.exe -NoProfile -Command '(Get-AppxPackage Microsoft.DesktopAppInstaller).InstallLocation') $winget -Recurse
& $winget\winget.exe source update --name winget --disable-interactivity
Copy-Item $env:LOCALAPPDATA\Microsoft\WinGet\State $winget -Recurse
$null = Invoke-AsPerson "reg.exe add HKCU\Environment /v Path /d $winget /f & robocopy.exe $winget\State `"%LOCALAPPDATA%\Microsoft\WinGet\State`" /E"
exit (Invoke-AsPerson "set GITHUB_ACTIONS=true&& `"$((Get-Command node).Source)`" $args")
