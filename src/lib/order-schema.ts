import { z } from "zod";

/** Fields the bot should collect before submit */
export const REQUIRED_ORDER_FIELDS = [
  "customer_name",
  "email",
  "packaging_type",
  "product_type",
  "quantity",
  "deadline",
  "artwork_status",
] as const;

export type RequiredFieldKey = (typeof REQUIRED_ORDER_FIELDS)[number];

export const packagingOrderDraftSchema = z.object({
  customer_name: z.string().nullable().optional(),
  company_name: z.string().nullable().optional(),
  email: z
    .union([z.string().email(), z.literal(""), z.null()])
    .optional(),
  phone: z.string().nullable().optional(),
  packaging_type: z.string().nullable().optional(),
  product_type: z.string().nullable().optional(),
  dimensions: z.string().nullable().optional(),
  quantity: z.number().int().positive().nullable().optional(),
  material: z.string().nullable().optional(),
  print_requirements: z.string().nullable().optional(),
  finish: z.string().nullable().optional(),
  deadline: z.string().nullable().optional(),
  artwork_status: z.string().nullable().optional(),
  special_instructions: z.string().nullable().optional(),
  estimated_budget: z.number().nullable().optional(),
  transcript_summary: z.string().nullable().optional(),
});

export type PackagingOrderDraft = z.infer<typeof packagingOrderDraftSchema>;

export function mergeDraft(
  base: PackagingOrderDraft,
  patch: Partial<PackagingOrderDraft>,
): PackagingOrderDraft {
  const merged = { ...base };
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) continue;
    if (v === null) {
      (merged as Record<string, unknown>)[k] = null;
      continue;
    }
    if (typeof v === "string" && v.trim() === "") continue;
    (merged as Record<string, unknown>)[k] = v;
  }
  return merged;
}

export function getMissingRequiredFields(draft: PackagingOrderDraft): string[] {
  const missing: string[] = [];
  if (!draft.customer_name?.trim()) missing.push("customer_name");
  if (!draft.email?.trim()) missing.push("email");
  if (!draft.packaging_type?.trim()) missing.push("packaging_type");
  if (!draft.product_type?.trim()) missing.push("product_type");
  if (draft.quantity == null || draft.quantity < 1) missing.push("quantity");
  if (!draft.deadline?.trim()) missing.push("deadline");
  if (!draft.artwork_status?.trim()) missing.push("artwork_status");
  return missing;
}
