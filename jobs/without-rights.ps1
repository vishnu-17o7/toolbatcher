# Runs a script with Node as somebody who is no administrator. GitHub's own account may do everything on its Windows
# machines and is never asked. Most people's accounts may not, and some programs notice.
#
#   jobs/without-rights.ps1 jobs/check-setup.mjs --shell powershell --apps
#
# It makes an account for that, so it is meant for the throwaway machines on GitHub.

$name = 'pupil'
$password = "Aa1-$("$(New-Guid)".Substring(0, 8))"
net.exe user $name $password /add
icacls.exe (Split-Path (Split-Path $PWD)) /grant "${name}:(OI)(CI)RX" /Q

function Invoke-AsPupil($line) {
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

# An account gets winget when somebody signs in to the desktop with it, which nobody does here.
$null = Invoke-AsPupil 'powershell.exe -NoProfile -Command "Add-AppxPackage -RegisterByFamilyName -MainPackage Microsoft.DesktopAppInstaller_8wekyb3d8bbwe"'
exit (Invoke-AsPupil "set GITHUB_ACTIONS=true&& `"$((Get-Command node).Source)`" $args")
