# Cree la tache quotidienne. Si le PC est eteint a l'heure dite, elle part des que possible ensuite.
param([string]$Heure = '07:00')
$script = Join-Path $PSScriptRoot 'matin.ps1'
$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$script`""
$reglages = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -RunOnlyIfNetworkAvailable -ExecutionTimeLimit (New-TimeSpan -Hours 72)
Register-ScheduledTask -TaskName 'AssistantAlternance' -Action $action -Trigger (New-ScheduledTaskTrigger -Daily -At $Heure) -Settings $reglages -Description 'Collecte des offres du matin' -Force | Select-Object TaskName, State
