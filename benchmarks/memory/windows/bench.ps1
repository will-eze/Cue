# Runs the benchmark on the signed-in desktop with Cue's own exe as Node. Arguments come from args.txt.
$k = Add-Type -PassThru -Name Power -Namespace Bench -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint f);'
[void]$k::SetThreadExecutionState([uint32]2147483649) # stay awake until this script ends
Remove-Item C:\cue-bench\done.txt -ErrorAction SilentlyContinue
cmd /c C:\cue-bench\bench.cmd
Set-Content C:\cue-bench\done.txt (Get-Date)
