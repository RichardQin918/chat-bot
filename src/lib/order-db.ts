import { estimateTokens } from "./chat-context";
import { getSupabaseAdmin } from "./supabase-server";
import type { PackagingOrderDraft } from "./order-schema";
import { getMissingRequiredFields, mergeDraft } from "./order-schema";

export async function getOrCreateSession(sessionId: string | undefined) {
  const sb = getSupabaseAdmin();
  if (sessionId) {
    const { data, error } = await sb
      .from("chat_sessions")
      .select("id, order_id, customer_id")
      .eq("id", sessionId)
      .maybeSingle();
    if (!error && data) return data;
  }
  const { data, error } = await sb
    .from("chat_sessions")
    .insert({ status: "active" })
    .select("id, order_id, customer_id")
    .single();
  if (error) throw error;
  return data;
}

function draftFromOrderDraftRow(row: Record<string, unknown>): PackagingOrderDraft {
  return {
    customer_name: (row.customer_name as string) ?? undefined,
    company_name: (row.company_name as string) ?? undefined,
    email: (row.email as string) ?? undefined,
    phone: (row.phone as string) ?? undefined,
    packaging_type: (row.packaging_type as string) ?? undefined,
    product_type: (row.product_type as string) ?? undefined,
    dimensions: (row.dimensions as string) ?? undefined,
    quantity: row.quantity != null ? Number(row.quantity) : undefined,
    material: (row.material as string) ?? undefined,
    print_requirements: (row.print_requirements as string) ?? undefined,
    finish: (row.finish as string) ?? undefined,
    deadline: row.deadline != null ? String(row.deadline) : undefined,
    artwork_status: (row.artwork_status as string) ?? undefined,
    special_instructions: (row.special_instructions as string) ?? undefined,
    estimated_budget:
      row.estimated_budget != null ? Number(row.estimated_budget) : undefined,
  };
}

async function upsertOrderDraftRow(
  sessionId: string,
  draft: PackagingOrderDraft,
): Promise<void> {
  const sb = getSupabaseAdmin();
  const missing = getMissingRequiredFields(draft);
  const payload = {
    customer_name: draft.customer_name ?? null,
    company_name: draft.company_name ?? null,
    email: draft.email ?? null,
    phone: draft.phone ?? null,
    packaging_type: draft.packaging_type ?? null,
    product_type: draft.product_type ?? null,
    dimensions: draft.dimensions ?? null,
    quantity: draft.quantity ?? null,
    material: draft.material ?? null,
    print_requirements: draft.print_requirements ?? null,
    finish: draft.finish ?? null,
    deadline: draft.deadline?.trim() ? draft.deadline.trim() : null,
    artwork_status: draft.artwork_status ?? null,
    special_instructions: draft.special_instructions ?? null,
    estimated_budget: draft.estimated_budget ?? null,
    missing_fields: missing,
    ready_to_submit: missing.length === 0,
    updated_at: new Date().toISOString(),
  };

  const { data: existing } = await sb
    .from("order_drafts")
    .select("id")
    .eq("session_id", sessionId)
    .maybeSingle();

  if (existing) {
    const { error } = await sb
      .from("order_drafts")
      .update(payload)
      .eq("session_id", sessionId);
    if (error) throw error;
  } else {
    const { error } = await sb.from("order_drafts").insert({
      session_id: sessionId,
      ...payload,
    });
    if (error) throw error;
  }
}

export async function loadDraftForSession(sessionId: string): Promise<{
  orderId: number | null;
  draft: PackagingOrderDraft;
}> {
  const sb = getSupabaseAdmin();
  const { data: sess } = await sb
    .from("chat_sessions")
    .select("order_id")
    .eq("id", sessionId)
    .single();

  const { data: od } = await sb
    .from("order_drafts")
    .select("*")
    .eq("session_id", sessionId)
    .maybeSingle();

  if (od) {
    const draft = draftFromOrderDraftRow(od as Record<string, unknown>);
    const orderId = sess?.order_id != null ? (sess.order_id as number) : null;
    if (orderId) {
      const { data: ord } = await sb
        .from("orders")
        .select("transcript_summary")
        .eq("id", orderId)
        .maybeSingle();
      if (ord?.transcript_summary) {
        draft.transcript_summary = ord.transcript_summary as string;
      }
    }
    return { orderId, draft };
  }

  if (!sess?.order_id) {
    return { orderId: null, draft: {} };
  }
  const { data: order } = await sb
    .from("orders")
    .select(
      `
      id,
      packaging_type,
      product_type,
      dimensions,
      quantity,
      material,
      print_requirements,
      finish,
      deadline,
      artwork_status,
      special_instructions,
      estimated_budget,
      transcript_summary,
      customers (
        name,
        company_name,
        email,
        phone
      )
    `,
    )
    .eq("id", sess.order_id)
    .single();

  if (!order) return { orderId: null, draft: {} };

  const raw = order.customers as
    | {
        name: string | null;
        company_name: string | null;
        email: string | null;
        phone: string | null;
      }
    | {
        name: string | null;
        company_name: string | null;
        email: string | null;
        phone: string | null;
      }[]
    | null;
  const c = Array.isArray(raw) ? raw[0] ?? null : raw;

  const draft: PackagingOrderDraft = {
    customer_name: c?.name ?? undefined,
    company_name: c?.company_name ?? undefined,
    email: c?.email ?? undefined,
    phone: c?.phone ?? undefined,
    packaging_type: order.packaging_type ?? undefined,
    product_type: order.product_type ?? undefined,
    dimensions: order.dimensions ?? undefined,
    quantity: order.quantity ?? undefined,
    material: order.material ?? undefined,
    print_requirements: order.print_requirements ?? undefined,
    finish: order.finish ?? undefined,
    deadline: order.deadline ?? undefined,
    artwork_status: order.artwork_status ?? undefined,
    special_instructions: order.special_instructions ?? undefined,
    estimated_budget: order.estimated_budget
      ? Number(order.estimated_budget)
      : undefined,
    transcript_summary: order.transcript_summary ?? undefined,
  };

  return { orderId: order.id as number, draft };
}

export async function persistDraft(
  sessionId: string,
  patch: Partial<PackagingOrderDraft>,
): Promise<{ orderId: number; customerId: number | null; draft: PackagingOrderDraft }> {
  const sb = getSupabaseAdmin();
  const { draft: loaded } = await loadDraftForSession(sessionId);
  const draft = mergeDraft(loaded, patch);

  let customerId: number | null = null;
  if (draft.email?.trim()) {
    const { data: existing } = await sb
      .from("customers")
      .select("id")
      .eq("email", draft.email.trim())
      .maybeSingle();

    if (existing?.id) {
      customerId = existing.id as number;
      await sb
        .from("customers")
        .update({
          name: draft.customer_name ?? null,
          company_name: draft.company_name ?? null,
          phone: draft.phone ?? null,
        })
        .eq("id", customerId);
    } else {
      const { data: ins, error: cErr } = await sb
        .from("customers")
        .insert({
          name: draft.customer_name ?? null,
          company_name: draft.company_name ?? null,
          email: draft.email.trim(),
          phone: draft.phone ?? null,
        })
        .select("id")
        .single();
      if (cErr) throw cErr;
      customerId = ins.id as number;
    }
  }

  const { data: sess } = await sb
    .from("chat_sessions")
    .select("order_id")
    .eq("id", sessionId)
    .single();

  let orderId = sess?.order_id as number | null;

  const orderPayload = {
    customer_id: customerId,
    status: "draft" as const,
    packaging_type: draft.packaging_type ?? null,
    product_type: draft.product_type ?? null,
    dimensions: draft.dimensions ?? null,
    quantity: draft.quantity ?? null,
    material: draft.material ?? null,
    print_requirements: draft.print_requirements ?? null,
    finish: draft.finish ?? null,
    deadline: draft.deadline?.trim() ? draft.deadline.trim() : null,
    artwork_status: draft.artwork_status ?? null,
    special_instructions: draft.special_instructions ?? null,
    estimated_budget: draft.estimated_budget ?? null,
    transcript_summary: draft.transcript_summary ?? null,
    updated_at: new Date().toISOString(),
  };

  if (orderId) {
    const { error } = await sb.from("orders").update(orderPayload).eq("id", orderId);
    if (error) throw error;
  } else {
    const { data: ord, error } = await sb
      .from("orders")
      .insert(orderPayload)
      .select("id")
      .single();
    if (error) throw error;
    orderId = ord.id as number;
    await sb
      .from("chat_sessions")
      .update({ order_id: orderId, customer_id: customerId })
      .eq("id", sessionId);
  }

  await upsertOrderDraftRow(sessionId, draft);

  return { orderId: orderId!, customerId, draft };
}

export async function submitOrderFinal(
  sessionId: string,
  patch: Partial<PackagingOrderDraft> | undefined,
  transcriptSummary: string | undefined,
): Promise<{ orderId: number; missing: string[] }> {
  const { getMissingRequiredFields } = await import("./order-schema");
  const { draft: loaded, orderId: existingOrderId } =
    await loadDraftForSession(sessionId);
  let finalDraft = mergeDraft(loaded, patch ?? {});
  if (transcriptSummary) {
    finalDraft = mergeDraft(finalDraft, { transcript_summary: transcriptSummary });
  }
  const missing = getMissingRequiredFields(finalDraft);
  if (missing.length > 0) {
    return { orderId: existingOrderId ?? 0, missing };
  }

  const sb = getSupabaseAdmin();
  const persistPatch: Partial<PackagingOrderDraft> = {
    ...(patch ?? {}),
    ...(transcriptSummary ? { transcript_summary: transcriptSummary } : {}),
  };
  const { orderId, draft: persisted } = await persistDraft(sessionId, persistPatch);

  const designBrief = buildDesignBrief(persisted);
  const salesSummary = buildSalesSummary(persisted);
  const checklist = buildProductionChecklist(persisted);

  await sb
    .from("orders")
    .update({
      status: "submitted",
      transcript_summary:
        persisted.transcript_summary ?? transcriptSummary ?? null,
      design_brief: designBrief,
      sales_summary: salesSummary,
      production_checklist: checklist,
      updated_at: new Date().toISOString(),
    })
    .eq("id", orderId);

  await sb
    .from("chat_sessions")
    .update({ status: "submitted" })
    .eq("id", sessionId);

  return { orderId, missing: [] };
}

function buildDesignBrief(d: PackagingOrderDraft): string {
  const lines = [
    `Packaging: ${d.packaging_type ?? "—"}`,
    `Product: ${d.product_type ?? "—"}`,
    `Size: ${d.dimensions ?? "TBD"}`,
    `Qty: ${d.quantity ?? "—"}`,
    `Material: ${d.material ?? "TBD"}`,
    `Print: ${d.print_requirements ?? "TBD"}`,
    `Finish: ${d.finish ?? "TBD"}`,
    `Artwork: ${d.artwork_status ?? "—"}`,
    `Notes: ${d.special_instructions ?? "—"}`,
  ];
  return lines.join("\n");
}

function buildSalesSummary(d: PackagingOrderDraft): string {
  return [
    `Contact: ${d.customer_name ?? ""} <${d.email ?? ""}>`,
    d.company_name ? `Company: ${d.company_name}` : "",
    d.phone ? `Phone: ${d.phone}` : "",
    `Deadline: ${d.deadline ?? "—"}`,
    d.estimated_budget != null ? `Budget hint: ${d.estimated_budget}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

function buildProductionChecklist(d: PackagingOrderDraft): string {
  return [
    "[ ] Confirm dieline / dimensions locked",
    "[ ] Artwork approval (" + (d.artwork_status ?? "unknown") + ")",
    "[ ] Material & laminate spec signed off",
    "[ ] Print proof",
    "[ ] Schedule production against deadline: " + (d.deadline ?? "TBD"),
  ].join("\n");
}

export async function appendChatMessage(
  sessionId: string,
  role: "user" | "assistant" | "system",
  content: string,
  opts?: {
    token_estimate?: number;
    is_filler?: boolean;
    active_context?: boolean;
    message_importance?: string | null;
  },
) {
  const sb = getSupabaseAdmin();
  const { error } = await sb.from("chat_messages").insert({
    session_id: sessionId,
    role,
    content,
    token_estimate: opts?.token_estimate ?? estimateTokens(content),
    is_filler: opts?.is_filler ?? false,
    active_context: opts?.active_context ?? true,
    message_importance: opts?.message_importance ?? null,
  });
  if (error) throw error;
}

export async function loadRecentMessages(sessionId: string, limit = 40) {
  const sb = getSupabaseAdmin();
  const { data, error } = await sb
    .from("chat_messages")
    .select("role, content")
    .eq("session_id", sessionId)
    .order("created_at", { ascending: true })
    .limit(limit);
  if (error) throw error;
  return data ?? [];
}
