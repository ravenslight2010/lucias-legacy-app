import type {
  ParsedApplicator,
  ParsedPepperoni,
  ParsedProfile,
  ParsedRecipe,
  RecipeRow,
  SheetGrid,
  SpecImportSourceLocation,
  SpecImportSourceLocations,
} from "./index";

function cellText(value: unknown): string {
  return String(value ?? "").trim();
}

function colRef(colIndex: number): string {
  let n = colIndex + 1;
  let out = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function loc(sheet: string, rowIndex: number, colIndex: number): SpecImportSourceLocation {
  return { sheet, cell: `${colRef(colIndex)}${rowIndex + 1}` };
}

function parsePositiveNum(raw: string): number | null {
  const cleaned = raw.trim().replace(/^[~≈]\s*/, "");
  if (!cleaned) return null;
  const m = cleaned.match(/^(\d+(?:\.\d+)?|\.\d+)$/);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function parseLeadingNum(raw: string): number | null {
  const cleaned = raw.trim().replace(/^[~≈]\s*/, "");
  const m = cleaned.match(/^(\d+(?:\.\d+)?|\.\d+)\b/);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Fix obvious straight-quote possessive typo like `Aldo"s` → `Aldo's`. */
function cleanPossessiveTypo(s: string): string {
  return s.replace(/([A-Za-z])"s\b/g, "$1's").replace(/\s+/g, " ").trim();
}

function extractAllergenToken(raw: string): string | null {
  const m = raw.trim().match(/^([A-Za-z][A-Za-z\s/&,-]{1,30}?)\s+ALLERGEN\b/i);
  if (!m) return null;
  return m[1].trim().toLowerCase();
}

function isCrustRow(label: string): boolean {
  if (/^appl?icator\b/i.test(label)) return false;
  return /\b(?:parbake|par-bake|pre-?baked|crust|pinsa|naan|flatbread|tortilla|masa\s+shell|dough\s+shell)\b/i.test(label);
}

function isSauceRow(label: string): boolean {
  if (/^appl?icator\b/i.test(label)) return false;
  if (isCrustRow(label)) return false;
  if (/\bstick\b/i.test(label)) return false;
  return /\b(?:sauce|gravy|marinara|pesto|alfredo|glaze|bbq|barbecue|buffalo|ranch|salsa|spread|dressing|mustard|mayo|tikka|masala|curry|sweet\s*chili|ketchup|olive\s*oil|garlic\s*oil)\b/i.test(label);
}

function parseStickRow(label: string, val: string): { sticks: number; ozPerPizza: number } | null {
  const firstLine = val.split(/\r?\n/)[0]?.trim() ?? "";
  // "19 = 1.90", "13 = 1.1", "24 = 2.0", "?? = 1.0"
  const eq = firstLine.match(/^(\d+|\?+)\s*=\s*(\d+(?:\.\d+)?|\.\d+)/);
  if (eq) {
    const sticks = /^\d+$/.test(eq[1]) ? Number(eq[1]) : 0;
    const oz = Number(eq[2]);
    if (Number.isFinite(oz) && oz > 0) {
      return { sticks: Number.isFinite(sticks) ? sticks : 0, ozPerPizza: oz };
    }
  }
  if (/\b(?:pepperoni\s*stick|stick\s*pep|pep\s*stick|canadian\s*bacon\s*stick|mozzarella\s*stick)\b/i.test(label)) {
    const oz = parseLeadingNum(firstLine);
    if (oz !== null) return { sticks: 0, ozPerPizza: oz };
  }
  return null;
}

// A die known by name instead of size, e.g. `... recipe - Argus Dies)`.
const NAMED_DIE_RE = /\s*[-–—]\s*([a-z][a-z ]*?)\s+dies?\s*(?=\)|$)/i;

function extractDieFromCrustLabel(label: string): string | undefined {
  // e.g. `Parbake crust (Aldo's recipe - 12" Dies)` or `Parbake Crust (Bonici 9")`
  const dieMatch = label.match(/\b(\d+(?:\.\d+)?)\s*(?:"|''|in(?:ch)?\.?)\s*dies?\b/i);
  if (dieMatch) return `${dieMatch[1]}"`;
  const namedMatch = label.match(NAMED_DIE_RE);
  if (namedMatch) return `${namedMatch[1].trim()} Dies`;
  const sizeMatch = label.match(/\b(\d+(?:\.\d+)?)\s*(?:"|'')/);
  if (sizeMatch) return `${sizeMatch[1]}"`;
  return undefined;
}

function extractDoughNameFromCrustLabel(label: string): string | undefined {
  // e.g. `Parbake crust (Aldo's recipe - 12" Dies)` -> `Aldo's recipe`
  // e.g. `Parbake Crust (11" CRB recipe - 11" Dies)` -> `11" CRB recipe`
  // e.g. `Parbake Crust (Bonici 12")` -> `Bonici 12"`
  const paren = label.match(/\(([^)]+)\)/);
  if (!paren) return undefined;
  let inner = paren[1].trim();
  // Strip trailing `- 12" Dies` / `12" Dies` / `- Argus Dies`
  inner = inner.replace(NAMED_DIE_RE, "").trim();
  inner = inner.replace(/\s*[-–—]\s*\d+(?:\.\d+)?\s*(?:"|''|in(?:ch)?\.?)\s*dies?\s*$/i, "").trim();
  inner = inner.replace(/\s+\d+(?:\.\d+)?\s*(?:"|''|in(?:ch)?\.?)\s*dies?\s*$/i, "").trim();
  if (!inner || /^generic$/i.test(inner)) return undefined;
  return cleanPossessiveTypo(inner);
}

function cleanSauceLabel(label: string): string {
  // e.g. `Aldo's Sauce (made in house)` -> `Aldo's Sauce`
  // e.g. `Pizza Sauce (Bobo's recipe)` -> `Bobo's Pizza Sauce` (keep readable if parenthetical names the recipe)
  const firstLine = label.split(/\r?\n/)[0]?.trim() ?? "";
  const stripped = firstLine
    .replace(/\(\s*(?:made\s+in\s+house|in\s+house|house\s+made|ufi\s*[-–—]\s*made\s+in\s+house)\s*\)/gi, "")
    .replace(/\s+/g, " ")
    .trim();
  return cleanPossessiveTypo(stripped || firstLine);
}

function isSpecBlockBoundary(cell0: string, cell1: string): boolean {
  if (!cell0 && !cell1) return true;
  if (/^weight\s*spec\s*range$/i.test(cell0) || /^target\s*weight$/i.test(cell0)) return true;
  if (/^(?:note:|notes:|\d{1,2}\/\d{1,2}\/\d{2,4}\b)/i.test(cell0)) return true;
  return false;
}

/**
 * Parse Lucia Pizza Recipe Spec sheets where each product block ends with a
 * `TARGET WEIGHT` row (optionally in 2 side-by-side columns or offset to col 1).
 */
export function parseLuciaSpecSheet(grid: SheetGrid): ParsedProfile[] {
  const rows = grid.rows.map((r) => r.map(cellText));
  const anchors: { r: number; c: number }[] = [];
  for (let r = 0; r < rows.length; r++) {
    for (let c = 0; c < rows[r].length; c++) {
      if (/^target\s*weight$/i.test(rows[r][c] ?? "")) {
        anchors.push({ r, c });
      }
    }
  }
  if (!anchors.length) return [];

  const profiles: ParsedProfile[] = [];
  for (const { r: targetRow, c } of anchors) {
    let start = targetRow - 1;
    while (start >= 0) {
      const c0 = rows[start][c] ?? "";
      const c1 = rows[start][c + 1] ?? "";
      if (isSpecBlockBoundary(c0, c1)) break;
      start--;
    }
    start++;

    let allergen: string | undefined;
    // Check one row above start for an allergen banner (e.g. `SOY ALLERGEN`)
    if (start > 0) {
      const above0 = rows[start - 1][c] ?? "";
      const above1 = rows[start - 1][c + 1] ?? "";
      allergen = extractAllergenToken(above0) ?? extractAllergenToken(above1) ?? undefined;
    }

    // Walk past any allergen/date/revision/note/blank/OZ banner rows at the top of the block
    let headerRow = start;
    while (headerRow < targetRow) {
      const l = rows[headerRow][c] ?? "";
      const v = rows[headerRow][c + 1] ?? "";
      const banner = extractAllergenToken(l) ?? extractAllergenToken(v);
      if (banner) {
        allergen = allergen ?? banner;
        headerRow++;
        continue;
      }
      if (!l || !v) {
        headerRow++;
        continue;
      }
      if (/^(?:\d{1,2}\/\d{1,3}\/\d{2,4}\b.*|\b(?:rev\.?|revision)\s*\d+)/i.test(v)) {
        headerRow++;
        continue;
      }
      break;
    }

    if (headerRow >= targetRow) continue;
    const rawBrand = rows[headerRow][c] ?? "";
    const rawFlavor = rows[headerRow][c + 1] ?? "";
    if (!rawBrand || !rawFlavor) continue;
    // Reject if the "flavor" cell is purely numeric (not a product header)
    if (/^\d+(?:\.\d+)?$/.test(rawFlavor)) continue;

    const brand = cleanPossessiveTypo(rawBrand);
    const flavor = cleanPossessiveTypo(rawFlavor);
    const sourceLocations: SpecImportSourceLocations = {
      brand: [loc(grid.name, headerRow, c)],
      flavor: [loc(grid.name, headerRow, c + 1)],
    };

    let dieType: string | undefined;
    let doughName: string | undefined;
    let targetDoughballWeight: number | undefined;
    let sauceName: string | undefined;
    let sauceOzPerPizza: number | undefined;
    const prePepApps: ParsedApplicator[] = [];
    const postPepApps: ParsedApplicator[] = [];
    const pepperonis: ParsedPepperoni[] = [];

    for (let i = headerRow + 1; i < targetRow; i++) {
      const label = rows[i][c] ?? "";
      const val = rows[i][c + 1] ?? "";
      if (!label && (!val || /^oz\.?$/i.test(val))) continue;
      if (!label) continue;

      // 1. Crust / Parbake row
      if (isCrustRow(label)) {
        const die = extractDieFromCrustLabel(label);
        if (die) {
          dieType = die;
          sourceLocations.dieType = [loc(grid.name, i, c)];
        }
        const dn = extractDoughNameFromCrustLabel(label);
        if (dn) {
          doughName = dn;
          sourceLocations.doughName = [loc(grid.name, i, c)];
        }
        // Optional doughball weight in col c+2 (only when col c+2 is numeric and not another block's label)
        const extra = rows[i][c + 2] ?? "";
        const dbw = parsePositiveNum(extra);
        if (dbw !== null && dbw >= 1 && dbw <= 30) {
          targetDoughballWeight = dbw;
          sourceLocations.targetDoughballWeight = [loc(grid.name, i, c + 2)];
        }
        continue;
      }

      // 2. Stick / Pepperoni row
      const stick = parseStickRow(label, val);
      if (stick) {
        pepperonis.push({
          type: cleanPossessiveTypo(label.split(/\r?\n/)[0] ?? label),
          sticks: stick.sticks,
          ozPerPizza: stick.ozPerPizza,
          sourceLocations: {
            type: [loc(grid.name, i, c)],
            ozPerPizza: [loc(grid.name, i, c + 1)],
          },
        });
        continue;
      }

      // 3. Sauce row (only if no sauce recorded yet, or if label is clearly a non-applicator sauce)
      if (isSauceRow(label) && sauceOzPerPizza === undefined) {
        const oz = parseLeadingNum(val);
        if (oz !== null) {
          sauceName = cleanSauceLabel(label);
          sauceOzPerPizza = oz;
          sourceLocations.sauceName = [loc(grid.name, i, c)];
          sourceLocations.sauceOzPerPizza = [loc(grid.name, i, c + 1)];
          continue;
        }
      }

      // 4. Applicator / topping row
      const oz = parseLeadingNum(val);
      if (oz !== null) {
        // Strip leading spec-sheet row prefix (`Applicator -`, `Applcator -`,
        // `Applicator:`, `Applicator `) while keeping multiline blend details intact.
        const trimmedLabel = label.trim();
        const strippedLabel = trimmedLabel.replace(/^appli?cators?\b\s*[-–—:]?\s*/i, "").trim();
        const normalizedType = strippedLabel && /[a-z]/i.test(strippedLabel) ? strippedLabel : trimmedLabel;
        const app: ParsedApplicator = {
          type: normalizedType,
          ozPerPizza: oz,
          sourceLocations: {
            type: [loc(grid.name, i, c)],
            ozPerPizza: [loc(grid.name, i, c + 1)],
          },
        };
        if (pepperonis.length > 0) postPepApps.push(app);
        else prePepApps.push(app);
      }
    }

    // Assign physical applicator slots when stick rows divide pre-pep (1-2) and post-pep (3-4)
    const applicators: ParsedApplicator[] = [];
    if (pepperonis.length > 0 && postPepApps.length > 0) {
      prePepApps.forEach((app, idx) => {
        applicators.push(idx < 2 ? { ...app, slot: idx + 1 } : app);
      });
      postPepApps.forEach((app, idx) => {
        applicators.push(idx < 2 ? { ...app, slot: 3 + idx } : app);
      });
    } else {
      applicators.push(...prePepApps, ...postPepApps);
    }

    profiles.push({
      brand,
      flavor,
      sourceLocations,
      ...(dieType ? { dieType } : {}),
      ...(doughName ? { doughName } : {}),
      ...(targetDoughballWeight !== undefined ? { targetDoughballWeight } : {}),
      ...(sauceName ? { sauceName } : {}),
      ...(sauceOzPerPizza !== undefined ? { sauceOzPerPizza } : {}),
      ...(allergen ? { allergen } : {}),
      applicators,
      pepperonis,
      applicatorsStated: true,
    });
  }

  return profiles;
}

function cleanProcedureTitle(raw: string, kind: "dough" | "sauce"): string {
  let title = cleanPossessiveTypo(raw);
  // Strip trailing "MIXING PROCEDURE", "PROCEDURE", "DRUM PROCEDURE", etc.
  title = title
    .replace(/\bMIXING\s+PROCEDURE\b/gi, "")
    .replace(/\bDRUM\s+PROCEDURE\b/gi, "")
    .replace(/\bPROCEDURE\b/gi, "")
    .replace(/\s*[-–—]\s*$/, "")
    .replace(/\s+/g, " ")
    .trim();
  // Title-case ALL-CAPS words while keeping short acronyms like CRB, TOI, FSD, BBQ
  const keepUpper = new Set(["CRB", "TOI", "FSD", "BBQ", "SMD", "STL"]);
  title = title
    .split(" ")
    .map((w) => {
      const bare = w.replace(/[^A-Z0-9]/g, "");
      if (keepUpper.has(bare)) return w;
      if (w === w.toUpperCase() && /[A-Z]{2,}/.test(w)) {
        return w.replace(/[A-Z]+(?:'[A-Z]+)?/g, (part) => part[0] + part.slice(1).toLowerCase());
      }
      return w;
    })
    .join(" ");
  if (!title) return kind === "dough" ? "Dough Recipe" : "Sauce Recipe";
  return title;
}

function parseFlexibleWeightLbs(raw: string, underLbsHeader = false): number | null {
  const direct = parsePositiveNum(raw);
  if (direct !== null) return direct;
  const s = raw.trim();
  // e.g. "2 lbs", "40 lb", "~ 82 lbs"
  const lbsMatch = s.match(/^[~≈]?\s*(\d+(?:\.\d+)?)\s*(?:lbs?\b|pounds?\b|#)/i);
  if (lbsMatch) {
    const n = Number(lbsMatch[1]);
    return Number.isFinite(n) && n > 0 ? n : null;
  }
  // e.g. "1 - 40# bucket" -> 1 * 40 = 40 lbs
  const countWeight = s.match(/^(\d+(?:\.\d+)?)\s*[-–x×]\s*(\d+(?:\.\d+)?)\s*(?:#|lbs?\b|lb\b)/i);
  if (countWeight) {
    const total = Number(countWeight[1]) * Number(countWeight[2]);
    return Number.isFinite(total) && total > 0 ? total : null;
  }
  // e.g. "5 - 1 gallons" -> approximate 8 lb/gal when no explicit lb weight is given
  const countGal = s.match(/^(\d+(?:\.\d+)?)\s*[-–x×]\s*(\d+(?:\.\d+)?)\s*gallons?\b/i);
  if (countGal) {
    const total = Number(countGal[1]) * Number(countGal[2]) * 8;
    return Number.isFinite(total) && total > 0 ? total : null;
  }
  // Under an explicit LBS header, accept "400 (1 barrel)" / "16 (2 gallons)"
  if (underLbsHeader) {
    const parenLead = s.match(/^(\d+(?:\.\d+)?)\s*\([^)]+\)/);
    if (parenLead) {
      const n = Number(parenLead[1]);
      return Number.isFinite(n) && n > 0 ? n : null;
    }
  }
  return null;
}

/**
 * Parse Lucia Dough Mixing Procedure and Sauce Procedure sheets.
 * Recognizes:
 * - Standard `LBS.` header + ingredient rows ending at `TOTAL` / `TOTAL WEIGHT`
 * - `DRUM BATCH` (`Full Batch` / `Full`) sauce mix tables (Asiago, Gravy)
 * - Inline-unit barrel sauce tables (`Four Hands Red Hot Pizza Sauce`)
 * - Kettle batch process sheets (`Tikka Masala Process`)
 */
export function parseLuciaProcedureSheet(grid: SheetGrid): ParsedRecipe[] {
  const rows = grid.rows.map((r) => r.map(cellText));
  const nonEmptyRows = rows
    .map((r, idx) => ({ r, idx }))
    .filter(({ r }) => r.some(Boolean));
  if (!nonEmptyRows.length) return [];

  // 1. Special layout: Kettle process sheet (e.g. `Tikka Masala Process.xlsx`:
  //    has a row containing `Ingredients:` and rows with col 9 = per-batch lbs, col 10 = ingredient name)
  const ingredientsRowIdx = rows.findIndex((r) => /^ingredients\s*:?$/i.test(r[0] ?? ""));
  if (ingredientsRowIdx >= 0) {
    const titleCandidate =
      nonEmptyRows.find(({ r, idx }) => idx < ingredientsRowIdx && /\bsauce\b/i.test(r[0] ?? ""))?.r[0] ??
      nonEmptyRows[0].r[0] ??
      grid.name;
    const recipeRows: RecipeRow[] = [];
    for (let i = ingredientsRowIdx + 1; i < rows.length; i++) {
      const r = rows[i];
      if (/^process$/i.test(r[0] ?? "")) break;
      const name = r[0] || r[10] || "";
      if (!name) continue;
      // Prefer per-batch lbs in col 9 (e.g. Water=106.578, Oil=10, Heavy Cream=48)
      let lbs = parsePositiveNum(r[9] ?? "");
      if (lbs === null) {
        const unit = (r[3] ?? "").toLowerCase();
        const qty = parsePositiveNum(r[2] ?? "");
        if (qty !== null && /^lbs?\.?$/.test(unit)) lbs = qty;
      }
      if (lbs !== null) {
        recipeRows.push({
          ingredient: cleanPossessiveTypo(name),
          lbs: Math.round(lbs * 1000) / 1000,
          sourceLocations: [loc(grid.name, i, 0), loc(grid.name, i, r[9] ? 9 : 2)],
        });
      }
    }
    if (recipeRows.length >= 2) {
      const name = cleanProcedureTitle(titleCandidate, "sauce");
      return [{
        kind: "sauce",
        name,
        rowsUnit: "lbs",
        rows: recipeRows,
      }];
    }
  }

  // 2. Standard Lucia Dough or Sauce procedure sheet
  const firstTitleRow = nonEmptyRows[0];
  const rawTitle = firstTitleRow.r.find(Boolean) ?? "";
  const isDough = /\bdough\b/i.test(rawTitle);
  const isSauce = /\bsauce\b|\bgravy\b/i.test(rawTitle);
  if (!isDough && !isSauce) return [];
  const kind: "dough" | "sauce" = isDough ? "dough" : "sauce";

  // Locate ingredient table end (`TOTAL` or `TOTAL WEIGHT`) in any column (handles blank col A margins)
  let totalRowIdx = -1;
  let baseCol = 0;
  for (let i = 0; i < rows.length; i++) {
    const idx = rows[i].findIndex((c) => /^total(?:\s+weight)?$/i.test(c));
    if (idx >= 0) {
      totalRowIdx = i;
      baseCol = idx;
      break;
    }
  }
  if (totalRowIdx < 1) return [];

  // Locate table start: either an `LBS.` header row, a `DRUM BATCH` header row,
  // or the blank row right after `ALWAYS TARE...` / `MATERIALS`
  let headerRowIdx = -1;
  let qtyCol = -1;
  let underLbsHeader = false;
  for (let i = totalRowIdx - 1; i >= 0; i--) {
    const r = rows[i];
    const lbsIdx = r.findIndex((c, idx) => idx >= baseCol && /^lbs\.?$/i.test(c));
    if (lbsIdx > baseCol) {
      headerRowIdx = i;
      qtyCol = lbsIdx;
      underLbsHeader = true;
      break;
    }
    if (lbsIdx === baseCol) {
      // Multi-batch dough table: e.g. `["LBS.", "", "2 Bag", "4 Bag", "5 Bag"]`
      headerRowIdx = i;
      underLbsHeader = true;
      const fourBagIdx = r.findIndex((c, idx) => idx > baseCol && /^4\s*bags?$/i.test(c));
      const anyBagIdx = r.findIndex((c, idx) => idx > baseCol && /\bbags?\b/i.test(c));
      qtyCol = fourBagIdx > baseCol ? fourBagIdx : anyBagIdx > baseCol ? anyBagIdx : baseCol + 1;
      break;
    }
    if (/^drum\s+batch$/i.test(r[baseCol] ?? "")) {
      headerRowIdx = i;
      const fullIdx = r.findIndex((c, idx) => idx > baseCol && /^full(?:\s+batch)?$/i.test(c));
      qtyCol = fullIdx > baseCol ? fullIdx : baseCol + 1;
      underLbsHeader = true;
      break;
    }
  }

  const startIdx =
    headerRowIdx >= 0
      ? headerRowIdx + 1
      : (() => {
          // Walk backwards from totalRowIdx while baseCol has an ingredient and baseCol+1 has a parseable weight
          let s = totalRowIdx - 1;
          while (s > 0 && rows[s][baseCol] && parseFlexibleWeightLbs(rows[s][baseCol + 1] ?? "", false) !== null) {
            s--;
          }
          return s + 1;
        })();

  const recipeRows: RecipeRow[] = [];
  for (let i = startIdx; i < totalRowIdx; i++) {
    const r = rows[i];
    const ing = r[baseCol] ?? "";
    if (!ing) continue;
    const colToRead = qtyCol > baseCol ? qtyCol : baseCol + 1;
    const rawQty = r[colToRead] ?? "";
    const lbs = parseFlexibleWeightLbs(rawQty, underLbsHeader);
    if (lbs === null) continue;
    recipeRows.push({
      ingredient: cleanPossessiveTypo(ing),
      lbs,
      sourceLocations: [loc(grid.name, i, baseCol), loc(grid.name, i, colToRead)],
    });
  }

  if (!recipeRows.length) return [];

  const titleCol = firstTitleRow.r.findIndex(Boolean);
  const name = cleanProcedureTitle(rawTitle, kind);
  const recipe: ParsedRecipe = {
    kind,
    name,
    rowsUnit: "lbs",
    rows: recipeRows,
    sourceLocations: {
      name: [loc(grid.name, firstTitleRow.idx, titleCol >= 0 ? titleCol : 0)],
    },
  };

  // For dough sheets, also extract the first doughball variant row (`OZ.`, `LBS.`, `YIELD`, `PER TRAY`)
  if (kind === "dough") {
    const varHeaderIdx = rows.findIndex(
      (r, idx) => idx > totalRowIdx && r.some((c) => /^oz\.?$/i.test(c)) && r.some((c) => /^per\s*tray$/i.test(c)),
    );
    if (varHeaderIdx >= 0) {
      const hdr = rows[varHeaderIdx];
      const ozCol = hdr.findIndex((c) => /^oz\.?$/i.test(c));
      const yieldCol = hdr.findIndex((c) => /^yield$/i.test(c));
      const trayCol = hdr.findIndex((c) => /^per\s*tray$/i.test(c));
      for (let i = varHeaderIdx + 1; i < rows.length; i++) {
        const vr = rows[i];
        if (!vr.some(Boolean)) break;
        const oz = ozCol >= 0 ? parsePositiveNum(vr[ozCol] ?? "") : null;
        if (oz === null) continue;
        recipe.doughballOz = oz;
        const yld = yieldCol >= 0 ? parsePositiveNum(vr[yieldCol] ?? "") : null;
        if (yld !== null) recipe.doughBatchYield = Math.round(yld);
        const tray = trayCol >= 0 ? parsePositiveNum(vr[trayCol] ?? "") : null;
        if (tray !== null) recipe.doughballsPerTray = Math.round(tray);
        break;
      }
    }
  }

  return [recipe];
}
