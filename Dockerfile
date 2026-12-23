# syntax=docker/dockerfile:1.7

# ---- Stage 1: Install all deps & build Prisma + tsup bundle ----
FROM oven/bun:1-alpine AS builder
WORKDIR /app

COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --ignore-scripts

COPY prisma.config.ts tsconfig.json tsup.config.ts ./
COPY prisma ./prisma
COPY src ./src

# Prisma 7 reads DATABASE_URL from prisma.config.ts during code generation only
ENV DATABASE_URL="postgresql://dummy:dummy@localhost:5432/dummy"
RUN bunx prisma generate && bunx tsup && rm -f dist/*.map

# ---- Stage 2: Minimal production-only dependencies ----
FROM oven/bun:1-alpine AS prod-deps
WORKDIR /app

COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production --omit=peer --ignore-scripts \
    && rm -rf \
      node_modules/@prisma/client/runtime/*sqlserver* \
      node_modules/@prisma/client/runtime/*cockroachdb* \
      node_modules/@prisma/client/runtime/*mysql* \
      node_modules/@prisma/client/runtime/*sqlite* \
    && find node_modules -type f \( -name "*.d.ts" -o -name "*.d.mts" -o -name "*.map" \) -delete

# ---- Stage 3: Minimal non-root runtime ----
FROM node:22-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production \
    PORT=5000

COPY --from=prod-deps --chown=node:node /app/node_modules ./node_modules
COPY --from=builder --chown=node:node /app/dist ./dist
COPY --from=builder --chown=node:node /app/src/app/templates ./src/app/templates
COPY --from=builder --chown=node:node /app/package.json ./package.json

USER node
EXPOSE 5000

HEALTHCHECK --interval=15s --timeout=5s --start-period=25s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:5000/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "dist/server.js"]
