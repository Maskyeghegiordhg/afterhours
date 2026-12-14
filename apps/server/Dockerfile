# The website and the room server in one container. Build from the repository root:  docker build -f apps/server/Dockerfile -t afterhours-server .
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages ./packages
COPY apps/server ./apps/server
COPY apps/web ./apps/web
RUN npm ci --ignore-scripts && npm run build -w @afterhours/server \
 && NEXT_PUBLIC_SIGNAL_URL= AH_STATIC=1 npm run build -w @afterhours/web

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production WEB_DIR=/app/web DATA_FILE=/data/rooms.json
COPY --from=build /app/apps/server/dist/server.js ./server.js
COPY --from=build /app/apps/web/out ./web
RUN mkdir -p /data && chown node /data
VOLUME /data
USER node
EXPOSE 8787
CMD ["node", "server.js"]
