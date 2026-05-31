# syntax=docker/dockerfile:1
FROM node:20-slim AS base

ENV NODE_ENV=production \
    PUPPETEER_SKIP_CHROMIUM_DOWNLOAD=false \
    PUPPETEER_CACHE_DIR=/app/.cache/puppeteer

# Chromium runtime deps for Puppeteer (Codeforces scraping + exam PDFs)
RUN apt-get update && apt-get install -y --no-install-recommends \
      ca-certificates fonts-liberation fonts-noto-color-emoji \
      libasound2 libatk-bridge2.0-0 libatk1.0-0 libc6 libcairo2 libcups2 \
      libdbus-1-3 libdrm2 libexpat1 libgbm1 libglib2.0-0 libgtk-3-0 \
      libnspr4 libnss3 libpango-1.0-0 libx11-6 libx11-xcb1 libxcb1 \
      libxcomposite1 libxdamage1 libxext6 libxfixes3 libxrandr2 libxshmfence1 \
      wget xdg-utils \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Install deps (lockfile copied first so Docker can cache the layer)
COPY package.json package-lock.json* ./
RUN mkdir -p /app/.cache/puppeteer \
    && npm ci --omit=dev \
    && npm cache clean --force

# App source
COPY . .

# Run as non-root
RUN chown -R node:node /app
USER node

EXPOSE 3000

CMD ["node", "src/server.js"]
