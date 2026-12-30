# Collecte les offres, puis ouvre l'application. Lance par la tache planifiee ou par demarrer.cmd.
param([switch]$SansCollecte)
Set-Location (Split-Path $PSScriptRoot)
New-Item -ItemType Directory -Force donnees | Out-Null
if (-not $SansCollecte) { node serveur/collecte.ts *> donnees/collecte.log }
$actif = Get-NetTCPConnection -LocalAddress 127.0.0.1 -LocalPort 4321 -State Listen -ErrorAction SilentlyContinue
if (-not $actif) {
  Start-Process node -ArgumentList 'serveur/serveur.ts' -WindowStyle Hidden
  Start-Sleep -Seconds 2
}
Start-Process 'http://localhost:4321/#jour'
