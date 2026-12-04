FROM node:24-alpine

WORKDIR /app
ENV NODE_ENV=production PORT=8080 BLOOM_DATA_DIR=/data

RUN mkdir /data && chown node:node /data && chmod 700 /data
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts
COPY server.mjs integrations.mjs integration-settings.mjs immich.mjs timer-service.mjs ./
COPY public/ ./public/
RUN node --check server.mjs && node --check integrations.mjs && node --check integration-settings.mjs && node --check immich.mjs && node --check timer-service.mjs

USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 CMD ["node", "-e", "fetch('http://127.0.0.1:' + process.env.PORT + '/healthz').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "server.mjs"]
