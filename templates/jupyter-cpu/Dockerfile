# CPU Jupyter template: what a renter gets in dev / fake mode.
# Small Python base + JupyterLab + CPU-only PyTorch. Runs as a normal (non-root) user.
FROM python:3.11-slim

ENV PIP_NO_CACHE_DIR=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

# JupyterLab + common data science libraries
RUN pip install "jupyterlab>=4,<5" numpy pandas matplotlib

# CPU build of PyTorch (~200 MB instead of several GB for the CUDA build)
RUN pip install torch --index-url https://download.pytorch.org/whl/cpu

# Non-root user "student" (uid 1000). /workspace is where renter files live.
RUN useradd --create-home --uid 1000 --shell /bin/bash student \
 && mkdir /workspace \
 && chown student:student /workspace

USER student
WORKDIR /workspace
EXPOSE 8888

# The access token comes from the JUPYTER_TOKEN environment variable (random per booking).
# allow_remote_access: requests arrive through the tunnel with a non-local Host header.
# allow_origin_pat: only allow browser websocket/API calls from trycloudflare.com pages.
CMD ["jupyter", "lab", \
     "--ip=0.0.0.0", "--port=8888", "--no-browser", \
     "--ServerApp.root_dir=/workspace", \
     "--ServerApp.allow_remote_access=True", \
     "--ServerApp.allow_origin_pat=https://.*\\.trycloudflare\\.com"]
