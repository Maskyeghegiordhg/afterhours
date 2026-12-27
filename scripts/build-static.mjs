// Builds the web app as static files (apps/web/out). A script rather than `AH_STATIC=1 npm …`
// because that syntax doesn't work in the Windows shell.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const { status } = spawnSync("npm run build -w @afterhours/web", {
  cwd: fileURLToPath(new URL("..", import.meta.url)),
  env: { ...process.env, AH_STATIC: "1" },
  stdio: "inherit",
  shell: true,
});
process.exit(status ?? 1);
