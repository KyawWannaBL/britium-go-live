type Spreadsheet = typeof import("xlsx");

export type ParcelThumbnail = { bytes: Uint8Array; width: number; height: number };
export type ParcelActivityExportRow = {
  cells: string[];
  photo?: ParcelThumbnail;
};

const photoColumn = 9;
const columnWidths = [15, 24, 13, 27, 27, 28, 46, 42, 30, 27];
const maxPhotoWidth = 170;
const maxPhotoHeight = 115;
const relationships = "http://schemas.openxmlformats.org/package/2006/relationships";
const officeRelationships = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const spreadsheetDrawing = "http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing";
const drawing = "http://schemas.openxmlformats.org/drawingml/2006/main";
const encoder = new TextEncoder();
const decoder = new TextDecoder();

export const parcelThumbnailBounds = { width: maxPhotoWidth, height: maxPhotoHeight };

export function buildParcelActivityWorkbook(xlsx: Spreadsheet, headers: string[], rows: ParcelActivityExportRow[]) {
  const sheet = xlsx.utils.aoa_to_sheet([headers, ...rows.map(row => row.cells)]);
  sheet["!cols"] = columnWidths.map(wch => ({ wch }));
  sheet["!autofilter"] = { ref: sheet["!ref"]! };
  sheet["!rows"] = [{ hpt: 38 }, ...rows.map(({ cells, photo }) => {
    const lines = Math.max(1, ...cells.map((value, index) => value.split("\n")
      .reduce((count, line) => count + Math.max(1, Math.ceil(line.length / (columnWidths[index] - 5))), 0)));
    return { hpt: Math.min(408, Math.max(lines * 17 + 5, photo ? (photo.height + 10) * 0.75 : 18)) };
  })];
  const book = xlsx.utils.book_new();
  xlsx.utils.book_append_sheet(book, sheet, "Daily parcel activity");
  const bytes = new Uint8Array(xlsx.write(book, { type: "array", bookType: "xlsx", compression: true }));
  const pictures = rows.flatMap(({ photo }, index) => photo ? [{ ...photo, row: index + 1 }] : []);

  // SheetJS writes the cells. Add the native drawing parts to the generated Excel package.
  const zip = xlsx.CFB.read(bytes, { type: "array" });
  const write = (path: string, content: string | Uint8Array) =>
    xlsx.CFB.utils.cfb_add(zip, path, typeof content === "string" ? encoder.encode(content) : content);
  const read = (path: string) => decoder.decode(xlsx.CFB.find(zip, "/" + path).content);
  const append = (path: string, end: string, fragment: string) => {
    const content = read(path);
    if (!content.includes(end)) throw new Error("Excel export could not attach parcel photos.");
    write(path, content.replace(end, fragment + end));
  };
  // SheetJS does not export cell alignment. Append a wrapping style to this new workbook.
  const sheetPath = "xl/worksheets/sheet1.xml";
  const stylePath = "xl/styles.xml";
  let styles = read(stylePath);
  const styleIndex = Number(styles.match(/<cellXfs count="([0-9]+)">/)?.[1]);
  if (!Number.isFinite(styleIndex)) throw new Error("Excel export could not format bilingual rows.");
  styles = styles.replace(`<cellXfs count="${styleIndex}">`, `<cellXfs count="${styleIndex + 1}">`)
    .replace("</cellXfs>", '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf></cellXfs>');
  write(stylePath, styles);
  const sheetMarkup = read(sheetPath).replace(/<c ([^>]*\br="[^"]*"[^>]*)>/g, (_tag, attributes: string) =>
    `<c s="${styleIndex}" ${attributes.replace(/\s+s="[^"]*"/, "")}>`);
  if (!pictures.length) {
    write(sheetPath, sheetMarkup);
    return new Uint8Array(xlsx.CFB.write(zip, { type: "array", fileType: "zip", compression: true }));
  }

  const relationship = (id: number, type: string, target: string) =>
    `<Relationship Id="rId${id}" Type="${officeRelationships}/${type}" Target="${target}"/>`;
  const anchors: string[] = [];
  const imageRelationships: string[] = [];
  pictures.forEach(({ bytes, width, height, row }, index) => {
    const id = index + 1;
    write(`xl/media/parcel-${id}.jpg`, bytes);
    imageRelationships.push(relationship(id, "image", `../media/parcel-${id}.jpg`));
    // A one-cell anchor keeps the thumbnail aligned to its activity row.
    const size = `cx="${width * 9525}" cy="${height * 9525}"`;
    anchors.push(`<xdr:oneCellAnchor><xdr:from><xdr:col>${photoColumn}</xdr:col><xdr:colOff>47625</xdr:colOff><xdr:row>${row}</xdr:row><xdr:rowOff>47625</xdr:rowOff></xdr:from><xdr:ext ${size}/><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="${id}" name="Parcel photo ${id}"/><xdr:cNvPicPr/></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="rId${id}"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor>`);
  });
  write("xl/drawings/drawing1.xml", `<xdr:wsDr xmlns:xdr="${spreadsheetDrawing}" xmlns:a="${drawing}" xmlns:r="${officeRelationships}">${anchors.join("")}</xdr:wsDr>`);
  write("xl/drawings/_rels/drawing1.xml.rels", `<Relationships xmlns="${relationships}">${imageRelationships.join("")}</Relationships>`);
  write("xl/worksheets/_rels/sheet1.xml.rels", `<Relationships xmlns="${relationships}">${relationship(1, "drawing", "../drawings/drawing1.xml")}</Relationships>`);
  write(sheetPath, sheetMarkup.replace("</worksheet>", `<drawing xmlns:r="${officeRelationships}" r:id="rId1"/></worksheet>`));
  append("[Content_Types].xml", "</Types>", '<Default Extension="jpg" ContentType="image/jpeg"/><Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>');
  return new Uint8Array(xlsx.CFB.write(zip, { type: "array", fileType: "zip", compression: true }));
}
