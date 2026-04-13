import { getOrCreateSession } from "@/lib/order-db";

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const existing = url.searchParams.get("id") ?? undefined;
    const session = await getOrCreateSession(existing);
    return Response.json({ sessionId: session.id });
  } catch (e) {
    console.error(e);
    return Response.json({ error: "Could not create session" }, { status: 500 });
  }
}
