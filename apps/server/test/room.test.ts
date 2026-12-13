import { test } from "node:test";
import assert from "node:assert/strict";
import type { ServerMsg } from "@afterhours/protocol";
import { Room, type Conn } from "../src/room.ts";

const SECRET = "test-secret";

function fakeConn() {
  const inbox: ServerMsg[] = [];
  const conn: Conn & { inbox: ServerMsg[]; closed?: number } = {
    inbox,
    send: (m) => inbox.push(m),
    close(code) {
      conn.closed = code;
    },
  };
  return conn;
}
const last = (c: { inbox: ServerMsg[] }, t: ServerMsg["t"]) => [...c.inbox].reverse().find((m) => m.t === t) as any;

test("host key makes the creator host; guests join and see each other", () => {
  const room = new Room(SECRET, { name: "Movie night", waitingRoom: false, persistent: false, keepChat: true });
  const a = fakeConn();
  room.join(a, { t: "join", roomId: room.id, name: "Ana", hostKey: room.hostKey });
  const joinedA = last(a, "joined");
  assert.ok(joinedA);
  assert.equal(room.hostId, joinedA.you);

  const b = fakeConn();
  room.join(b, { t: "join", roomId: room.id, name: "Ben" });
  assert.equal(last(b, "joined").peers.length, 2);
  assert.equal(last(a, "peer-join").peer.name, "Ben");
});

test("password, lock and capacity are enforced server-side", () => {
  const room = new Room(SECRET, { name: "x", password: "hunter2", waitingRoom: false, persistent: false, keepChat: true }, 2);
  const bad = fakeConn();
  room.join(bad, { t: "join", roomId: room.id, name: "Eve", password: "nope" });
  assert.equal(last(bad, "error").code, "bad_password");

  const ok = fakeConn();
  room.join(ok, { t: "join", roomId: room.id, name: "Ana", password: "hunter2" });
  assert.ok(last(ok, "joined"));

  room.handle(ok, { t: "host-settings", locked: true });
  const locked = fakeConn();
  room.join(locked, { t: "join", roomId: room.id, name: "Ben", password: "hunter2" });
  assert.equal(last(locked, "error").code, "locked");

  room.handle(ok, { t: "host-settings", locked: false });
  room.join(fakeConn(), { t: "join", roomId: room.id, name: "Cy", password: "hunter2" });
  const full = fakeConn();
  room.join(full, { t: "join", roomId: room.id, name: "Dee", password: "hunter2" });
  assert.equal(last(full, "error").code, "full");
});

test("waiting room: guest waits until the host admits them", () => {
  const room = new Room(SECRET, { name: "x", waitingRoom: true, persistent: false, keepChat: true });
  const host = fakeConn();
  room.join(host, { t: "join", roomId: room.id, name: "Host", hostKey: room.hostKey });
  const guest = fakeConn();
  room.join(guest, { t: "join", roomId: room.id, name: "Guest" });
  assert.ok(last(guest, "waiting"));
  const list = last(host, "waiting-list");
  assert.equal(list.waiting[0].name, "Guest");
  // a waiting guest cannot chat
  room.handle(guest, { t: "chat", text: "let me in" });
  assert.equal(room.chat.filter((c) => !c.system).length, 0);
  room.handle(host, { t: "host-admit", peerId: list.waiting[0].id });
  assert.ok(last(guest, "joined"));
});

test("resume token reattaches the same participant within the grace period", () => {
  const room = new Room(SECRET, { name: "x", waitingRoom: true, persistent: false, keepChat: true });
  const host = fakeConn();
  room.join(host, { t: "join", roomId: room.id, name: "Host", hostKey: room.hostKey });
  const j = last(host, "joined");
  room.disconnect(host);
  assert.equal(room.members.get(j.you)!.info.connected, false);
  const again = fakeConn();
  room.join(again, { t: "join", roomId: room.id, name: "Host", resumeToken: j.resumeToken });
  const j2 = last(again, "joined");
  assert.equal(j2.you, j.you);
  assert.equal(room.hostId, j.you, "host privileges survive reconnect");
  // forged token is ignored and falls into the waiting room
  const forged = fakeConn();
  room.join(forged, { t: "join", roomId: room.id, name: "Eve", resumeToken: j.resumeToken.slice(0, -2) + "xx" });
  assert.ok(last(forged, "waiting"));
});

test("host transfer, kick, and automatic host handover", () => {
  const room = new Room(SECRET, { name: "x", waitingRoom: false, persistent: false, keepChat: true });
  const a = fakeConn(), b = fakeConn(), c = fakeConn();
  room.join(a, { t: "join", roomId: room.id, name: "A", hostKey: room.hostKey });
  room.join(b, { t: "join", roomId: room.id, name: "B" });
  room.join(c, { t: "join", roomId: room.id, name: "C" });
  const [ida, idb, idc] = [a, b, c].map((x) => last(x, "joined").you);
  room.handle(b, { t: "host-kick", peerId: idc });
  assert.equal(last(b, "error").code, "forbidden");
  room.handle(a, { t: "host-transfer", peerId: idb });
  assert.equal(room.hostId, idb);
  room.handle(b, { t: "host-kick", peerId: idc });
  assert.equal(c.closed, 4002);
  assert.ok(!room.members.has(idc));
  room.remove(idb);
  assert.equal(room.hostId, ida);
});

test("playback state and voted queue", () => {
  const room = new Room(SECRET, { name: "x", waitingRoom: false, persistent: false, keepChat: true });
  const a = fakeConn();
  room.join(a, { t: "join", roomId: room.id, name: "A", hostKey: room.hostKey });
  room.handle(a, { t: "q-add", source: { kind: "youtube", videoId: "dQw4w9WgXcQ" } });
  assert.equal(room.playback.source?.kind, "youtube");
  assert.equal(room.playback.playing, true);
  room.handle(a, { t: "pb-pause", position: 42 });
  assert.equal(room.playback.playing, false);
  assert.equal(room.playback.position, 42);
  room.handle(a, { t: "q-add", source: { kind: "youtube", videoId: "aaaaaaaaaaa" } });
  room.handle(a, { t: "q-add", source: { kind: "youtube", videoId: "bbbbbbbbbbb" } });
  room.handle(a, { t: "q-vote", id: room.queue[1]!.id });
  room.handle(a, { t: "q-next" });
  assert.equal((room.playback.source as any).videoId, "bbbbbbbbbbb");
});

test("chat: only the author can edit; reactions toggle", () => {
  const room = new Room(SECRET, { name: "x", waitingRoom: false, persistent: false, keepChat: true });
  const a = fakeConn(), b = fakeConn();
  room.join(a, { t: "join", roomId: room.id, name: "A", hostKey: room.hostKey });
  room.join(b, { t: "join", roomId: room.id, name: "B" });
  room.handle(b, { t: "chat", text: "hi" });
  const msg = room.chat.find((m) => !m.system)!;
  room.handle(a, { t: "chat-edit", id: msg.id, text: "hacked" });
  assert.equal(msg.text, "hi");
  room.handle(b, { t: "chat-edit", id: msg.id, text: "hello" });
  assert.equal(msg.text, "hello");
  room.handle(a, { t: "chat-react", id: msg.id, emoji: "🔥" });
  assert.equal(msg.reactions["🔥"]!.length, 1);
  room.handle(a, { t: "chat-react", id: msg.id, emoji: "🔥" });
  assert.equal(msg.reactions["🔥"], undefined);
});
