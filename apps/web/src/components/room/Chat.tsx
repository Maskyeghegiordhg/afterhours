"use client";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import type { ChatMessage } from "@afterhours/protocol";
import { Icon } from "../Icon";
import { hueFor, useSession } from "@/lib/hooks";
import type { Session } from "@/lib/session";

const QUICK = ["❤️", "😂", "🔥", "👍"];

function Linkified({ text, me }: { text: string; me: string }) {
  const parts = text.split(/(https?:\/\/[^\s]+|@\w+)/g);
  return (
    <>
      {parts.map((p, i) =>
        /^https?:\/\//.test(p) ? (
          <a key={i} href={p} target="_blank" rel="noopener noreferrer nofollow" className="text-accent-2 underline decoration-accent-2/30 underline-offset-2 hover:decoration-accent-2">
            {p}
          </a>
        ) : /^@\w+/.test(p) ? (
          <span key={i} className={`rounded px-0.5 font-medium ${p.slice(1).toLowerCase() === me.toLowerCase() ? "bg-accent/25 text-fg" : "text-accent"}`}>
            {p}
          </span>
        ) : (
          <Fragment key={i}>{p}</Fragment>
        ),
      )}
    </>
  );
}

export function Chat({ session }: { session: Session }) {
  const chat = useSession(session, (s) => s.chat);
  const selfId = useSession(session, (s) => s.selfId);
  const isHost = useSession(session, (s) => s.isHost);
  const peers = useSession(session, (s) => s.peers);
  const typing = useSession(session, (s) => s.typing);
  const [text, setText] = useState("");
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [editing, setEditing] = useState<ChatMessage | null>(null);
  const [query, setQuery] = useState<string | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const typingSent = useRef(0);
  const myName = peers[selfId]?.name ?? "";

  const visible = useMemo(() => (query ? chat.filter((m) => !m.system && m.text.toLowerCase().includes(query.toLowerCase())) : chat), [chat, query]);
  const pinned = chat.filter((m) => m.pinned && !m.deleted);
  const typers = Object.entries(typing)
    .filter(([id, at]) => id !== selfId && Date.now() - at < 5000)
    .map(([id]) => peers[id]?.name)
    .filter(Boolean);

  useEffect(() => {
    const el = list.current;
    if (!el) return;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 160;
    if (nearBottom || chat.at(-1)?.from === selfId) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [chat.length, selfId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    session.setChatOpen(true);
    return () => session.setChatOpen(false);
  }, [session]);

  function send() {
    const t = text.trim();
    if (!t) return;
    if (editing) session.editChat(editing.id, t);
    else session.sendChat(t, replyTo?.id);
    setText("");
    setReplyTo(null);
    setEditing(null);
    session.setTyping(false);
    typingSent.current = 0;
  }

  function onType(v: string) {
    setText(v);
    const now = Date.now();
    if (v && now - typingSent.current > 3000) {
      session.setTyping(true);
      typingSent.current = now;
    }
    if (!v) {
      session.setTyping(false);
      typingSent.current = 0;
    }
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2 px-4 pb-2">
        {query === null ? (
          <button onClick={() => setQuery("")} className="ml-auto grid size-8 place-items-center rounded-lg text-fg-3 transition hover:bg-white/5 hover:text-fg" aria-label="Search messages">
            <Icon name="search" size={16} />
          </button>
        ) : (
          <div className="flex flex-1 items-center gap-2 rounded-lg bg-white/[0.04] px-2.5 ring-1 ring-white/[0.06]">
            <Icon name="search" size={15} className="text-fg-3" />
            <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search messages" className="flex-1 bg-transparent py-1.5 text-label outline-none" />
            <button onClick={() => setQuery(null)} aria-label="Close search">
              <Icon name="close" size={14} className="text-fg-3" />
            </button>
          </div>
        )}
      </div>

      {pinned.length > 0 && query === null && (
        <div className="mx-3 mb-2 flex items-start gap-2 rounded-xl bg-accent/10 px-3 py-2 text-label ring-1 ring-accent/20">
          <Icon name="pin" size={14} className="mt-0.5 shrink-0 text-accent" />
          <p className="line-clamp-2 font-normal text-fg-2">
            <span className="font-medium text-fg">{pinned.at(-1)!.fromName}: </span>
            {pinned.at(-1)!.text}
          </p>
        </div>
      )}

      <div ref={list} className="scroll-thin flex-1 space-y-0.5 overflow-y-auto px-2" data-testid="chat-list">
        {visible.map((m, i) => {
          if (m.system)
            return (
              <p key={m.id} className="py-1.5 text-center text-[11px] text-fg-3">
                {m.text}
              </p>
            );
          const prev = visible[i - 1];
          const grouped = prev && !prev.system && prev.from === m.from && m.ts - prev.ts < 120_000 && !m.replyTo;
          const reply = m.replyTo ? chat.find((c) => c.id === m.replyTo) : undefined;
          const mine = m.from === selfId;
          return (
            <motion.div key={m.id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2 }} className={`group relative rounded-xl px-2 py-1 hover:bg-white/[0.03] ${grouped ? "" : "mt-2"}`}>
              {reply && (
                <p className="mb-0.5 ml-1 flex items-center gap-1 truncate text-[11px] text-fg-3">
                  <Icon name="reply" size={11} /> {reply.fromName}: {reply.deleted ? "deleted message" : reply.text}
                </p>
              )}
              {!grouped && (
                <div className="flex items-baseline gap-2">
                  <span className="text-label" style={{ color: `hsl(${hueFor(m.from)} 70% 75%)` }}>
                    {m.fromName}
                  </span>
                  <span className="text-[10px] text-fg-3">{new Date(m.ts).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</span>
                </div>
              )}
              <p className={`whitespace-pre-wrap break-words text-[14px] leading-snug ${m.deleted ? "italic text-fg-3" : "text-fg/90"}`}>
                {m.deleted ? "Message deleted" : <Linkified text={m.text} me={myName} />}
                {m.edited && !m.deleted && <span className="ml-1 text-[10px] text-fg-3">(edited)</span>}
              </p>
              {Object.keys(m.reactions).length > 0 && (
                <div className="mt-1 flex flex-wrap gap-1">
                  {Object.entries(m.reactions).map(([e, ids]) => (
                    <button
                      key={e}
                      onClick={() => session.reactChat(m.id, e)}
                      className={`rounded-full px-1.5 py-0.5 text-[12px] ring-1 transition ${ids.includes(selfId) ? "bg-accent/20 ring-accent/40" : "bg-white/[0.04] ring-white/[0.06]"}`}
                    >
                      {e} <span className="text-fg-2">{ids.length}</span>
                    </button>
                  ))}
                </div>
              )}
              {!m.deleted && (
                <div className="mat-thick absolute -top-3 right-2 z-10 hidden items-center gap-0.5 rounded-lg p-0.5 group-hover:flex">
                  {QUICK.map((e) => (
                    <button key={e} onClick={() => session.reactChat(m.id, e)} className="grid size-7 place-items-center rounded-md text-[14px] transition hover:bg-white/10">
                      {e}
                    </button>
                  ))}
                  <button onClick={() => (setReplyTo(m), input.current?.focus())} className="grid size-7 place-items-center rounded-md text-fg-2 hover:bg-white/10" aria-label="Reply">
                    <Icon name="reply" size={14} />
                  </button>
                  <button onClick={() => session.pinChat(m.id, !m.pinned)} className="grid size-7 place-items-center rounded-md text-fg-2 hover:bg-white/10" aria-label="Pin">
                    <Icon name="pin" size={14} />
                  </button>
                  {mine && (
                    <button onClick={() => (setEditing(m), setText(m.text), input.current?.focus())} className="grid size-7 place-items-center rounded-md text-fg-2 hover:bg-white/10" aria-label="Edit">
                      <Icon name="edit" size={14} />
                    </button>
                  )}
                  {(mine || isHost) && (
                    <button onClick={() => session.deleteChat(m.id)} className="grid size-7 place-items-center rounded-md text-bad/80 hover:bg-white/10" aria-label="Delete">
                      <Icon name="trash" size={14} />
                    </button>
                  )}
                </div>
              )}
            </motion.div>
          );
        })}
        {visible.length === 0 && <p className="pt-10 text-center text-label font-normal text-fg-3">{query ? "No matches" : "Say hello. Messages stay in this room."}</p>}
      </div>

      <div className="h-5 px-4 text-[11px] text-fg-3">
        <AnimatePresence>
          {typers.length > 0 && (
            <motion.span initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
              {typers.join(", ")} {typers.length > 1 ? "are" : "is"} typing…
            </motion.span>
          )}
        </AnimatePresence>
      </div>
      <div className="px-3 pb-3">
        {(replyTo || editing) && (
          <div className="mb-1.5 flex items-center gap-2 rounded-lg bg-white/[0.04] px-3 py-1.5 text-[12px] text-fg-2">
            <Icon name={editing ? "edit" : "reply"} size={12} />
            <span className="flex-1 truncate">{editing ? "Editing message" : `Replying to ${replyTo!.fromName}`}</span>
            <button onClick={() => (setReplyTo(null), setEditing(null), editing && setText(""))} aria-label="Cancel">
              <Icon name="close" size={13} />
            </button>
          </div>
        )}
        <div className="flex items-end gap-2 rounded-2xl bg-white/[0.04] p-1.5 pl-3 ring-1 ring-white/[0.07] focus-within:ring-accent/50">
          <textarea
            ref={input}
            rows={1}
            value={text}
            onChange={(e) => onType(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                send();
              }
              if (e.key === "Escape") (setReplyTo(null), setEditing(null));
            }}
            maxLength={2000}
            placeholder="Message"
            className="max-h-32 min-h-[36px] flex-1 resize-none bg-transparent py-2 text-[14px] outline-none placeholder:text-fg-3"
            aria-label="Message"
            data-testid="chat-input"
          />
          <button onClick={send} disabled={!text.trim()} className="grid size-9 shrink-0 place-items-center rounded-xl bg-fg text-ink-0 transition active:scale-90 disabled:opacity-30" aria-label="Send">
            <Icon name="arrow" size={17} strokeWidth={2} />
          </button>
        </div>
      </div>
    </div>
  );
}
