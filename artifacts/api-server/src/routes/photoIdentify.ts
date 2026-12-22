import { IdentifyInventoryPhotoBody } from "@workspace/api-zod";
import * as z from "zod";
import { MAX_IMAGE_BASE64_CHARS, clampConfidence, validatePhotoBody } from "./photoVision";

export { MAX_IMAGE_BASE64_CHARS };

export const MAX_CANDIDATES = 1000;

export type PhotoGuessOut = {
  name: string;
  qty: number;
  unit: string;
  category: "ingredient" | "packaging";
  matchedKey: string | null;
  confidence: number;
};

// The vision model is unreliable, so validate its structured output with a
// lenient Zod schema (coerces numeric strings, tolerates missing optional
// fields) rather than trusting the raw JSON. Anything that fails per-item
// validation is dropped; the whole response collapses to [] if the top-level
// shape is wrong. Post-parse we still clamp confidence and scrub matchedKey
// against the candidates the client actually sent.
const VisionGuessSchema = z.object({
  name: z.coerce.string(),
  qty: z.coerce.number().optional(),
  unit: z.coerce.string().optional(),
  category: z.coerce.string().optional(),
  matchedKey: z.string().nullish(),
  confidence: z.coerce.number().optional(),
});
const VisionResponseSchema = z.object({
  items: z.array(z.unknown()).optional(),
});

export function sanitizeGuesses(
  raw: unknown,
  candidateKeys: Set<string>,
): PhotoGuessOut[] {
  const top = VisionResponseSchema.safeParse(raw);
  if (!top.success) return [];
  const out: PhotoGuessOut[] = [];
  for (const item of top.data.items ?? []) {
    const parsed = VisionGuessSchema.safeParse(item);
    if (!parsed.success) continue;
    const g = parsed.data;
    const name = g.name.trim();
    if (!name) continue;
    const qty = g.qty != null && Number.isFinite(g.qty) && g.qty > 0 ? g.qty : 0;
    const unit = (g.unit ?? "").trim() || "units";
    const category =
      (g.category ?? "").trim().toLowerCase() === "packaging" ? "packaging" : "ingredient";
    let matchedKey = g.matchedKey ?? null;
    if (matchedKey != null && !candidateKeys.has(matchedKey)) matchedKey = null;
    const confidence = clampConfidence(g.confidence);
    out.push({ name, qty, unit, category, matchedKey, confidence });
  }
  return out;
}

export type IdentifyPhotoInput = z.infer<typeof IdentifyInventoryPhotoBody>;

export type PhotoValidationResult =
  | { ok: true; data: IdentifyPhotoInput; candidateKeys: Set<string> }
  | { ok: false; status: number; error: string };

// Validate and normalize the request body for POST /inventory/identify-photo.
// Returns the parsed payload plus the candidate key set on success, or the
// HTTP status + error message the route should respond with on failure.
export function validateIdentifyPhotoBody(body: unknown): PhotoValidationResult {
  const checked = validatePhotoBody(IdentifyInventoryPhotoBody, body);
  if (!checked.ok) return checked;
  const { candidates } = checked.data;
  if (candidates && candidates.length > MAX_CANDIDATES) {
    return { ok: false, status: 400, error: `Too many candidates (max ${MAX_CANDIDATES})` };
  }
  const candidateKeys = new Set((candidates ?? []).map((c) => c.key));
  return { ok: true, data: checked.data, candidateKeys };
}
