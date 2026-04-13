"use client";

import { useCallback, useState } from "react";

type Props = {
  sessionId: string | null;
};

export function FileUploadWidget({ sessionId }: Props) {
  const [status, setStatus] = useState<"idle" | "uploading" | "done" | "error">(
    "idle",
  );
  const [message, setMessage] = useState<string | null>(null);

  const onFile = useCallback(
    async (fileList: FileList | null) => {
      if (!fileList?.length) return;
      if (!sessionId) {
        setStatus("error");
        setMessage("Session is still starting—try again in a moment.");
        return;
      }
      setStatus("uploading");
      setMessage(null);
      try {
        for (const file of Array.from(fileList)) {
          const fd = new FormData();
          fd.append("sessionId", sessionId);
          fd.append("file", file);
          const res = await fetch("/api/upload", { method: "POST", body: fd });
          const data = (await res.json().catch(() => ({}))) as {
            error?: string;
            path?: string;
          };
          if (!res.ok) {
            throw new Error(data.error || res.statusText);
          }
        }
        setStatus("done");
        setMessage("Upload complete. The assistant can see that files were added.");
      } catch (e) {
        setStatus("error");
        setMessage(e instanceof Error ? e.message : "Upload failed");
      }
    },
    [sessionId],
  );

  return (
    <div className="rounded-2xl border border-dashed border-[var(--border)] bg-white/60 p-4">
      <h2 className="text-sm font-medium text-[var(--foreground)]">
        Artwork & references
      </h2>
      <p className="mt-1 text-xs text-[var(--muted)]">
        Logo, dieline, sample images, PDFs — stored in Supabase Storage and linked to
        your order once it exists.
      </p>
      <label className="mt-3 flex cursor-pointer flex-col items-center gap-2 rounded-xl bg-[var(--accent-soft)] px-4 py-6 text-center text-sm text-[var(--accent)] hover:opacity-90">
        <span className="font-medium">
          {sessionId ? "Choose files" : "Preparing session…"}
        </span>
        <input
          type="file"
          className="sr-only"
          multiple
          accept="image/*,.pdf,.svg,.ai,.eps,application/postscript"
          disabled={!sessionId || status === "uploading"}
          onChange={(e) => void onFile(e.target.files)}
        />
      </label>
      {message && (
        <p
          className={`mt-2 text-xs ${status === "error" ? "text-red-600" : "text-[var(--muted)]"}`}
        >
          {message}
        </p>
      )}
    </div>
  );
}
