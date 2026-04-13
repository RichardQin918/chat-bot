import { randomUUID } from "crypto";
import { persistDraft } from "@/lib/order-db";
import { getSupabaseAdmin } from "@/lib/supabase-server";

export const runtime = "nodejs";

export async function POST(req: Request) {
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return Response.json({ error: "Expected multipart form data" }, { status: 400 });
  }

  const sessionId = form.get("sessionId");
  const file = form.get("file");

  if (typeof sessionId !== "string" || !sessionId) {
    return Response.json({ error: "sessionId required" }, { status: 400 });
  }
  if (!(file instanceof File) || file.size === 0) {
    return Response.json({ error: "file required" }, { status: 400 });
  }

  try {
    const sb = getSupabaseAdmin();
    const { data: sess, error: sErr } = await sb
      .from("chat_sessions")
      .select("order_id")
      .eq("id", sessionId)
      .single();
    if (sErr || !sess) {
      return Response.json({ error: "Invalid session" }, { status: 400 });
    }

    let orderId = sess.order_id as number | null;
    if (orderId == null) {
      const { orderId: oid } = await persistDraft(sessionId, {});
      orderId = oid;
    }

    const safeName = file.name.replace(/[^\w.\-]+/g, "_").slice(0, 200);
    const path = `${orderId}/${randomUUID()}-${safeName}`;

    const buf = Buffer.from(await file.arrayBuffer());
    const { error: upErr } = await sb.storage.from("order-files").upload(path, buf, {
      contentType: file.type || "application/octet-stream",
      upsert: false,
    });
    if (upErr) {
      console.error(upErr);
      return Response.json(
        { error: upErr.message || "Storage upload failed" },
        { status: 500 },
      );
    }

    const { error: insErr } = await sb.from("order_files").insert({
      order_id: orderId,
      storage_path: path,
      file_name: file.name,
      mime_type: file.type || null,
    });
    if (insErr) {
      console.error(insErr);
      return Response.json({ error: "Could not save file record" }, { status: 500 });
    }

    return Response.json({ ok: true, path });
  } catch (e) {
    console.error(e);
    return Response.json({ error: "Upload failed" }, { status: 500 });
  }
}
