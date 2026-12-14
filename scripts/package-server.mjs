// Builds release/AfterHours-Server-<version>.zip: a one-folder self-hosted server
// (Node 20+), including the web app, start scripts, Dockerfile and example config.
// Usage: npm run build -w @afterhours/server && npm run build:static && node scripts/package-server.mjs
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const version = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version;
const name = `AfterHours-Server-${version}`;
const out = join(root, "release");
const dir = join(out, name);
for (const need of ["apps/server/dist/server.js", "apps/web/out/index.html", "apps/web/out/r/_/index.html"]) {
  if (!existsSync(join(root, need))) throw new Error(`missing ${need}: build the server and the static web app first`);
}
rmSync(dir, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });
cpSync(join(root, "apps/server/dist/server.js"), join(dir, "server.js"));
cpSync(join(root, "apps/web/out"), join(dir, "web"), { recursive: true });
cpSync(join(root, "apps/server/.env.example"), join(dir, ".env.example"));
cpSync(join(root, "LICENSE"), join(dir, "LICENSE"));

writeFileSync(join(dir, "start.sh"), `#!/bin/sh
# AfterHours server. Needs Node.js 20 or newer. Edit settings in .env (see .env.example).
cd "$(dirname "$0")"
[ -f .env ] && set -a && . ./.env && set +a
export WEB_DIR="\${WEB_DIR:-$(pwd)/web}"
export DATA_FILE="\${DATA_FILE:-$(pwd)/data/rooms.json}"
mkdir -p data
exec node server.js
`, { mode: 0o755 });
writeFileSync(join(dir, "start.cmd"), `@echo off
rem AfterHours server. Needs Node.js 20 or newer. Settings: set them below or in your environment.
cd /d "%~dp0"
if "%WEB_DIR%"=="" set WEB_DIR=%~dp0web
if "%DATA_FILE%"=="" set DATA_FILE=%~dp0data\\rooms.json
if not exist data mkdir data
node server.js
`);
writeFileSync(join(dir, "Dockerfile"), `FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production WEB_DIR=/app/web DATA_FILE=/data/rooms.json PORT=8787
COPY server.js ./
COPY web ./web
RUN mkdir -p /data && chown node /data
USER node
VOLUME /data
EXPOSE 8787
CMD ["node", "server.js"]
`);
writeFileSync(join(dir, "README.txt"), `AfterHours server ${version}

Runs your own AfterHours: the website and the room server in one process.

  Linux / macOS:  ./start.sh
  Windows:        start.cmd
  Docker:         docker build -t afterhours . && docker run -p 8787:8787 -v afterhours:/data afterhours

Then open http://localhost:8787. For friends elsewhere, put it behind HTTPS
(a reverse proxy such as Caddy, or a tunnel) and set PUBLIC_URL and ALLOWED_ORIGINS.
Cameras and microphones only work on HTTPS (or localhost).
Full guide: https://github.com/Maskyeghegiordhg/afterhours/blob/main/docs/DEPLOYMENT.md
`);
rmSync(join(out, `${name}.zip`), { force: true });
execFileSync("zip", ["-qr", `${name}.zip`, name], { cwd: out });
console.log(`release/${name}.zip`);
