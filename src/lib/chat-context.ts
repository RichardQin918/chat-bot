import { generateText, type Message } from "ai";
import { openai } from "@ai-sdk/openai";
import { getSupabaseAdmin } from "@/lib/supabase-server";

export const MAX_ACTIVE_MESSAGE_COUNT = 12;
export const MAX_ACTIVE_TOKEN_ESTIMATE = 2800;
export const KEEP_ACTIVE_MESSAGES = 8;
export const MERGE_MAX_CHARS = 25;
export const MERGE_WINDOW_MS = 30_000;

export function extractLastUserMessage(messages: Message[]): string | null {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.role !== "user") continue;
    const c = m.content;
    if (typeof c === "string" && c.trim()) return c;
    if (Array.isArray(c)) {
      const text = c
        .map((part) => {
          if (typeof part === "object" && part && "text" in part) {
            return String((part as { text?: string }).text ?? "");
          }
          return "";
        })
        .join("");
      if (text.trim()) return text;
    }
  }
  return null;
}

export function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

export type MessageImportance = "critical" | "useful" | "filler";

export function classifyUserMessageImportance(content: string): MessageImportance {
  const t = content.trim();
  const lower = t.toLowerCase();
  if (
    /^(ok|k|thanks?|thank you|yes|yeah|yep|yup|no|nope|sure|uh huh|mhm)\.?$/i.test(
      lower,
    ) ||
    /^(sounds good|got it|perfect|great|awesome|cool)\.?$/i.test(lower)
  ) {
    return "filler";
  }
  if (t.length < 4) return "filler";
  if (
    /\d{3,}/.test(t) ||
    /@\S+\.\S+/.test(t) ||
    /\d{4}-\d{2}-\d{2}/.test(t) ||
    /\d{1,2}\/\d{1,2}(\/\d{2,4})?/.test(t)
  ) {
    return "critical";
  }
  if (
    /deadline|quantity|units?|pcs|pieces|rush|urgent|budget|dimensions?|cm\b|mm\b|inch|artwork|dieline|pouch|box|label/i.test(
      t,
    )
  ) {
    return "critical";
  }
  return "useful";
}

export function classifyAssistantPersistence(text: string): {
  store: boolean;
  active_context: boolean;
  is_filler: boolean;
} {
  const s = text.trim();
  if (!s) return { store: false, active_context: false, is_filler: true };
  const lower = s.toLowerCase();
  if (s.length <= 120) {
    if (
      /^(hi|hello|hey)[!.]?$/i.test(lower) ||
      /^(thanks|thank you|got it|ok|okay|sounds good|great|perfect|sure)\.?$/i.test(
        lower,
      ) ||
      /^one (more )?question/i.test(lower) ||
      /^please upload/i.test(lower)
    ) {
      return { store: true, active_context: false, is_filler: true };
    }
  }
  return { store: true, active_context: true, is_filler: false };
}

export async function ingestUserMessage(
  sessionId: string,
  content: string,
): Promise<{ tailForModel: string }> {
  const sb = getSupabaseAdmin();
  const trimmed = content.trim();
  if (!trimmed) return { tailForModel: "" };

  const { data: newest } = await sb
    .from("chat_messages")
    .select("role, content, created_at")
    .eq("session_id", sessionId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (newest?.role === "user" && newest.content.trim() === trimmed) {
    const age = Date.now() - new Date(newest.created_at).getTime();
    if (age < 4000) {
      return { tailForModel: trimmed };
    }
  }

  const importance = classifyUserMessageImportance(trimmed);
  const tokens = estimateTokens(trimmed);
  const activeForContext = importance !== "filler";

  const { data: lastUser } = await sb
    .from("chat_messages")
    .select("id, content, created_at, message_importance")
    .eq("session_id", sessionId)
    .eq("role", "user")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  const now = Date.now();
  if (
    lastUser?.created_at &&
    lastUser.content.length < MERGE_MAX_CHARS &&
    trimmed.length < MERGE_MAX_CHARS &&
    now - new Date(lastUser.created_at).getTime() < MERGE_WINDOW_MS
  ) {
    const merged = `${lastUser.content.trim()}, ${trimmed}`;
    const mergedImportance: MessageImportance =
      classifyUserMessageImportance(merged);
    const mergedActive = mergedImportance !== "filler";
    await sb
      .from("chat_messages")
      .update({
        content: merged,
        token_estimate: estimateTokens(merged),
        message_importance: mergedImportance,
        active_context: mergedActive,
        is_filler: mergedImportance === "filler",
      })
      .eq("id", lastUser.id);
    return { tailForModel: merged };
  }

  await sb.from("chat_messages").insert({
    session_id: sessionId,
    role: "user",
    content: trimmed,
    token_estimate: tokens,
    active_context: activeForContext,
    is_filler: importance === "filler",
    message_importance: importance,
  });

  return { tailForModel: trimmed };
}

export type DbChatRow = {
  id: number;
  role: string;
  content: string;
  token_estimate: number | null;
};

export async function loadActiveMessagesForModel(
  sessionId: string,
  limit: number,
): Promise<DbChatRow[]> {
  const sb = getSupabaseAdmin();
  const { data, error } = await sb
    .from("chat_messages")
    .select("id, role, content, token_estimate")
    .eq("session_id", sessionId)
    .eq("active_context", true)
    .in("role", ["user", "assistant"])
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error) throw error;
  const rows = (data ?? []) as DbChatRow[];
  return rows.reverse();
}

export async function loadLatestSummary(
  sessionId: string,
): Promise<string | null> {
  const sb = getSupabaseAdmin();
  const { data } = await sb
    .from("chat_summaries")
    .select("summary")
    .eq("session_id", sessionId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return data?.summary ?? null;
}

function sumTokenEstimates(rows: DbChatRow[]): number {
  return rows.reduce(
    (s, m) => s + (m.token_estimate ?? estimateTokens(m.content)),
    0,
  );
}

export async function maybeArchiveAndSummarize(sessionId: string): Promise<void> {
  const sb = getSupabaseAdmin();
  const { data: active, error } = await sb
    .from("chat_messages")
    .select("id, role, content, token_estimate")
    .eq("session_id", sessionId)
    .eq("active_context", true)
    .in("role", ["user", "assistant"])
    .order("created_at", { ascending: true });

  if (error || !active?.length) return;

  const rows = active as DbChatRow[];
  const n = rows.length;
  const tokens = sumTokenEstimates(rows);

  let targetKeep = KEEP_ACTIVE_MESSAGES;
  if (n > MAX_ACTIVE_MESSAGE_COUNT) {
    targetKeep = KEEP_ACTIVE_MESSAGES;
  } else if (tokens > MAX_ACTIVE_TOKEN_ESTIMATE) {
    targetKeep = Math.max(3, n - 2);
  } else {
    return;
  }

  const archiveCount = Math.max(0, n - targetKeep);
  if (archiveCount <= 0) return;

  const victims = rows.slice(0, archiveCount);
  const victimIds = victims.map((v) => v.id);
  const segment = victims.map((m) => `${m.role}: ${m.content}`).join("\n");

  const prev = await loadLatestSummary(sessionId);
  let newSummary: string;
  try {
    const { text } = await generateText({
      model: openai("gpt-4o-mini"),
      prompt: `You compress chat history for a packaging sales assistant. Merge facts only; drop filler and duplicate confirmations.

Previous summary (may be empty):
${prev ?? "(none)"}

New segment to fold in:
${segment}

Write an updated short summary (under 200 words) covering: packaging intent, product, qty, deadlines, materials, artwork state, open gaps.`,
    });
    newSummary = text.trim() || prev || segment.slice(0, 500);
  } catch {
    newSummary = [prev, segment].filter(Boolean).join("\n---\n").slice(0, 2000);
  }

  const coveredUntil = victims[victims.length - 1]?.id;

  await sb.from("chat_summaries").insert({
    session_id: sessionId,
    summary: newSummary,
    covered_until_message_id: coveredUntil ?? null,
  });

  await sb
    .from("chat_messages")
    .update({ active_context: false })
    .in("id", victimIds);

  await sb
    .from("order_drafts")
    .update({ summary: newSummary, updated_at: new Date().toISOString() })
    .eq("session_id", sessionId);
}

export function buildCoreMessagesFromWindow(
  recent: DbChatRow[],
  tailForModel: string,
): { role: "user" | "assistant"; content: string }[] {
  const out: { role: "user" | "assistant"; content: string }[] = [];
  for (const m of recent) {
    if (m.role !== "user" && m.role !== "assistant") continue;
    out.push({ role: m.role as "user" | "assistant", content: m.content });
  }
  const last = out[out.length - 1];
  const tail = tailForModel.trim();
  if (!tail) return out;
  if (last?.role === "user" && last.content.trim() === tail) return out;
  out.push({ role: "user", content: tail });
  return out;
}

export async function persistAssistantTurn(
  sessionId: string,
  text: string,
): Promise<void> {
  const trimmed = text.trim();
  if (!trimmed) return;
  const { store, active_context, is_filler } = classifyAssistantPersistence(trimmed);
  if (!store) return;
  const sb = getSupabaseAdmin();
  await sb.from("chat_messages").insert({
    session_id: sessionId,
    role: "assistant",
    content: trimmed,
    token_estimate: estimateTokens(trimmed),
    active_context,
    is_filler,
    message_importance: is_filler ? "filler" : "useful",
  });
}
