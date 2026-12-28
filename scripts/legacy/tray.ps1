#Requires -Version 5.1
param([string]$InstallRoot = "C:\runcalc\legacy")
$ErrorActionPreference = "Continue"
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

$addressPath = Join-Path $env:ProgramData "LuciasLegacy\public\host-address.txt"
$addressesPath = Join-Path $env:ProgramData "LuciasLegacy\public\host-addresses.json"
$certificateModePath = Join-Path $env:ProgramData "LuciasLegacy\public\certificate-mode.txt"
$apiUrl = "http://127.0.0.1:8080/api/readyz"
$certificateMode = if (Test-Path -LiteralPath $certificateModePath -PathType Leaf) {
  (Get-Content -LiteralPath $certificateModePath -Raw).Trim()
} else {
  ""
}
$proxyHealthBase = if ($certificateMode -eq "local") {
  "https://localhost"
} elseif (Test-Path -LiteralPath $addressPath -PathType Leaf) {
  (Get-Content -LiteralPath $addressPath -Raw).Trim().TrimEnd("/")
} else {
  ""
}
$proxyHealthUrl = if ($proxyHealthBase) { "$proxyHealthBase/api/readyz" } else { "" }
$logsPath = Join-Path $InstallRoot "logs"
$qrScript = Join-Path $InstallRoot "app\artifacts\api-server\scripts\render-host-qr.mjs"
$node = Join-Path $env:ProgramFiles "nodejs\node.exe"
if (-not (Test-Path -LiteralPath $node)) {
  $nodeCommand = Get-Command node.exe -ErrorAction SilentlyContinue
  if ($nodeCommand) { $node = $nodeCommand.Source }
}

if (-not (Test-Path -LiteralPath $addressPath -PathType Leaf)) {
  [System.Windows.Forms.MessageBox]::Show("The host address has not been configured.", "Lucia Legacy") | Out-Null
  exit 1
}
$addresses = @()
try {
  if (Test-Path -LiteralPath $addressesPath -PathType Leaf) {
    $savedAddresses = Get-Content -LiteralPath $addressesPath -Raw | ConvertFrom-Json
    $addresses = @($savedAddresses)
  } else {
    $addresses = @((Get-Content -LiteralPath $addressPath -Raw).Trim())
  }
  $addresses = @($addresses | ForEach-Object {
    $candidate = [string]$_
    $parsed = $null
    if ([Uri]::TryCreate($candidate, [UriKind]::Absolute, [ref]$parsed) -and
        $parsed.Scheme -eq "https" -and $parsed.Port -eq 443 -and -not $parsed.UserInfo -and
        -not $parsed.Query -and -not $parsed.Fragment -and $parsed.AbsolutePath -eq "/") {
      $candidate
    }
  } | Select-Object -Unique)
} catch {
  $addresses = @()
}
if ($addresses.Count -eq 0) {
  [System.Windows.Forms.MessageBox]::Show("The saved host addresses are invalid.", "Lucia Legacy") | Out-Null
  exit 1
}
$script:hostAddress = $addresses[0]

$form = New-Object System.Windows.Forms.Form
$form.Text = "Lucia Legacy Host"
$form.Width = 420
$form.Height = 540
$form.StartPosition = "CenterScreen"
$form.FormBorderStyle = "FixedDialog"
$form.MaximizeBox = $false
$form.MinimizeBox = $true
$form.TopMost = $false

$statusLabel = New-Object System.Windows.Forms.Label
$statusLabel.Left = 18
$statusLabel.Top = 18
$statusLabel.Width = 370
$statusLabel.Height = 28
$statusLabel.Font = New-Object System.Drawing.Font("Segoe UI", 13, [System.Drawing.FontStyle]::Bold)
$statusLabel.Text = "Starting"
$statusLabel.AccessibleName = "Host status"
$statusLabel.AccessibleRole = [System.Windows.Forms.AccessibleRole]::StatusBar
$form.Controls.Add($statusLabel)

$addressSelector = New-Object System.Windows.Forms.ComboBox
$addressSelector.Left = 18
$addressSelector.Top = 54
$addressSelector.Width = 370
$addressSelector.Height = 26
$addressSelector.DropDownStyle = [System.Windows.Forms.ComboBoxStyle]::DropDownList
$addressSelector.AccessibleName = "HTTPS address for client devices"
$addressSelector.AccessibleDescription = "Choose an address to display its QR code and use the Open button."
foreach ($candidate in $addresses) { [void]$addressSelector.Items.Add($candidate) }
$addressSelector.SelectedIndex = 0
$form.Controls.Add($addressSelector)

$browser = New-Object System.Windows.Forms.WebBrowser
$browser.Left = 18
$browser.Top = 90
$browser.Width = 370
$browser.Height = 320
$browser.ScriptErrorsSuppressed = $true
$browser.IsWebBrowserContextMenuEnabled = $false
$browser.WebBrowserShortcutsEnabled = $false
$browser.AccessibleName = "QR code for the selected HTTPS address"
$browser.AccessibleDescription = "Scan this code with a client device, or select an address and use Open."
$browser.TabStop = $false
$form.Controls.Add($browser)

function Update-HostAddress([string]$value) {
  $script:hostAddress = $value
  try {
    if (-not (Test-Path -LiteralPath $node -PathType Leaf) -or -not (Test-Path -LiteralPath $qrScript -PathType Leaf)) {
      throw "The QR renderer or Node.js runtime is unavailable."
    }
    $svg = (& $node $qrScript $script:hostAddress) -join "`n"
    if ($LASTEXITCODE -ne 0 -or -not $svg.StartsWith("<svg")) {
      throw "The host address could not be rendered as a QR code."
    }
    $svg = $svg -replace "^<svg\b", '<svg width="300" height="300" role="img" aria-label="QR code for the selected HTTPS address"'
    $browser.DocumentText = "<!doctype html><html><head><meta http-equiv='X-UA-Compatible' content='IE=edge'><style>html,body{margin:0;width:100%;height:100%;background:#fff}body{display:table;text-align:center}svg{display:block;width:300px;height:300px;margin:10px auto}</style></head><body>$svg</body></html>"
  } catch {
    $browser.DocumentText = "<html><body><p>QR code unavailable. Use the HTTPS address above.</p></body></html>"
  }
}
$addressSelector.add_SelectedIndexChanged({
  if ($addressSelector.SelectedItem) { Update-HostAddress ([string]$addressSelector.SelectedItem) }
})

$openButton = New-Object System.Windows.Forms.Button
$openButton.Text = "Open"
$openButton.Left = 18
$openButton.Top = 425
$openButton.Width = 82
$openButton.add_Click({ Start-Process $script:hostAddress })
$form.Controls.Add($openButton)

$restartButton = New-Object System.Windows.Forms.Button
$restartButton.Text = "Restart"
$restartButton.Left = 110
$restartButton.Top = 425
$restartButton.Width = 82
$restartButton.add_Click({
  try {
    Start-ScheduledTask -TaskName "LuciaLegacyRestart" -ErrorAction Stop
    $statusLabel.Text = "Starting"
  } catch {
    [System.Windows.Forms.MessageBox]::Show(
      "The restart request could not be sent. Ask an administrator to repair the host restart task.",
      "Lucia Legacy"
    ) | Out-Null
  }
})
$form.Controls.Add($restartButton)

$logsButton = New-Object System.Windows.Forms.Button
$logsButton.Text = "Open Logs"
$logsButton.Left = 202
$logsButton.Top = 425
$logsButton.Width = 92
$logsButton.add_Click({ Start-Process explorer.exe $logsPath })
$form.Controls.Add($logsButton)

$exitButton = New-Object System.Windows.Forms.Button
$exitButton.Text = "Exit Tray"
$exitButton.Left = 304
$exitButton.Top = 425
$exitButton.Width = 84
$form.Controls.Add($exitButton)

$icon = New-Object System.Windows.Forms.NotifyIcon
$icon.Icon = [System.Drawing.SystemIcons]::Information
$icon.Text = "Lucia Legacy: Starting"
$icon.Visible = $true
$menu = New-Object System.Windows.Forms.ContextMenuStrip
$showItem = $menu.Items.Add("Show status")
$showItem.add_Click({ $form.Show(); $form.WindowState = [System.Windows.Forms.FormWindowState]::Normal; $form.Activate() })
$openItem = $menu.Items.Add("Open Lucia Legacy")
$openItem.add_Click({ Start-Process $script:hostAddress })
$restartItem = $menu.Items.Add("Restart host")
$restartItem.add_Click({ $restartButton.PerformClick() })
$logsItem = $menu.Items.Add("Open logs")
$logsItem.add_Click({ Start-Process explorer.exe $logsPath })
$menu.Items.Add("-") | Out-Null
$exitItem = $menu.Items.Add("Exit tray")
$icon.ContextMenuStrip = $menu
$icon.add_DoubleClick({ $form.Show(); $form.WindowState = [System.Windows.Forms.FormWindowState]::Normal; $form.Activate() })
$icon.add_MouseClick({
  if ($_.Button -eq [System.Windows.Forms.MouseButtons]::Left) {
    $form.Show()
    $form.WindowState = [System.Windows.Forms.FormWindowState]::Normal
    $form.Activate()
  }
})

Update-HostAddress $script:hostAddress

$updateHealth = {
  try {
    $response = Invoke-WebRequest -Uri $apiUrl -UseBasicParsing -TimeoutSec 2
    $payload = $response.Content | ConvertFrom-Json
    if ($response.StatusCode -eq 200 -and $payload.status -eq "ok") {
      if (-not $proxyHealthUrl) { throw "The HTTPS health address is missing." }
      $proxyResponse = Invoke-WebRequest -Uri $proxyHealthUrl -UseBasicParsing -TimeoutSec 2
      $proxyPayload = $proxyResponse.Content | ConvertFrom-Json
      if ($proxyResponse.StatusCode -eq 200 -and $proxyPayload.status -eq "ok") {
        $statusLabel.Text = "Healthy"
        $statusLabel.ForeColor = [System.Drawing.Color]::FromArgb(0, 100, 0)
        $icon.Text = "Lucia Legacy: Healthy"
        return
      }
    }
    $statusLabel.Text = "Starting"
    $statusLabel.ForeColor = [System.Drawing.Color]::FromArgb(122, 74, 0)
    $icon.Text = "Lucia Legacy: Starting"
  } catch {
    $task = Get-ScheduledTask -TaskName "LuciaLegacyApp" -ErrorAction SilentlyContinue
    if ($task -and $task.State -eq "Running") {
      $statusLabel.Text = "Starting"
      $statusLabel.ForeColor = [System.Drawing.Color]::FromArgb(122, 74, 0)
      $icon.Text = "Lucia Legacy: Starting"
    } else {
      $statusLabel.Text = "Stopped"
      $statusLabel.ForeColor = [System.Drawing.Color]::DarkRed
      $icon.Text = "Lucia Legacy: Stopped"
    }
  }
}

$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 5000
$timer.add_Tick($updateHealth)
$timer.Start()
$form.add_Shown($updateHealth)
$form.add_FormClosing({
  if ($_.CloseReason -eq [System.Windows.Forms.CloseReason]::UserClosing) {
    $_.Cancel = $true
    $form.Hide()
  }
})
$icon.add_Disposed({ $icon.Visible = $false })
$exitItem.add_Click({
  $timer.Stop()
  $icon.Visible = $false
  $icon.Dispose()
  $form.Dispose()
})
$exitButton.add_Click({
  $timer.Stop()
  $icon.Visible = $false
  $icon.Dispose()
  $form.Dispose()
})

[void]$form.ShowDialog()
