# CUDA Jupyter template: what a renter gets on a real GPU host (RTX 3060).
# Same as jupyter-cpu, but PyTorch is the CUDA build. The pip wheels bring their own CUDA
# libraries; the host only needs the NVIDIA driver + NVIDIA Container Toolkit.
# CUDA 12.8 wheels need NVIDIA driver 570 or newer on the host (check with nvidia-smi).
FROM python:3.12-slim

ARG TORCH_INDEX=https://download.pytorch.org/whl/cu128

ENV PIP_NO_CACHE_DIR=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

RUN pip install "jupyterlab>=4,<5" numpy pandas matplotlib
RUN pip install torch torchvision --index-url ${TORCH_INDEX}

RUN useradd --create-home --uid 1000 --shell /bin/bash student \
 && mkdir /workspace \
 && chown student:student /workspace

USER student
WORKDIR /workspace
EXPOSE 8888

CMD ["jupyter", "lab", \
     "--ip=0.0.0.0", "--port=8888", "--no-browser", \
     "--ServerApp.root_dir=/workspace", \
     "--ServerApp.allow_remote_access=True", \
     "--ServerApp.allow_origin_pat=https://.*\\.trycloudflare\\.com"]
