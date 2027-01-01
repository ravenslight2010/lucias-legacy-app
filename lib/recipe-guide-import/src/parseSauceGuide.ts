// Sauce Guide document parser — pure logic, no DOM/storage/fetch.
//
// Parses the plain-text sauce guide whose lines follow the pattern:
//   "Brand uses Recipe (on|for) Flavor1, Flavor2 & Flavor3 at 3.5oz"
//   "Brand uses Recipe (on|for) all varieties at 4oz"
//   "Brand uses Recipe (on|for) all other varieties at 4 oz"
//
// "their recipe" in the recipe position is normalised to the brand name.
// Multiple oz values joined by "and on/for" are split into separate rows.

export type SauceGuideRow = {
  /** Brand name exactly as written in the guide. */
  brand: string;
  /**
   * Sauce recipe name as written in the guide (may need matching to a pool
   * recipe). "their recipe" is normalised to the brand name.
   */
  recipeName: string;
  /**
   * Specific flavors this row applies to, or null when the guide says
   * "all varieties" / "all other varieties" (treat as whole-brand).
   */
  flavors: string[] | null;
  /** Sauce oz per pizza as written in the guide (> 0). */
  ozPerPizza: number;
  /** Raw source line, for display in the review dialog. */
  sourceLine: string;
};

const norm = (s: unknown) => String(s ?? "").replace(/\s+/g, " ").trim();

/** Normalise "their recipe" → brand name; otherwise return trimmed recipe text. */
function normaliseRecipeName(raw: string, brand: string): string {
  if (/^their(\s+\w+)?\s+recipe$/i.test(raw.trim())) return brand;
  return raw.trim();
}

/** Parse the flavors portion of a guide line. Returns null for "all / all other". */
function parseFlavors(raw: string): string[] | null {
  const t = norm(raw);
  // "all varieties", "all other varieties", "all other 12" varieties", etc.
  if (/^all(\s+(other\s+)?(\d+["'"]?\s*)?(varieties|sizes?|flavors?|9"|12"))?$/i.test(t)) return null;
  if (/^all\s+other/i.test(t)) return null;
  // Split by commas and & that are NOT inside balanced parentheses, then trim.
  // A flavor like "Classic (9in, 12in)" must stay as one token.
  const parts: string[] = [];
  let depth = 0;
  let current = "";
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (ch === "(") {
      depth++;
      current += ch;
    } else if (ch === ")") {
      depth--;
      current += ch;
    } else if ((ch === "," || ch === "&") && depth === 0) {
      const seg = norm(current);
      if (seg) parts.push(seg);
      current = "";
    } else {
      current += ch;
    }
  }
  const last = norm(current);
  if (last) parts.push(last);
  return parts.length ? parts : [];
}

/** The first " at Noz" that leaves at least one character after `from`. */
function findAmount(line: string, from: number): { before: string; oz: string; end: number } | null {
  const amount = / at ([\d.]+) ?oz/gi;
  amount.lastIndex = from + 1;
  const m = amount.exec(line);
  return m ? { before: line.slice(from, m.index), oz: m[1]!, end: amount.lastIndex } : null;
}

/** Split "Brand uses Recipe on|for Flavors at Noz rest". */
function matchRuleLine(line: string) {
  const uses = / uses /gi;
  uses.lastIndex = 1;
  const u = uses.exec(line);
  if (!u) return null;
  const onFor = / (?:on|for) /gi;
  onFor.lastIndex = uses.lastIndex + 1;
  const o = onFor.exec(line);
  if (!o) return null;
  const amount = findAmount(line, onFor.lastIndex);
  if (!amount) return null;
  return {
    brand: line.slice(0, u.index),
    recipe: line.slice(u.index + u[0].length, o.index),
    flavors: amount.before,
    oz: amount.oz,
    rest: line.slice(amount.end),
  };
}

/**
 * Parse the sauce guide plain text (one rule per non-blank line) into
 * structured rows. Lines that don't match the expected pattern are skipped.
 */
export function parseSauceGuide(text: string): SauceGuideRow[] {
  const rows: SauceGuideRow[] = [];

  for (const rawLine of text.split("\n")) {
    const line = norm(rawLine);
    if (!line) continue;

    // Main pattern: Brand uses Recipe (on|for) Flavors at Noz
    // `line` has single spaces, so each keyword is found once, left to right.
    const m = matchRuleLine(line);
    if (!m) continue;

    const brand = norm(m.brand);
    const recipeRaw = norm(m.recipe);
    const flavorRaw = norm(m.flavors);
    const oz = parseFloat(m.oz);
    const remainder = norm(m.rest);

    if (!brand || !recipeRaw || !(oz > 0)) continue;

    const recipeName = normaliseRecipeName(recipeRaw, brand);
    const flavors = parseFlavors(flavorRaw);

    rows.push({ brand, recipeName, flavors, ozPerPizza: oz, sourceLine: line });

    // "and on Flavor at Xoz" / "and for Flavor at Xoz" continuations
    const andPattern = /\band (?:on|for) /gi;
    let and: RegExpExecArray | null;
    while ((and = andPattern.exec(remainder)) !== null) {
      const am = findAmount(remainder, and.index + and[0].length);
      if (!am) break;
      andPattern.lastIndex = am.end;
      const fl2 = parseFlavors(norm(am.before));
      const oz2 = parseFloat(am.oz);
      if (oz2 > 0) {
        rows.push({
          brand,
          recipeName,
          flavors: fl2,
          ozPerPizza: oz2,
          sourceLine: line,
        });
      }
    }
  }

  return rows;
}
