import Link from "next/link";
import { notFound } from "next/navigation";
import { getSupabaseAdmin } from "@/lib/supabase-server";

type Props = { params: Promise<{ id: string }> };

export default async function OrderStatusPage({ params }: Props) {
  const { id } = await params;
  const orderId = Number(id);
  if (!Number.isFinite(orderId) || orderId < 1) notFound();

  let sb;
  try {
    sb = getSupabaseAdmin();
  } catch {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
        Supabase is not configured. Set{" "}
        <code className="rounded bg-white px-1">NEXT_PUBLIC_SUPABASE_URL</code> and{" "}
        <code className="rounded bg-white px-1">SUPABASE_SERVICE_ROLE_KEY</code>.
      </div>
    );
  }

  const { data: order, error } = await sb
    .from("orders")
    .select(
      `
      id,
      status,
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
      design_brief,
      sales_summary,
      production_checklist,
      created_at,
      updated_at,
      customers ( name, company_name, email, phone )
    `,
    )
    .eq("id", orderId)
    .maybeSingle();

  if (error || !order) notFound();

  const { data: files } = await sb
    .from("order_files")
    .select("id, file_name, mime_type, uploaded_at")
    .eq("order_id", orderId)
    .order("uploaded_at", { ascending: false });

  const rawC = order.customers as
    | { name: string | null; company_name: string | null; email: string | null; phone: string | null }
    | { name: string | null; company_name: string | null; email: string | null; phone: string | null }[]
    | null;
  const customer = Array.isArray(rawC) ? rawC[0] : rawC;

  return (
    <div className="space-y-8">
      <div>
        <Link href="/" className="text-sm text-[var(--accent)] hover:underline">
          ← Back to chat
        </Link>
        <h1 className="mt-4 text-2xl font-semibold">Order #{order.id}</h1>
        <p className="mt-1 text-[var(--muted)]">
          Status:{" "}
          <span className="font-medium text-[var(--foreground)]">{order.status}</span>
        </p>
      </div>

      {customer && (
        <section className="rounded-2xl border border-[var(--border)] bg-white p-4">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-[var(--muted)]">
            Contact
          </h2>
          <dl className="mt-2 grid gap-1 text-sm">
            {customer.name && (
              <div>
                <dt className="inline text-[var(--muted)]">Name: </dt>
                <dd className="inline">{customer.name}</dd>
              </div>
            )}
            {customer.email && (
              <div>
                <dt className="inline text-[var(--muted)]">Email: </dt>
                <dd className="inline">{customer.email}</dd>
              </div>
            )}
            {customer.company_name && (
              <div>
                <dt className="inline text-[var(--muted)]">Company: </dt>
                <dd className="inline">{customer.company_name}</dd>
              </div>
            )}
            {customer.phone && (
              <div>
                <dt className="inline text-[var(--muted)]">Phone: </dt>
                <dd className="inline">{customer.phone}</dd>
              </div>
            )}
          </dl>
        </section>
      )}

      <section className="rounded-2xl border border-[var(--border)] bg-white p-4">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-[var(--muted)]">
          Project
        </h2>
        <div className="mt-2 grid gap-2 text-sm">
          <Row label="Packaging" value={order.packaging_type} />
          <Row label="Product" value={order.product_type} />
          <Row label="Dimensions" value={order.dimensions} />
          <Row label="Quantity" value={order.quantity?.toString()} />
          <Row label="Material" value={order.material} />
          <Row label="Print" value={order.print_requirements} />
          <Row label="Finish" value={order.finish} />
          <Row label="Deadline" value={order.deadline} />
          <Row label="Artwork" value={order.artwork_status} />
          <Row label="Notes" value={order.special_instructions} />
          <Row
            label="Budget"
            value={
              order.estimated_budget != null
                ? String(order.estimated_budget)
                : undefined
            }
          />
        </div>
      </section>

      {files && files.length > 0 && (
        <section className="rounded-2xl border border-[var(--border)] bg-white p-4">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-[var(--muted)]">
            Files
          </h2>
          <ul className="mt-2 list-inside list-disc text-sm text-[var(--foreground)]">
            {files.map((f) => (
              <li key={f.id}>
                {f.file_name ?? "file"}{" "}
                <span className="text-[var(--muted)]">
                  ({f.mime_type ?? "unknown type"})
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {(order.design_brief || order.sales_summary || order.production_checklist) && (
        <section className="space-y-4">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-[var(--muted)]">
            Internal handoff
          </h2>
          {order.design_brief && (
            <PreBlock title="Design brief" text={order.design_brief} />
          )}
          {order.sales_summary && (
            <PreBlock title="Sales summary" text={order.sales_summary} />
          )}
          {order.production_checklist && (
            <PreBlock title="Production checklist" text={order.production_checklist} />
          )}
        </section>
      )}

      {order.transcript_summary && (
        <section className="rounded-2xl border border-[var(--border)] bg-white p-4">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-[var(--muted)]">
            Transcript summary
          </h2>
          <p className="mt-2 whitespace-pre-wrap text-sm">{order.transcript_summary}</p>
        </section>
      )}
    </div>
  );
}

function Row({ label, value }: { label: string; value?: string | null }) {
  if (!value) return null;
  return (
    <div>
      <span className="text-[var(--muted)]">{label}: </span>
      <span>{value}</span>
    </div>
  );
}

function PreBlock({ title, text }: { title: string; text: string }) {
  return (
    <div className="rounded-2xl border border-[var(--border)] bg-white p-4">
      <h3 className="text-sm font-medium text-[var(--foreground)]">{title}</h3>
      <pre className="mt-2 overflow-x-auto whitespace-pre-wrap text-xs text-[var(--muted)]">
        {text}
      </pre>
    </div>
  );
}
