import * as XLSX from "xlsx";

export function syntheticWorkbookBuffer(
  sheetName: string,
  rows: unknown[][],
  options: { ref?: string; supplementalSheets?: Array<{ name: string; rows: unknown[][] }> } = {},
): ArrayBuffer {
  const workbook = XLSX.utils.book_new();
  const sheet = XLSX.utils.aoa_to_sheet(rows);
  if (options.ref) {
    const range = XLSX.utils.decode_range(options.ref);
    const farCorner = XLSX.utils.encode_cell(range.e);
    sheet[farCorner] = { t: "s", v: "Synthetic range sentinel" };
    sheet["!ref"] = options.ref;
  }
  XLSX.utils.book_append_sheet(workbook, sheet, sheetName);
  for (const extra of options.supplementalSheets ?? []) {
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(extra.rows), extra.name);
  }
  const bytes = XLSX.write(workbook, { type: "array", bookType: "xlsx" }) as
    | ArrayBuffer
    | Uint8Array;
  if (bytes instanceof ArrayBuffer) return bytes.slice(0);
  return bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  ) as ArrayBuffer;
}

export function syntheticWorkbookWithRangeBuffer(
  sheetName: string,
  ref: string,
): ArrayBuffer {
  return syntheticWorkbookBuffer(sheetName, [["Synthetic workbook"]], { ref });
}

export function syntheticCheeseWorkbookBuffer(
  brand: string,
  recipeNames: readonly string[],
  options: { ref?: string } = {},
): ArrayBuffer {
  const rows: unknown[][] = [
    [`${brand} Cheese`],
    ["Cheese Shredder Setting: #1"],
  ];
  for (const name of recipeNames) {
    rows.push(
      [`All Varieties: ${name}`],
      [name],
      ["", "LBS"],
      ["Mozzarella", "20"],
      ["Parmesan", "5"],
      ["Total", "25"],
      ["", "LBS"],
      ["Cellulose", "0.3"],
      ["Percent", "0.5"],
    );
  }
  return syntheticWorkbookBuffer(brand, rows, options);
}
