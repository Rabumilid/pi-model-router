# Sandbox for running Pi by hand (smoke tests, the mid-run model-change test, /route demos).
# Pi has no permission prompts; run it here, never on a machine holding other credentials.
FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates python3 && rm -rf /var/lib/apt/lists/*
RUN npm install -g --ignore-scripts @earendil-works/pi-coding-agent@1.8.0 && pi --version
RUN useradd -m dev
USER dev
WORKDIR /work
