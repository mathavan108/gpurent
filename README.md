# GPU Rental Marketplace — Phase 1

Students rent a GPU by the hour and get a private Jupyter notebook in their browser.
See `CLAUDE.md` for the full product rules and milestones.

```
agent/      host agent (Python)          — Milestone 2
backend/    API (FastAPI + Supabase)     — Milestone 3
web/        website (Next.js)            — Milestone 4
templates/  Docker images renters get    — jupyter-cpu now
scripts/    helper scripts (run in WSL)
```

---

## 1. One-time setup (Windows laptop)

### 1.1 WSL2 + Ubuntu
In **PowerShell as Administrator**:
```powershell
wsl --install -d Ubuntu
```
Restart, open "Ubuntu" from the Start menu, create a Linux username + password.
Check it is version 2: `wsl -l -v` (VERSION column should be 2).

Then inside Ubuntu, update packages:
```bash
sudo apt update && sudo apt upgrade -y
sudo apt install -y git curl openssl
```

### 1.2 Docker Desktop
1. Install Docker Desktop for Windows (https://www.docker.com/products/docker-desktop/).
2. Settings → General → "Use the WSL 2 based engine" ON.
3. Settings → Resources → WSL integration → turn ON **Ubuntu** → Apply & restart.
4. Test in Ubuntu:
   ```bash
   docker run --rm hello-world
   ```

### 1.3 Python (for agent + backend, from Milestone 2)
Ubuntu already ships Python 3. Add venv + pip:
```bash
sudo apt install -y python3 python3-venv python3-pip
python3 --version      # 3.10 or newer is fine
```

### 1.4 Node.js (for the website, from Milestone 4)
Install with nvm (Node Version Manager):
```bash
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.3/install.sh | bash
source ~/.bashrc
nvm install --lts
node -v && npm -v
```

### 1.5 Get to the project inside WSL
The repo is at `C:\folder1`, which WSL sees as `/mnt/c/folder1`:
```bash
cd /mnt/c/folder1
```

---

## 2. Milestone 1 — Jupyter in a container, reachable from your phone

What happens when you run `scripts/start-notebook.sh`:
1. Builds the image `templates/jupyter-cpu` (Python + JupyterLab + CPU PyTorch). First build takes a few minutes.
2. Creates a private Docker network for this session.
3. Starts Jupyter with a **random token**, as a non-root user, with memory/CPU/process limits
   and no ports opened on your laptop.
4. Starts **cloudflared** (as a container) on the same network → you get a public
   `https://xxxx.trycloudflare.com` address. No Cloudflare account needed.
5. Prints the full link (address + token).

```bash
cd /mnt/c/folder1
bash scripts/start-notebook.sh          # session name "demo"
bash scripts/stop-notebook.sh           # stop + delete it
```

You can run several at once by giving a name: `bash scripts/start-notebook.sh alice`,
`bash scripts/stop-notebook.sh alice`.

Useful commands:
```bash
docker ps                               # what's running
docker logs nb-demo                     # Jupyter logs
docker logs tunnel-demo                 # cloudflared logs
docker stats --no-stream                # memory / CPU used by each container
```

### Blocking email ports (host setup)
`scripts/block-smtp.sh` adds a firewall rule so renter containers can't send spam on ports
25/465/587. It is meant for the real Ubuntu GPU host (Milestone 7). On Docker Desktop the rule
lives in Docker's own VM, so it may not apply there.

---

## Secrets
Copy `.env.example` to `.env` when a milestone needs keys. `.env` is git-ignored — never commit it.
