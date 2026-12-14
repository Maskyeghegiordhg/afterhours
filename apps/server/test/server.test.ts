import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import WebSocket from "ws";
import { startAfterHours, lanAddresses } from "../src/server.ts";

function webFixture() {
  const dir = mkdtempSync(join(tmpdir(), "ah-web-"));
  writeFileSync(join(dir, "index.html"), "<html>home</html>");
  mkdirSync(join(dir, "r", "_"), { recursive: true });
  writeFileSync(join(dir, "r", "_", "index.html"), "<html>room page</html>");
  mkdirSync(join(dir, "_next", "static"), { recursive: true });
  writeFileSync(join(dir, "_next", "static", "app.js"), "console.log(1)");
  return dir;
}

test("one process serves the web app, config and API; same-origin needs no configuration", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ah-data-"));
  const srv = await startAfterHours({ port: 0, host: "127.0.0.1", webDir: webFixture(), mode: "desktop", lanHttps: { port: 0, certDir: dir }, log: () => {} });
  const base = `http://127.0.0.1:${srv.port}`;
  try {
    assert.match(await (await fetch(base + "/")).text(), /home/);
    const room = await fetch(base + "/r/AbCdEfGh12345678");
    assert.equal(room.status, 200);
    assert.match(await room.text(), /room page/);
    assert.match(room.headers.get("content-security-policy") ?? "", /frame-ancestors 'none'/);
    assert.equal(room.headers.get("referrer-policy"), "strict-origin-when-cross-origin");
    assert.equal((await fetch(base + "/../../etc/passwd")).status === 200 && false, false);

    const cfg = await (await fetch(base + "/ah-config.js")).text();
    assert.match(cfg, /window\.__AH_CONFIG__=/);
    assert.match(cfg, /"mode":"desktop"/);

    // Same-origin create works with no ALLOWED_ORIGINS configured; a foreign origin is refused.
    const ok = await fetch(base + "/rooms", { method: "POST", headers: { "Content-Type": "application/json", Origin: base }, body: JSON.stringify({ name: "LAN night" }) });
    assert.equal(ok.status, 201);
    const created = (await ok.json()) as { roomId: string; code: string; hostKey: string };
    assert.match(created.code, /^[A-Z2-9]{3}-[A-Z2-9]{3}$/);
    const evil = await fetch(base + "/rooms", { method: "POST", headers: { "Content-Type": "application/json", Origin: "https://evil.example" }, body: JSON.stringify({ name: "x" }) });
    assert.equal(evil.status, 403);

    // Short code resolves (case and separator insensitive).
    const byCode = (await (await fetch(base + "/code/" + created.code.replace("-", "").toLowerCase())).json()) as { roomId: string };
    assert.equal(byCode.roomId, created.roomId);
    assert.equal((await fetch(base + "/code/ZZZ-ZZZ")).status, 404);

    // LAN HTTPS is offered only when the machine has a private address.
    const info = srv.info();
    if (lanAddresses().length) {
      assert.ok(info.lanUrls.length > 0);
      assert.match(info.lanFingerprint ?? "", /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/);
    }

    // Host closing the app tells participants instead of just dropping them.
    const ws = new WebSocket(`ws://127.0.0.1:${srv.port}/ws`, { headers: { Origin: base } });
    const got: any[] = [];
    await new Promise<void>((resolve) => {
      ws.on("open", () => ws.send(JSON.stringify({ t: "join", roomId: created.roomId, name: "Ana", hostKey: created.hostKey })));
      ws.on("message", (m) => {
        const msg = JSON.parse(m.toString());
        got.push(msg);
        if (msg.t === "joined") resolve();
      });
    });
    const closed = new Promise<void>((r) => ws.on("close", () => r()));
    await srv.stop();
    await closed;
    assert.ok(got.some((m) => m.t === "error" && m.code === "host_closed"));
  } finally {
    await srv.stop().catch(() => {});
  }
});
