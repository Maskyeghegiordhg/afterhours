/**
 * Wire protocol shared by the AfterHours web client and the signalling server.
 * Every client → server message is validated with zod on the server.
 */
import { z } from "zod";

export const LIMITS = {
  maxNameLength: 32,
  maxRoomNameLength: 48,
  maxChatLength: 2000,
  maxRoomSize: 8,
  maxQueue: 100,
  chatHistory: 200,
} as const;

const name = z.string().trim().min(1).max(LIMITS.maxNameLength);
const id = z.string().min(1).max(64);

export const ReactionEmojis = ["❤️", "😂", "😮", "😢", "🔥", "👏", "🎉", "💀"] as const;

/* ---------- Media sources for the shared stage ---------- */

export const MediaSource = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("youtube"), videoId: z.string().regex(/^[\w-]{11}$/), title: z.string().max(200).optional() }),
  z.object({
    kind: z.literal("local"),
    /** Fingerprint of the file every participant must open themselves. */
    fingerprint: z.string().max(128),
    fileName: z.string().max(200),
    size: z.number().int().nonnegative(),
  }),
]);
export type MediaSource = z.infer<typeof MediaSource>;

export interface QueueItem {
  id: string;
  source: MediaSource;
  addedBy: string;
  votes: string[];
}

/** Authoritative playback state. Position is valid at `updatedAt` (server clock, ms). */
export interface PlaybackState {
  source: MediaSource | null;
  playing: boolean;
  position: number;
  rate: number;
  updatedAt: number;
  autoplay: boolean;
}

export function expectedPosition(pb: PlaybackState, serverNow: number): number {
  if (!pb.playing) return pb.position;
  return pb.position + ((serverNow - pb.updatedAt) / 1000) * pb.rate;
}

/* ---------- Room / peers ---------- */

export type StreamKind = "camera" | "screen";

export interface PeerInfo {
  id: string;
  name: string;
  isHost: boolean;
  mic: boolean;
  cam: boolean;
  screen: boolean;
  /** streamId → kind, so receivers can tell camera tracks from screen tracks */
  streams: Record<string, StreamKind>;
  connected: boolean;
}

export interface RoomSettings {
  name: string;
  locked: boolean;
  waitingRoom: boolean;
  hasPassword: boolean;
  everyoneControlsPlayback: boolean;
  persistent: boolean;
  keepChat: boolean;
}

export interface ChatMessage {
  id: string;
  from: string;
  fromName: string;
  text: string;
  ts: number;
  replyTo?: string;
  edited?: boolean;
  deleted?: boolean;
  reactions: Record<string, string[]>;
  pinned?: boolean;
  system?: boolean;
}

/* ---------- Client → server ---------- */

export const ClientMsg = z.discriminatedUnion("t", [
  z.object({
    t: z.literal("join"),
    roomId: id,
    name,
    password: z.string().max(128).optional(),
    hostKey: z.string().max(128).optional(),
    resumeToken: z.string().max(512).optional(),
  }),
  z.object({ t: z.literal("ping"), c: z.number() }),
  z.object({ t: z.literal("signal"), to: id, data: z.unknown() }),
  z.object({
    t: z.literal("media"),
    mic: z.boolean(),
    cam: z.boolean(),
    screen: z.boolean(),
    streams: z.record(z.enum(["camera", "screen"])).refine((r) => Object.keys(r).length <= 6),
  }),
  z.object({ t: z.literal("chat"), text: z.string().trim().min(1).max(LIMITS.maxChatLength), replyTo: id.optional() }),
  z.object({ t: z.literal("chat-edit"), id, text: z.string().trim().min(1).max(LIMITS.maxChatLength) }),
  z.object({ t: z.literal("chat-delete"), id }),
  z.object({ t: z.literal("chat-react"), id, emoji: z.string().min(1).max(8) }),
  z.object({ t: z.literal("chat-pin"), id, pinned: z.boolean() }),
  z.object({ t: z.literal("typing"), typing: z.boolean() }),
  z.object({ t: z.literal("reaction"), emoji: z.enum(ReactionEmojis) }),
  z.object({ t: z.literal("pb-load"), source: MediaSource }),
  z.object({ t: z.literal("pb-play"), position: z.number().nonnegative() }),
  z.object({ t: z.literal("pb-pause"), position: z.number().nonnegative() }),
  z.object({ t: z.literal("pb-seek"), position: z.number().nonnegative() }),
  z.object({ t: z.literal("pb-rate"), rate: z.number().min(0.25).max(2) }),
  z.object({ t: z.literal("pb-ended") }),
  z.object({ t: z.literal("pb-autoplay"), autoplay: z.boolean() }),
  z.object({ t: z.literal("q-add"), source: MediaSource }),
  z.object({ t: z.literal("q-remove"), id }),
  z.object({ t: z.literal("q-move"), id, to: z.number().int().nonnegative() }),
  z.object({ t: z.literal("q-vote"), id }),
  z.object({ t: z.literal("q-next") }),
  z.object({ t: z.literal("host-admit"), peerId: id }),
  z.object({ t: z.literal("host-reject"), peerId: id }),
  z.object({ t: z.literal("host-kick"), peerId: id }),
  z.object({ t: z.literal("host-transfer"), peerId: id }),
  z.object({
    t: z.literal("host-settings"),
    name: z.string().trim().min(1).max(LIMITS.maxRoomNameLength).optional(),
    locked: z.boolean().optional(),
    waitingRoom: z.boolean().optional(),
    everyoneControlsPlayback: z.boolean().optional(),
  }),
  z.object({ t: z.literal("leave") }),
]);
export type ClientMsg = z.infer<typeof ClientMsg>;

/* ---------- Server → client ---------- */

export type ErrorCode =
  | "not_found"
  | "full"
  | "locked"
  | "bad_password"
  | "rejected"
  | "kicked"
  | "rate_limited"
  | "invalid"
  | "forbidden"
  | "expired";

export type ServerMsg =
  | {
      t: "joined";
      you: string;
      resumeToken: string;
      settings: RoomSettings;
      peers: PeerInfo[];
      chat: ChatMessage[];
      playback: PlaybackState;
      queue: QueueItem[];
      serverTime: number;
    }
  | { t: "waiting" }
  | { t: "pong"; c: number; s: number }
  | { t: "error"; code: ErrorCode; message?: string; fatal?: boolean }
  | { t: "peer-join"; peer: PeerInfo }
  | { t: "peer-update"; peer: PeerInfo }
  | { t: "peer-leave"; id: string }
  | { t: "signal"; from: string; data: unknown }
  | { t: "settings"; settings: RoomSettings }
  | { t: "waiting-list"; waiting: { id: string; name: string }[] }
  | { t: "chat"; message: ChatMessage }
  | { t: "chat-update"; message: ChatMessage }
  | { t: "typing"; id: string; typing: boolean }
  | { t: "reaction"; from: string; emoji: string }
  | { t: "playback"; playback: PlaybackState; by?: string; action?: string }
  | { t: "queue"; queue: QueueItem[] };

/* ---------- HTTP API ---------- */

export const CreateRoomBody = z.object({
  name: z.string().trim().min(1).max(LIMITS.maxRoomNameLength),
  password: z.string().max(128).optional(),
  waitingRoom: z.boolean().default(false),
  persistent: z.boolean().default(false),
  keepChat: z.boolean().default(true),
});
export type CreateRoomBody = z.input<typeof CreateRoomBody>;

export interface CreateRoomResponse {
  roomId: string;
  hostKey: string;
}

export interface RoomPreview {
  roomId: string;
  name: string;
  hasPassword: boolean;
  waitingRoom: boolean;
  locked: boolean;
  participants: number;
  maxParticipants: number;
}
