@echo off
rem Runs the benchmark on the signed-in desktop, using Cue's own exe as Node.
set ELECTRON_RUN_AS_NODE=1
set CUE_BENCH=C:\cue-bench
set CUE_LIB=C:\cue-bench\lib-source
set PATH=C:\cue-bench\tools;%PATH%
cd /d C:\cue-bench\repo\benchmarks\memory
set /p ARGS=<C:\cue-bench\args.txt
C:\cue-bench\app\cue.exe --no-warnings run.mjs %ARGS% > C:\cue-bench\out.log 2>&1
echo exit %ERRORLEVEL% >> C:\cue-bench\out.log
