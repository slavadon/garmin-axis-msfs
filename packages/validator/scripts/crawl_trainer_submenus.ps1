<#
.SYNOPSIS
  Automatically drives the running Garmin AXIS PC Trainer (axis_simulator) on the
  interactive desktop and captures all major submenus into packages\validator\captures\trainer\.
  Run this from a normal Windows PowerShell terminal while Garmin AXIS Trainer is visible.
#>
$ErrorActionPreference = "Stop"

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$helper = Join-Path $scriptDir "win32_trainer.ps1"
$outDir = Join-Path (Split-Path -Parent $scriptDir) "captures\trainer"
New-Item -ItemType Directory -Force -Path $outDir | Out-Null

function Invoke-Trainer {
    param(
        [string]$Action,
        [double]$X = 0.5,
        [double]$Y = 0.5,
        [string]$Out = ""
    )
    if ($Action -eq 'capture') {
        $p = Join-Path $outDir $Out
        & powershell -ExecutionPolicy Bypass -File $helper -Action capture -OutPath $p | Out-Host
    } elseif ($Action -eq 'click') {
        & powershell -ExecutionPolicy Bypass -File $helper -Action click -NormX $X -NormY $Y | Out-Null
        Start-Sleep -Milliseconds 650
    }
}

Write-Host "Checking Garmin AXIS Trainer window..."
$winList = & powershell -ExecutionPolicy Bypass -File $helper -Action list
Write-Host $winList
if ($LASTEXITCODE -ne 0 -or [string]::IsNullOrWhiteSpace($winList) -or $winList.Trim() -eq "[]") {
    throw "Could not find visible axis_simulator window. Make sure Garmin AXIS Trainer is open and not minimized."
}

Write-Host "Starting automated submenu crawl (~35 seconds — please keep hands off the mouse)..."
Start-Sleep -Seconds 1

function Open-AppFromGrid([double]$appX, [double]$appY) {
    # Open 3x3 Apps grid (bottom-right of MFW dock)
    Invoke-Trainer -Action click -X 0.935 -Y 0.773
    # Ensure Primary tab selected
    Invoke-Trainer -Action click -X 0.916 -Y 0.326
    # Click target app icon
    Invoke-Trainer -Action click -X $appX -Y $appY
}

function Press-RightBack {
    Invoke-Trainer -Action click -X 0.810 -Y 0.906
}

function Press-RightMenu {
    Invoke-Trainer -Action click -X 0.732 -Y 0.906
}

function Press-LeftBack {
    Invoke-Trainer -Action click -X 0.190 -Y 0.906
}

# 1. Apps Drawer tabs (Quick Actions & Settings & Tools)
Invoke-Trainer -Action click -X 0.935 -Y 0.773
Invoke-Trainer -Action click -X 0.916 -Y 0.396
Invoke-Trainer -Action capture -Out "20_apps_quick_actions.png"

Invoke-Trainer -Action click -X 0.916 -Y 0.464
Invoke-Trainer -Action capture -Out "21_apps_settings_tools.png"
Invoke-Trainer -Action click -X 0.658 -Y 0.258 # close Apps

# 2. Map App & Map Menu
Open-AppFromGrid 0.686 0.340
Invoke-Trainer -Action capture -Out "11_map.png"
Press-RightMenu
Invoke-Trainer -Action capture -Out "12_map_menu.png"
Press-RightBack

# 3. Waypoint Info App & Menu
Open-AppFromGrid 0.760 0.340
Invoke-Trainer -Action capture -Out "13_waypoint.png"
Press-RightMenu
Invoke-Trainer -Action capture -Out "14_waypoint_menu.png"
Press-RightBack

# 4. Traffic App & Menu
Open-AppFromGrid 0.686 0.425
Invoke-Trainer -Action capture -Out "15_traffic.png"
Press-RightMenu
Invoke-Trainer -Action capture -Out "16_traffic_menu.png"
Press-RightBack

# 5. Weather App & Menu
Open-AppFromGrid 0.760 0.425
Invoke-Trainer -Action capture -Out "17_weather.png"
Press-RightMenu
Invoke-Trainer -Action capture -Out "18_weather_menu.png"
Press-RightBack

# 6. FPL Menu
Open-AppFromGrid 0.833 0.340
Press-RightMenu
Invoke-Trainer -Action capture -Out "26_fpl_menu.png"
Press-RightBack

# 7. Nearest Menu
Open-AppFromGrid 0.833 0.425
Press-RightMenu
Invoke-Trainer -Action capture -Out "27_nearest_menu.png"
Press-RightBack

# 8. Engine -> Fuel Tab (top-left tab inside Engine app)
Open-AppFromGrid 0.686 0.506
Invoke-Trainer -Action click -X 0.715 -Y 0.228
Invoke-Trainer -Action capture -Out "22_eis_fuel.png"

# 9. Direct-To (D->) Modal
Invoke-Trainer -Action click -X 0.652 -Y 0.906
Invoke-Trainer -Action capture -Out "19_direct_to.png"
Press-RightBack

# 10. Top Bar NAV 1 Tune Modal
Invoke-Trainer -Action click -X 0.295 -Y 0.155
Invoke-Trainer -Action capture -Out "23_nav1_tune.png"
Press-LeftBack

# 11. PFD Baro Touch Popup
Invoke-Trainer -Action click -X 0.495 -Y 0.560
Invoke-Trainer -Action capture -Out "28_baro_touch.png"
Press-LeftBack

# 12. Bottom Status Bar -> System
Invoke-Trainer -Action click -X 0.614 -Y 0.812
Invoke-Trainer -Action capture -Out "25_system_status.png"
Press-RightBack

# 13. Top Bar EMER Screen
Invoke-Trainer -Action click -X 0.068 -Y 0.155
Invoke-Trainer -Action capture -Out "24_emer_screen.png"
Press-LeftBack

Write-Host ""
Write-Host "ALL SUBMENUS CAPTURED! Saved to: $outDir"
Get-ChildItem $outDir -Filter "*.png" | Sort-Object Name | Select-Object Name, Length | Format-Table -AutoSize
