"use client";

import { useChat } from "ai/react";
import { useCallback, useEffect, useState } from "react";
import { FileUploadWidget } from "@/components/file-upload-widget";

function readSessionId(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem("packaging_session_id");
}

function writeSessionId(id: string) {
  window.localStorage.setItem("packaging_session_id", id);
}

export function ChatPanel() {
  const [sessionId, setSessionId] = useState<string | null>(null);

  useEffect(() => {
    const stored = readSessionId();
    if (stored) {
      setSessionId(stored);
      return;
    }
    void fetch(`/api/session`)
      .then((r) => r.json())
      .then((data: { sessionId?: string }) => {
        if (data.sessionId) {
          writeSessionId(data.sessionId);
          setSessionId(data.sessionId);
        }
      })
      .catch(() => {});
  }, []);

  const { messages, input, setInput, append, status, error } = useChat({
    api: "/api/chat",
    body: { sessionId },
    streamProtocol: "data",
    onResponse: (res) => {
      const sid = res.headers.get("X-Session-Id");
      if (sid) {
        writeSessionId(sid);
        setSessionId(sid);
      }
    },
  });

  const busy = status === "streaming" || status === "submitted";

  const onSubmit = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      if (!sessionId || !input.trim() || busy) return;
      void append({ role: "user", content: input.trim() });
      setInput("");
    },
    [append, busy, input, sessionId, setInput],
  );

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-[var(--border)] bg-white shadow-sm">
        <div className="max-h-[min(28rem,55vh)] space-y-4 overflow-y-auto p-4">
          {!sessionId && (
            <p className="text-sm text-[var(--muted)]">Starting session…</p>
          )}
          {sessionId && messages.length === 0 && (
            <p className="text-sm text-[var(--muted)]">
              Start by describing your packaging project, or say hi and the assistant
              will guide you.
            </p>
          )}
          {messages.map((m) => (
            <div
              key={m.id}
              className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}
            >
              <div
                className={`max-w-[85%] rounded-2xl px-4 py-2 text-sm leading-relaxed ${
                  m.role === "user"
                    ? "bg-[var(--accent)] text-white"
                    : "bg-[var(--accent-soft)] text-[var(--foreground)]"
                }`}
              >
                {m.parts?.length
                  ? m.parts.map((part, i) => {
                      if (part.type === "text") {
                        return (
                          <span key={i} className="whitespace-pre-wrap">
                            {part.text}
                          </span>
                        );
                      }
                      return null;
                    })
                  : "content" in m && typeof m.content === "string"
                    ? (
                        <span className="whitespace-pre-wrap">{m.content}</span>
                      )
                    : null}
              </div>
            </div>
          ))}
        </div>
        <form
          onSubmit={onSubmit}
          className="flex gap-2 border-t border-[var(--border)] p-3"
        >
          <input
            className="min-w-0 flex-1 rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm outline-none ring-[var(--accent)] focus:ring-2"
            placeholder="Type your message…"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            disabled={busy}
            aria-label="Message"
          />
          <button
            type="submit"
            disabled={busy || !sessionId || !input.trim()}
            className="rounded-xl bg-[var(--accent)] px-4 py-2 text-sm font-medium text-white disabled:opacity-40"
          >
            Send
          </button>
        </form>
      </div>

      {error && (
        <p className="text-sm text-red-600" role="alert">
          {error.message}
        </p>
      )}

      <FileUploadWidget sessionId={sessionId} />

      {sessionId && (
        <p className="text-xs text-[var(--muted)]">
          Session saved on this device. After you submit, open your order status from
          the link the assistant provides.
        </p>
      )}
    </div>
  );
}
