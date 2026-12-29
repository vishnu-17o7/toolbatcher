# Runs a script with Node as somebody who is no administrator. GitHub's own account may do everything on its Windows
# machines and is never asked. Most people's accounts may not, and some programs notice. Others do not expect a space
# in the name of the folder that a person has.
#
#   jobs/without-rights.ps1 jobs/check-setup.mjs --shell powershell --apps
#
# It makes an account for that, so it is meant for the throwaway machines on GitHub.

$name = 'Ada Lovelace'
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
  # Reading or changing its variables here would hand over those of this account.
  $process = [Diagnostics.Process]::Start($start)
  while ($null -ne ($text = $process.StandardOutput.ReadLine())) { Write-Host $text }
  $process.WaitForExit()
  $process.ExitCode
}

# winget gets its list of programs as an app, and those only work for somebody who has signed in to the desktop. A copy
# of winget outside of the folder for apps does without.
$winget = 'C:\winget'
Copy-Item (powershell.exe -NoProfile -Command '(Get-AppxPackage Microsoft.DesktopAppInstaller).InstallLocation') $winget -Recurse
$null = Invoke-AsPerson "reg.exe add HKCU\Environment /v Path /d $winget /f"
exit (Invoke-AsPerson "set GITHUB_ACTIONS=true&& `"$((Get-Command node).Source)`" $args")
