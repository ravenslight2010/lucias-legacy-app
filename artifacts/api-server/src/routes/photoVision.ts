// Shared steps for every photo feature: request checks, text/confidence
// clamping, and the data URI sent to the vision model. Kept free of database and
// AI-provider imports so the per-feature modules stay unit-testable.

// Cost/abuse guard for the paid AI vision endpoints. Base64 inflates by ~33%, so
// ~8M chars is a ~6 MB source image: far above any normal phone photo, while
// staying under the 10mb express.json body limit so we return a clean 413 here
// instead of a parser error.
export const MAX_IMAGE_BASE64_CHARS = 8_000_000;

export type PhotoBodyResult<T> =
  | { ok: true; data: T }
  | { ok: false; status: number; error: string };

type PhotoSchema<T> = {
  safeParse(body: unknown):
    | { success: true; data: T }
    | { success: false; error: { message: string } };
};

export function validatePhotoBody<T extends { imageBase64: string }>(
  schema: PhotoSchema<T>,
  body: unknown,
): PhotoBodyResult<T> {
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return { ok: false, status: 400, error: parsed.error.message };
  }
  const { imageBase64 } = parsed.data;
  if (!imageBase64 || imageBase64.length < 16) {
    return { ok: false, status: 400, error: "imageBase64 required" };
  }
  if (imageBase64.length > MAX_IMAGE_BASE64_CHARS) {
    return { ok: false, status: 413, error: "Image too large" };
  }
  return { ok: true, data: parsed.data };
}

export function clampText(s: string, max: number): string {
  const t = s.trim();
  return t.length > max ? t.slice(0, max).trimEnd() : t;
}

export function clampConfidence(value: number | undefined): number {
  const n = value ?? 0;
  return Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0;
}

export function photoDataUri(mimeType: string | null | undefined, imageBase64: string): string {
  return `data:${mimeType || "image/jpeg"};base64,${imageBase64}`;
}
