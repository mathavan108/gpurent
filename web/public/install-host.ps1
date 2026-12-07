# GPU Rental - Windows host installer.
# The website's "Rent out your GPU" page gives you the exact line to paste into PowerShell:
#   $env:GPURENT_API='...'; $env:GPURENT_KEY='...'; $env:GPURENT_NAME='...'; irm https://<site>/install-host.ps1 | iex
# It checks the GPU and Docker Desktop, downloads the ready-made images and starts the agent.
# Run it again any time to update. To stop renting:  docker stop gpurent-agent
# To remove completely:                               docker rm -f gpurent-agent

function Install-GpuRentHost {
    $agentImage = if ($env:GPURENT_AGENT_IMAGE) { $env:GPURENT_AGENT_IMAGE } else { "ghcr.io/mathavan108/gpurent-agent:latest" }
    $gpuImage = if ($env:GPURENT_GPU_IMAGE) { $env:GPURENT_GPU_IMAGE } else { "ghcr.io/mathavan108/gpurent-jupyter-cuda:latest" }
    $tunnelImage = "cloudflare/cloudflared:latest"

    function Say($text) { Write-Host "==> $text" -ForegroundColor Cyan }
    function Fail($text) { Write-Host ""; Write-Host "STOPPED: $text" -ForegroundColor Red; Write-Host "" }

    # ---- 0. settings from the website ----
    $api = $env:GPURENT_API; $key = $env:GPURENT_KEY; $name = $env:GPURENT_NAME
    if (-not $api -or -not $key) {
        Fail "Copy the full install line from the website (Rent out your GPU page); it contains your machine key."
        return
    }
    if (-not $name) { $name = $env:COMPUTERNAME }
    $name = ($name.ToLower() -replace '[^a-z0-9-]', '-').Trim('-')

    # ---- 1. NVIDIA GPU + driver ----
    Say "Checking the NVIDIA GPU..."
    if (-not (Get-Command nvidia-smi -ErrorAction SilentlyContinue)) {
        Fail "No NVIDIA driver found. Install the latest driver from https://www.nvidia.com/Download/index.aspx, restart, then paste the line again."
        return
    }
    $line = (& nvidia-smi --query-gpu=name,memory.total,driver_version --format=csv,noheader,nounits | Select-Object -First 1)
    $parts = $line.Split(',') | ForEach-Object { $_.Trim() }
    $model = ($parts[0] -replace '^NVIDIA ', '') -replace '^GeForce ', ''
    $vram = [math]::Round([int]$parts[1] / 1024)
    $driver = [double]($parts[2].Split('.')[0])
    Write-Host "    found $model, $vram GB, driver $($parts[2])"
    if ($driver -lt 570) {
        Fail "Your NVIDIA driver is too old for the notebooks (need 570 or newer). Update it from https://www.nvidia.com/Download/index.aspx, restart, then paste the line again."
        return
    }

    # ---- 2. Docker Desktop running ----
    Say "Checking Docker Desktop..."
    if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
        Fail "Docker Desktop is not installed. Install it from https://www.docker.com/products/docker-desktop/ (keep the WSL 2 option), restart, open it once, then paste the line again."
        return
    }
    & docker info *> $null
    if ($LASTEXITCODE -ne 0) {
        $exe = Join-Path $env:ProgramFiles "Docker\Docker\Docker Desktop.exe"
        if (Test-Path $exe) { Say "Starting Docker Desktop (up to 2 minutes)..."; Start-Process $exe }
        for ($i = 0; $i -lt 40; $i++) {
            Start-Sleep -Seconds 3
            & docker info *> $null
            if ($LASTEXITCODE -eq 0) { break }
        }
        if ($LASTEXITCODE -ne 0) {
            Fail "Docker Desktop is not running. Open it, wait until it says 'Engine running', then paste the line again."
            return
        }
    }

    # ---- 3. GPU visible inside Docker ----
    Say "Checking that Docker can use the GPU..."
    & docker run --rm --gpus all ubuntu nvidia-smi -L
    if ($LASTEXITCODE -ne 0) {
        Fail "Docker cannot use the GPU. Update the NVIDIA driver and Docker Desktop, make sure Docker Desktop uses the WSL 2 engine (Settings > General), restart, then paste the line again."
        return
    }

    # ---- 4. download the ready-made images ----
    Say "Downloading the programs (the notebook image is about 5 GB, the first time takes a while)..."
    foreach ($img in @($agentImage, $gpuImage, $tunnelImage)) {
        & docker pull $img
        if ($LASTEXITCODE -ne 0) {
            Fail "Could not download $img. Check your internet connection and paste the line again."
            return
        }
    }

    # ---- 5. start the agent (restarts by itself when Docker starts) ----
    # Give each renter about half of this laptop's memory and CPU cores
    $ramGb = [math]::Floor((Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory / 1GB)
    $memGb = [math]::Max(2, [math]::Floor($ramGb / 2) - 1)
    $cpus = [math]::Max(2, [math]::Floor([Environment]::ProcessorCount / 2))

    Say "Starting the GPU Rental agent..."
    & docker rm -f gpurent-agent *> $null
    & docker run -d --name gpurent-agent --restart unless-stopped --gpus all `
        -v /var/run/docker.sock:/var/run/docker.sock `
        -e "BACKEND_URL=$api" -e "HOST_SECRET_KEY=$key" -e "AGENT_NAME=$name" -e "AGENT_MODE=gpu" `
        -e "GPU_IMAGE=$gpuImage" -e "GPU_MODEL=$model" -e "GPU_VRAM_GB=$vram" `
        -e "CONTAINER_MEMORY=${memGb}g" -e "CONTAINER_CPUS=$cpus" `
        $agentImage | Out-Null
    if ($LASTEXITCODE -ne 0) { Fail "The agent did not start. Send a screenshot of this window to the site admin."; return }

    # ---- 6. wait for the first heartbeat ----
    Say "Connecting to the website..."
    $ok = $false
    for ($i = 0; $i -lt 30; $i++) {
        Start-Sleep -Seconds 3
        $logs = (& docker logs gpurent-agent 2>&1 | Out-String)
        if ($logs -match 'heartbeat ok') { $ok = $true; break }
    }
    if (-not $ok) {
        Write-Host ($logs -split "`n" | Select-Object -Last 15 | Out-String)
        Fail "The agent started but could not reach the website yet. If the lines above say 'heartbeat failed', check the key (make a new one on the website) and paste the line again."
        return
    }

    # ---- 7. stay awake while plugged in ----
    $answer = Read-Host "Stop this laptop from sleeping while plugged in, so rentals are not cut off? (Y/n)"
    if ($answer -notmatch '^[nN]') {
        powercfg /change standby-timeout-ac 0
        powercfg /change hibernate-timeout-ac 0
        Write-Host "    done (sleep on battery is unchanged)"
    }

    Write-Host ""
    Write-Host "SUCCESS: '$name' ($model, $vram GB) is connected." -ForegroundColor Green
    Write-Host "  - Open the website's 'Rent out your GPU' page: your GPU shows as Online."
    Write-Host "  - New machines are listed for renters after the site admin approves them."
    Write-Host "  - Keep the laptop plugged in, Docker Desktop running, and in Docker Desktop"
    Write-Host "    Settings > General turn on 'Start Docker Desktop when you sign in'."
    Write-Host "  - Pause renting on the website, or stop completely with:  docker stop gpurent-agent"
    Write-Host ""
}

Install-GpuRentHost
