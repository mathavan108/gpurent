# agent/ — host agent (Milestone 2)

Python program that runs on each GPU host. Every 30 s it sends a heartbeat to the backend,
asks for new jobs, starts/stops Jupyter containers (same steps as `scripts/start-notebook.sh`),
opens a cloudflared tunnel and reports the notebook link + status.

Modes: `fake` (CPU container, pretends to be "RTX 3060, 6GB") and `gpu` (real NVIDIA GPU).
