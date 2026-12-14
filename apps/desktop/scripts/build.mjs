// Bundles the Electron main process (including the embedded room server) and the preload script.
import { build } from "esbuild";
import { cpSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const define = {
  "process.env.AH_UPDATE_REPO": JSON.stringify(process.env.AH_UPDATE_REPO ?? ""),
  "process.env.AH_DEFAULT_SERVER": JSON.stringify(process.env.AH_DEFAULT_SERVER ?? ""),
};
await build({ entryPoints: [join(root, "src/main.ts")], bundle: true, platform: "node", target: "node20", format: "cjs", outfile: join(root, "dist/main.cjs"), external: ["electron"], define, logLevel: "warning" });
await build({ entryPoints: [join(root, "src/preload.ts")], bundle: true, platform: "node", target: "node20", format: "cjs", outfile: join(root, "dist/preload.cjs"), external: ["electron"], logLevel: "warning" });

// The static web app (built with AH_STATIC=1) becomes the app's UI.
const webOut = join(root, "../web/out");
if (!existsSync(webOut)) throw new Error("Build the web app first: AH_STATIC=1 npm run build -w @afterhours/web");
rmSync(join(root, "dist/web"), { recursive: true, force: true });
mkdirSync(join(root, "dist"), { recursive: true });
cpSync(webOut, join(root, "dist/web"), { recursive: true });
cpSync(join(root, "build/icon.png"), join(root, "dist/icon.png"));
console.log("desktop bundle ready");
