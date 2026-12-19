# Alternative to Render: one container serving both the game server and the built client
# (same origin, no VITE_SERVER_URL needed). Works on Fly.io, Oracle Cloud, any VPS.
#   docker build -t rift-clash .
#   docker run -p 2567:2567 rift-clash      → http://localhost:2567

# ── build ────────────────────────────────────────────────────────────────────
FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY server/package.json server/
COPY client/package.json client/
RUN npm ci
COPY tsconfig.base.json ./
COPY shared shared
COPY server server
COPY client client
RUN npm run build

# ── runtime ──────────────────────────────────────────────────────────────────
FROM node:22-slim
ENV NODE_ENV=production
ENV PORT=2567
WORKDIR /app
COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY server/package.json server/
COPY client/package.json client/
RUN npm ci --omit=dev && npm cache clean --force
# The server bundle inlines @rift/shared; only external npm packages come from node_modules.
COPY --from=build /app/server/dist server/dist
COPY --from=build /app/client/dist client/dist
USER node
EXPOSE 2567
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||2567)+'/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "--enable-source-maps", "server/dist/index.js"]
