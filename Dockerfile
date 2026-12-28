# syntax=docker/dockerfile:1
# Relapse — single container that builds the web SPA and serves it from the
# Fastify API. Runs fully offline (no API keys) so the demo can never break.
FROM node:22-alpine

WORKDIR /app

# Install workspace dependencies first for better layer caching. Every
# workspace manifest must be present or `npm ci` refuses the out-of-sync lockfile.
COPY package.json package-lock.json ./
COPY server/package.json ./server/
COPY web/package.json ./web/
COPY packages/sdk/package.json ./packages/sdk/
RUN npm ci

# Copy the rest of the source and build the SPA into web/dist.
COPY . .
RUN npm run build

ENV NODE_ENV=production
ENV PORT=8787
EXPOSE 8787

# Fastify serves the API *and* the built SPA (web/dist) on a single port.
CMD ["npm", "start"]
