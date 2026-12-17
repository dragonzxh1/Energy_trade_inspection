# Installs a per-user task. No account passwords, stored tokens or elevated run level.
$ErrorActionPreference = 'Stop'
$task = 'ETI-GEO-Free-Daily'
$repo = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$node = (Get-Command node.exe -CommandType Application | Select-Object -First 1).Source
$rt = Join-Path $repo 'reports\geo-free\runtime'
if (Get-ScheduledTask -TaskName $task -ErrorAction SilentlyContinue) { throw "Existing task $task. Refusing to replace." }
if (!(Test-Path -LiteralPath (Join-Path $repo 'reports\geo-free\confirmed-free.json'))) { throw 'Missing free-plan confirmation.' }
$files = @('scripts/geo-free-daily.mjs','scripts/geo-tavily.mjs','scripts/geo-crawl.mjs',
  'scripts/geo-crawler-log.py','data/energy-evidence/discovery.json')
foreach ($name in @('geo-free','geo-monitor','geo-providers','energy-sources','energy-geo-results','energy-csv','energy-endpoints')) {
  $files += "scripts/lib/$name.mjs"
}
foreach ($file in $files) {
  $destination = Join-Path $rt $file
  New-Item -ItemType Directory -Path (Split-Path $destination) -Force | Out-Null
  $source = Join-Path $repo $file
  if (Test-Path -LiteralPath $destination) {
    if ((Get-FileHash -LiteralPath $source).Hash -ne (Get-FileHash -LiteralPath $destination).Hash) {
      throw "Different runtime file $file. Review before replacing."
    }
  } else {
    Copy-Item -LiteralPath $source -Destination $destination
  }
}
$script = Join-Path $rt 'scripts\geo-free-daily.mjs'
Push-Location $repo
try {
  & $node --use-env-proxy $script report
  if ($LASTEXITCODE -ne 0) { throw 'Offline report check failed.' }
} finally { Pop-Location }
$arguments = '-NoProfile -NonInteractive -WindowStyle Hidden -Command "& ''' + $node.Replace("'","''") + ''' --use-env-proxy ''' + $script.Replace("'","''") + ''' run; exit $LASTEXITCODE"'
$action = New-ScheduledTaskAction -Execute "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe" -Argument $arguments -WorkingDirectory $repo
$trigger = New-ScheduledTaskTrigger -Daily -At '09:10'
$principal = New-ScheduledTaskPrincipal -UserId ([Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType Interactive -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 25)
Register-ScheduledTask -TaskName $task -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Description 'ETI free GEO monitoring and local report' | Select-Object TaskName,State
