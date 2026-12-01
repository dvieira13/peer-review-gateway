# syntax=docker/dockerfile:1
# Tool: Claude (claude.ai chat, Claude Sonnet 5.5), 2026-11-01, carried over from the Assignment 1 stack
# Prompt Summary: Multi-stage Node 24 Docker build with a non-root runtime image for the gateway.
# AI Contribution: 100%
# Human Modifications: Carried over from the Assignment 1 Dockerfile; the header was reformatted to the Assignment 2 fields. 2026-11-30: added the apk upgrade and npm removal in the runtime stage after the Trivy image scan.
# Verification: Built and run with Docker Compose by the author (smoke test); the image was scanned by Trivy in CI run #34.
# Confidence: Medium. It builds and runs as a non-root user, but the base image is not pinned by digest (see the TODO below).
# Multi-stage build: deps -> build -> prod-deps -> runtime (non-root, minimal)
# TODO(hardening): pin base image by digest (node:${NODE_VERSION}-alpine@sha256:...)

ARG NODE_VERSION=24

# ---- Stage 1: all dependencies (incl. dev) ----
FROM node:${NODE_VERSION}-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

# ---- Stage 2: compile TypeScript ----
FROM deps AS build
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN npm run build

# ---- Stage 3: production dependencies only ----
FROM node:${NODE_VERSION}-alpine AS prod-deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

# ---- Stage 4: runtime ----
FROM node:${NODE_VERSION}-alpine AS runtime
ENV NODE_ENV=production PORT=3000
WORKDIR /app
# Trivy image scan (2026-11-30): upgrade the OS packages (OpenSSL, zlib) and delete npm, which the
# runtime does not use and which carries its own glob and minimatch. Runs as root, before USER node.
RUN apk upgrade --no-cache \
  && rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx
COPY --from=prod-deps --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --chown=node:node package.json ./
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/health || exit 1
CMD ["node", "dist/server.js"]
