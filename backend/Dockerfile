
# ==========================================
# Stage 1: Build TypeScript application
# ==========================================
FROM node:20-bookworm-slim AS builder

WORKDIR /app

COPY package*.json ./

RUN npm ci

COPY . .

RUN npm run build


# ==========================================
# Stage 2: Install production dependencies
# ==========================================
FROM node:20-bookworm-slim AS production-deps

WORKDIR /app

COPY package*.json ./

RUN npm ci --omit=dev \
    && npm cache clean --force


# ==========================================
# Stage 3: Production runtime
# ==========================================
FROM node:20-bookworm-slim AS production

WORKDIR /app

ENV NODE_ENV=production

# Copy production dependencies
COPY --chown=node:node --from=production-deps \
    /app/node_modules ./node_modules

# Copy compiled application
COPY --chown=node:node --from=builder \
    /app/dist ./dist

COPY --chown=node:node package.json ./

# Create temporary upload directory
RUN mkdir -p /app/public/temp \
    && chown -R node:node /app/public

# Run as non-root user
USER node

EXPOSE 4000

# Container health check
HEALTHCHECK --interval=30s \
    --timeout=5s \
    --start-period=30s \
    --retries=3 \
    CMD node -e "fetch('http://127.0.0.1:4000/api/v1/test/test-api').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "dist/index.js"]
