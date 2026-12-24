# Планувальник Windows: щодві години з 9:00 до 21:00. Пропущений через сон запуск виконується після пробудження.
# Прибрати: Unregister-ScheduledTask -TaskName 'smm-leads'
$root = Split-Path $PSScriptRoot
$node = (Get-Command node).Source
$action = New-ScheduledTaskAction -Execute 'conhost.exe' -Argument "--headless `"$node`" `"$root\scripts\pc.mjs`"" -WorkingDirectory $root
$triggers = '09:00', '11:00', '13:00', '15:00', '17:00', '19:00', '21:00' | ForEach-Object { New-ScheduledTaskTrigger -Daily -At $_ }
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -RunOnlyIfNetworkAvailable -AllowStartIfOnBatteries `
    -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 15) -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName 'smm-leads' -Action $action -Trigger $triggers -Settings $settings -Force
