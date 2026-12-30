FROM node:22-slim AS base

WORKDIR /app

# Install dependencies (including tsx used to run server.ts cleanly in production)
COPY package.json ./
RUN npm install --no-audit --no-fund

# Copy application source
COPY . .

# Build frontend SPA into /app/dist
RUN npm run build

# Ensure writable data directory and read-only secrets mount point exist for non-root node user
RUN mkdir -p /app/.data /app/secrets && chown -R node:node /app/.data /app/secrets

USER node

ENV NODE_ENV=production
ENV PORT=3000

EXPOSE 3000

CMD ["npx", "tsx", "server.ts"]
