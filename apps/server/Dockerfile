# Build from the repository root:  docker build -f apps/server/Dockerfile -t afterhours-server .
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages ./packages
COPY apps/server ./apps/server
RUN npm ci --workspace @afterhours/server --include-workspace-root=false --ignore-scripts && npm run build -w @afterhours/server

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/apps/server/dist/server.js ./server.js
USER node
EXPOSE 8787
CMD ["node", "server.js"]
