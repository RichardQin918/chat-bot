import { ChatPanel } from "@/components/chat-panel";

export default function HomePage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-[var(--foreground)]">
          Tell us about your packaging
        </h1>
        <p className="mt-2 text-[var(--muted)]">
          Chat with the assistant, upload artwork or references, and we will save a
          structured draft to your order. When everything required is filled in, you
          can submit.
        </p>
      </div>
      <ChatPanel />
    </div>
  );
}
