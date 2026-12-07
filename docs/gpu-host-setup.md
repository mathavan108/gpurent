# Setting up the RTX 3060 laptop as a GPU host (Milestone 7)

This turns the RTX 3060 laptop into a production host: Ubuntu, NVIDIA driver, Docker,
NVIDIA Container Toolkit, firewall rule, CUDA notebook image, and the agent as a service.
Do the steps in order. Every command runs in a terminal on the 3060 laptop.

> Your Windows dev laptop is not involved here. The host talks to the backend over the internet.

> **Quick way (any host, no code):** on the website open *Rent out your GPU → Add machine*. It shows
> one line to paste (Windows PowerShell or Linux). That line runs `web/public/install-host.ps1` /
> `install-host.sh`, which checks the GPU and Docker, downloads the ready-made images that
> `.github/workflows/images.yml` builds into ghcr.io, and starts the agent container. On Linux you
> still install the driver, Docker and the NVIDIA Container Toolkit first (steps 2–4 below).
> Windows hosts (Docker Desktop) can't block e-mail ports and have no disk limit: fine for friends
> you trust, use this full Ubuntu guide for public hosts.

---

## 0. Before you start
- Install **Ubuntu 24.04 LTS** (Desktop or Server) on the 3060 laptop. A clean install is
  simplest; dual-boot works too.
- Keep it **plugged in**, on a hard surface (it will run hot for hours).
- In the BIOS, if there is a "GPU mode / MUX switch", choose **discrete / dGPU only**.
- You need: the backend's public URL and a host key (step 8).

## 1. Stop the laptop from sleeping
A sleeping host = renters' notebooks die (and get refunded).
```bash
sudo systemctl mask sleep.target suspend.target hibernate.target hybrid-sleep.target
sudo sed -i 's/^#\?HandleLidSwitch=.*/HandleLidSwitch=ignore/' /etc/systemd/logind.conf
sudo sed -i 's/^#\?HandleLidSwitchExternalPower=.*/HandleLidSwitchExternalPower=ignore/' /etc/systemd/logind.conf
sudo systemctl restart systemd-logind
```

## 2. NVIDIA driver
```bash
sudo apt update && sudo apt upgrade -y
sudo ubuntu-drivers install          # picks the recommended driver
sudo reboot
```
After reboot:
```bash
nvidia-smi                            # must show "RTX 3060 Laptop GPU" and Driver Version >= 570
sudo prime-select nvidia              # laptops with two GPUs: always use the NVIDIA one
```
If the driver is older than 570, install a newer one: `sudo apt install nvidia-driver-570` (or newer), reboot.

## 3. Docker Engine
```bash
sudo apt-get install -y ca-certificates curl
sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
sudo chmod a+r /etc/apt/keyrings/docker.asc
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "${UBUNTU_CODENAME:-$VERSION_CODENAME}") stable" | sudo tee /etc/apt/sources.list.d/docker.list > /dev/null
sudo apt-get update
sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo docker run --rm hello-world
```

## 4. NVIDIA Container Toolkit (lets containers use the GPU)
```bash
curl -fsSL https://nvidia.github.io/libnvidia-container/gpgkey | sudo gpg --dearmor -o /usr/share/keyrings/nvidia-container-toolkit-keyring.gpg
curl -s -L https://nvidia.github.io/libnvidia-container/stable/deb/nvidia-container-toolkit.list \
  | sed 's#deb https://#deb [signed-by=/usr/share/keyrings/nvidia-container-toolkit-keyring.gpg] https://#g' \
  | sudo tee /etc/apt/sources.list.d/nvidia-container-toolkit.list
sudo apt-get update
sudo apt-get install -y nvidia-container-toolkit
sudo nvidia-ctk runtime configure --runtime=docker
sudo systemctl restart docker
sudo docker run --rm --gpus all ubuntu nvidia-smi     # the GPU should show up inside a container
```

## 5. (Recommended) Disk limit per container
Docker can only cap a container's disk when its storage is on **XFS with project quotas**.
This puts Docker's storage in a 200 GB XFS file. **It starts Docker with empty storage**,
so do it now, before building images.
```bash
sudo systemctl stop docker docker.socket
sudo fallocate -l 200G /var/docker-xfs.img
sudo mkfs.xfs /var/docker-xfs.img
sudo mv /var/lib/docker /var/lib/docker.old
sudo mkdir /var/lib/docker
echo '/var/docker-xfs.img /var/lib/docker xfs loop,pquota 0 0' | sudo tee -a /etc/fstab
sudo mount -a
sudo systemctl start docker
sudo docker run --rm --storage-opt size=1G alpine df -h /   # "Size" should say 1.0G
sudo rm -rf /var/lib/docker.old                              # once everything works
```
Then set `CONTAINER_DISK=20G` in the agent's `.env` (step 8). Skip this step and leave
`CONTAINER_DISK` empty if you don't want it.

## 6. A user for the agent + the code
```bash
sudo useradd --system --create-home --shell /bin/bash --groups docker gpurent
sudo mkdir -p /opt/gpurent && sudo chown gpurent: /opt/gpurent
sudo apt install -y git python3-venv
sudo -u gpurent git clone <YOUR-REPO-URL> /opt/gpurent      # or copy the folder over
```
> Being in the `docker` group is equal to root on this machine. Only the agent user gets it;
> renters never do — their containers run as uid 1000 with no capabilities.

## 7. Firewall: no spam from renter containers
```bash
sudo cp /opt/gpurent/agent/deploy/gpurent-firewall.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now gpurent-firewall
sudo iptables -L DOCKER-USER -n | grep -E '25|465|587'       # three REJECT lines
```
Test from a container (should fail / time out):
```bash
sudo docker run --rm alpine sh -c "nc -zw5 smtp.gmail.com 587 && echo OPEN || echo BLOCKED"
```

## 8. Images, host key and agent settings
Build the CUDA notebook image (~7 GB, takes a while) and pull cloudflared:
```bash
sudo -u gpurent docker build -t gpurent/jupyter-cuda:dev /opt/gpurent/templates/jupyter-cuda
sudo -u gpurent docker pull cloudflare/cloudflared:latest
```
On the **backend** (wherever it runs), register this host and copy the printed key:
```bash
python -m app.cli create-host --name rtx3060-home --price 15 --upi yourname@upi
```
Agent settings:
```bash
cd /opt/gpurent/agent
sudo -u gpurent cp .env.example .env
sudo -u gpurent nano .env
```
Set at least:
```
BACKEND_URL=https://<your-backend-address>
HOST_SECRET_KEY=hk_...            # from create-host
AGENT_NAME=rtx3060-home
AGENT_MODE=gpu
CONTAINER_MEMORY=10g              # about 60% of the laptop's RAM
CONTAINER_CPUS=6                  # leave 2 cores for the system
CONTAINER_SHM=2g
CONTAINER_DISK=20G                # only if you did step 5
SNAPSHOT_MINUTES=5
```
```bash
sudo chmod 600 /opt/gpurent/agent/.env
```

## 9. Install and start the agent service
```bash
cd /opt/gpurent/agent
sudo -u gpurent python3 -m venv .venv
sudo -u gpurent .venv/bin/pip install -r requirements.txt
sudo cp deploy/gpurent-agent.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now gpurent-agent
journalctl -u gpurent-agent -f
```
You should see `agent started: mode=gpu gpus=[{'index': 0, 'model': 'RTX 3060 Laptop GPU', 'vram_gb': 6}]`
and `heartbeat ok`. On the website the GPU shows **Available**.

## 10. Test a real GPU booking
Book 1 hour on the website, open the notebook and run:
```python
import torch
print(torch.cuda.is_available(), torch.cuda.get_device_name(0))
x = torch.randn(4096, 4096, device="cuda"); print((x @ x).sum().item())
```
It should print `True RTX 3060 Laptop GPU` and a number.

## Day-to-day
| Task | Command |
|---|---|
| Agent logs | `journalctl -u gpurent-agent -f` |
| Restart agent | `sudo systemctl restart gpurent-agent` |
| What's running | `docker ps` |
| GPU usage | `watch -n1 nvidia-smi` |
| Take host offline for maintenance | stop the agent; running bookings move or get refunded automatically |
| Update code | `cd /opt/gpurent && sudo -u gpurent git pull && sudo systemctl restart gpurent-agent` |

Keep Ubuntu updated (`sudo apt upgrade`) and don't use this laptop for anything else.
