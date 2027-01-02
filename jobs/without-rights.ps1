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
# of winget outside of the folder for apps does without. It is Microsoft's newest, because GitHub's machines have an old
# one that cannot remove every program when the folder has a letter such as é in its name. Other computers get new ones
# from the Store.
$winget = 'C:\winget'
$parts = "$env:RUNNER_TEMP\winget"
$ProgressPreference = 'SilentlyContinue'
function Get-Winget { Invoke-WebRequest https://github.com/microsoft/winget-cli/releases/latest/download/Microsoft.DesktopAppInstaller_8wekyb3d8bbwe.msixbundle -OutFile "$parts.msixbundle" }
# A download breaks off now and then. PowerShell's own way to try again is no help when that happens halfway.
try { Get-Winget } catch { Write-Host "$_"; Get-Winget }
[IO.Compression.ZipFile]::ExtractToDirectory("$parts.msixbundle", $parts)
[IO.Compression.ZipFile]::ExtractToDirectory("$parts\AppInstaller_x64.msix", $winget)
Write-Host "GitHub's winget is $(winget.exe --version), $name gets $(& $winget\winget.exe --version)."

$state = 'AppData\Local\Microsoft\WinGet\State'
$null = Invoke-AsPerson "reg.exe add HKCU\Environment /v Path /d $winget /f & mkdir `"%USERPROFILE%\$state`""
# Such a copy misreads the letter in the path that it saves the list to, so the misread name has to lead there as well.
# That goes for the copy alone: the winget that people have saves the list as an app.
$misread = [Text.Encoding]::GetEncoding(1252).GetString([Text.Encoding]::UTF8.GetBytes($name))
if ($misread -ne $name) {
  $null = New-Item "C:\Users\$misread\$(Split-Path $state)" -ItemType Directory
  $null = New-Item "C:\Users\$misread\$state" -ItemType Junction -Target "C:\Users\$name\$state"
}
exit (Invoke-AsPerson "set GITHUB_ACTIONS=true&& `"$((Get-Command node).Source)`" $args")
