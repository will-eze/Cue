$a = New-ScheduledTaskAction -Execute powershell.exe -Argument '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File C:\cue-bench\bench.ps1'
$p = New-ScheduledTaskPrincipal -UserId ([Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType Interactive -RunLevel Limited
$s = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Hours 3)
Register-ScheduledTask -TaskName CueBench -Action $a -Principal $p -Settings $s -Force | Out-Null
Set-Content -NoNewline -Encoding ascii C:\cue-bench\args.txt 'setup'
Start-ScheduledTask CueBench
for($i=0;$i -lt 40;$i++){ Start-Sleep 1; if(Test-Path C:\cue-bench\done.txt){break} }
Get-Content C:\cue-bench\out.log -ErrorAction SilentlyContinue
(Get-ScheduledTask CueBench).State
