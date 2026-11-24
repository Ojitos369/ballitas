param([string]$Dist, [string]$Etq, [string]$Out = "_capturas/inicio", [int]$Port = 4311, [string]$Runs = "desk,nocache,1,&local=1;desk,cache,3,&local=1;desk,cache,1,;movil,cache,1,&local=1")
$ErrorActionPreference = 'Continue'
$pw = "C:\Users\ojito\AppData\Local\Temp\ballitas-playwright\node_modules\playwright-core\index.mjs"
$lock = "C:\Users\ojito\AppData\Local\Temp\claude\ba990d845fa529aa\52b137e1-22bd-438c-a06e-258deb6f2491\scratchpad\navegador.lock"
$prev = $null
try {
  $prev = Start-Process node -ArgumentList "node_modules/vite/bin/vite.js", "preview", "--port", "$Port", "--strictPort", "--outDir", $Dist -WorkingDirectory (Get-Location) -PassThru -WindowStyle Hidden
  for ($i = 0; $i -lt 40 -and -not (Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue); $i++) { Start-Sleep -Milliseconds 500 }
  foreach ($r in $Runs -split ';') {
    $a = $r -split ','
    node _capturas/inicio_sonda.mjs "http://localhost:$Port/?stats=1$($a[3])" "$Etq$(if ($a[3]) {'L'} else {'R'})" $a[0] $a[1] $a[2] $Out $pw $lock
  }
} finally {
  if ($prev) { cmd /c "taskkill /PID $($prev.Id) /T /F >nul 2>&1" }
  Get-CimInstance Win32_Process -Filter "Name='msedge.exe'" | Where-Object { $_.CommandLine -match 'remote-debugging-pipe' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
  Remove-Item $lock -Force -ErrorAction SilentlyContinue
}
