FROM --platform=$BUILDPLATFORM node:24.22.3-bookworm-slim@sha256:873f586f3794f52281bd039bf02c048a0be08fde619338f9941bad1eb6b34530 AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY src ./src
COPY public ./public
RUN npm run build:exports

FROM node:24.22.3-bookworm-slim@sha256:873f586f3794f52281bd039bf02c048a0be08fde619338f9941bad1eb6b34530
WORKDIR /app
ENV NODE_ENV=production WAYHEARTH_DATA_DIR=/var/lib/wayhearth WAYHEARTH_BIND=0.0.0.0 WAYHEARTH_PORT=8787
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && mkdir -p /var/lib/wayhearth && chown node:node /var/lib/wayhearth && chmod 0700 /var/lib/wayhearth
COPY --from=build /app/src ./src
COPY --from=build /app/public ./public
COPY migrations ./migrations
COPY scripts/plan-ops.ts scripts/stay-ops.ts ./scripts/
COPY server ./server
# A private build context can have owner-only modes. Normalize only bundled files.
RUN chmod -R a+rX package.json package-lock.json src public migrations scripts server
USER node
EXPOSE 8787
HEALTHCHECK --interval=15s --timeout=3s --start-period=5s --retries=3 \
  CMD ["node", "-e", "const port=process.env.WAYHEARTH_PORT;const host=new URL(process.env.WAYHEARTH_ORIGIN||'http://127.0.0.1:'+port).host;require('node:http').get({host:'127.0.0.1',port,path:'/healthz',headers:{host}},r=>process.exit(r.statusCode===200?0:1)).on('error',()=>process.exit(1))"]
CMD ["node", "server/server.ts"]
