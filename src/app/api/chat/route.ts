import { openai } from "@ai-sdk/openai";
import { streamText, tool, type Message } from "ai";
import { z } from "zod";
import { buildCompactSystemPrompt } from "@/lib/chat-system-prompt";
import {
  buildCoreMessagesFromWindow,
  extractLastUserMessage,
  ingestUserMessage,
  loadActiveMessagesForModel,
  loadLatestSummary,
  maybeArchiveAndSummarize,
  persistAssistantTurn,
} from "@/lib/chat-context";
import {
  getOrCreateSession,
  loadDraftForSession,
  persistDraft,
  submitOrderFinal,
} from "@/lib/order-db";
import { getSupabaseAdmin } from "@/lib/supabase-server";
import { getMissingRequiredFields, packagingOrderDraftSchema } from "@/lib/order-schema";

export const maxDuration = 60;

const draftPatchSchema = packagingOrderDraftSchema.partial();
const RECENT_TURNS = 8;

export async function POST(req: Request) {
  const openaiKey = process.env.OPENAI_API_KEY;
  if (!openaiKey) {
    return new Response(
      JSON.stringify({ error: "Missing OPENAI_API_KEY" }),
      { status: 500, headers: { "Content-Type": "application/json" } },
    );
  }

  let body: {
    messages?: Message[];
    sessionId?: string | null;
  };
  try {
    body = await req.json();
  } catch {
    return new Response(JSON.stringify({ error: "Invalid JSON" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const { messages, sessionId: clientSessionId } = body;
  if (!messages?.length) {
    return new Response(JSON.stringify({ error: "messages required" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const lastUserText = extractLastUserMessage(messages);
  if (!lastUserText?.trim()) {
    return new Response(
      JSON.stringify({ error: "Last user message required" }),
      { status: 400, headers: { "Content-Type": "application/json" } },
    );
  }

  let session: { id: string; order_id: number | null; customer_id: number | null };
  try {
    session = await getOrCreateSession(clientSessionId ?? undefined);
  } catch (e) {
    console.error(e);
    return new Response(JSON.stringify({ error: "Database error (session)" }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }

  const sessionId = session.id;

  let tailForModel: string;
  try {
    const ingested = await ingestUserMessage(sessionId, lastUserText);
    tailForModel = ingested.tailForModel;
    await maybeArchiveAndSummarize(sessionId);
  } catch (e) {
    console.error(e);
    return new Response(JSON.stringify({ error: "Database error (messages)" }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }

  let draftJson = "{}";
  let conversationSummary: string | null = null;
  let coreMessages: { role: "user" | "assistant"; content: string }[] = [];

  try {
    const [summary, { draft }, recent] = await Promise.all([
      loadLatestSummary(sessionId),
      loadDraftForSession(sessionId),
      loadActiveMessagesForModel(sessionId, RECENT_TURNS),
    ]);
    conversationSummary = summary;
    draftJson = JSON.stringify(draft);
    coreMessages = buildCoreMessagesFromWindow(recent, tailForModel);
  } catch (e) {
    console.error(e);
    return new Response(JSON.stringify({ error: "Database error (context)" }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }

  const system = buildCompactSystemPrompt(draftJson, conversationSummary);

  const result = streamText({
    model: openai("gpt-4o"),
    system,
    messages: coreMessages,
    maxSteps: 8,
    tools: {
      save_draft_order: tool({
        description:
          "Persist extracted packaging fields to the draft order. Pass only fields you learned from the user; omit unknowns.",
        parameters: draftPatchSchema,
        execute: async (patch) => {
          const { orderId, draft } = await persistDraft(sessionId, patch);
          return { ok: true as const, orderId, draft };
        },
      }),
      ask_missing_fields: tool({
        description:
          "Returns which required fields are still missing from the draft so you can ask focused follow-ups.",
        parameters: z.object({}),
        execute: async () => {
          const sb = getSupabaseAdmin();
          const { data: od } = await sb
            .from("order_drafts")
            .select("missing_fields")
            .eq("session_id", sessionId)
            .maybeSingle();
          if (od?.missing_fields && Array.isArray(od.missing_fields)) {
            return { missing_required_fields: od.missing_fields as string[] };
          }
          const { draft } = await loadDraftForSession(sessionId);
          return { missing_required_fields: getMissingRequiredFields(draft) };
        },
      }),
      submit_order: tool({
        description:
          "Submit the order when the customer confirms and all required fields are present. Optionally pass last-minute field updates and a short transcript_summary.",
        parameters: z.object({
          patch: draftPatchSchema.optional(),
          transcript_summary: z.string().optional(),
        }),
        execute: async ({ patch, transcript_summary }) => {
          const { orderId, missing } = await submitOrderFinal(
            sessionId,
            patch,
            transcript_summary,
          );
          if (missing.length > 0) {
            return {
              ok: false as const,
              missing_required_fields: missing,
              orderId,
            };
          }
          return {
            ok: true as const,
            orderId,
            order_status_url: `/order/${orderId}`,
          };
        },
      }),
      search_previous_customer_orders: tool({
        description:
          "Look up prior orders for a customer email when they ask about history.",
        parameters: z.object({
          email: z.string().email(),
        }),
        execute: async ({ email }) => {
          try {
            const sb = getSupabaseAdmin();
            const { data: customer } = await sb
              .from("customers")
              .select("id")
              .eq("email", email)
              .maybeSingle();
            if (!customer?.id) {
              return { orders: [] as const, message: "No customer record for that email." };
            }
            const { data: orders } = await sb
              .from("orders")
              .select("id, status, packaging_type, quantity, created_at")
              .eq("customer_id", customer.id)
              .order("created_at", { ascending: false })
              .limit(10);
            return { orders: orders ?? [] };
          } catch {
            return { orders: [] as const, message: "Lookup failed." };
          }
        },
      }),
    },
    onFinish: async ({ text }) => {
      if (text?.trim()) {
        try {
          await persistAssistantTurn(sessionId, text);
        } catch (e) {
          console.error(e);
        }
      }
    },
  });

  return result.toDataStreamResponse({
    headers: {
      "X-Session-Id": sessionId,
    },
  });
}
