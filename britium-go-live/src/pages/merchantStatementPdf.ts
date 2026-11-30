import { displayReportStatus, statementAdjustments, statementDate, statementMoney, statementTotals, type MerchantStatement } from "./merchantReportModel";

const columns = [52, 71, 185, 263, 326, 474, 544];
const ink = "#081629";
const gold = "#946400";

export async function buildMerchantStatementPdf(statement: MerchantStatement, font: ArrayBuffer) {
  const { default: PDFDocument } = await import("pdfkit");
  const doc = new PDFDocument({ size: "A4", margin: 50, autoFirstPage: false, font: "", info: { Title: "Merchant Settlement Statement", Author: "Britium Express" } });
  const completion = new Promise<Blob>((resolve, reject) => {
    const chunks: ArrayBuffer[] = [];
    doc.on("data", (chunk: Uint8Array) => chunks.push(Uint8Array.from(chunk).buffer));
    doc.on("error", reject);
    doc.on("end", () => resolve(new Blob(chunks, { type: "application/pdf" })));
  });
  doc.registerFont("Statement", font);
  doc.font("Statement");

  const rule = (y: number, color = "#dce4ee") => doc.strokeColor(color).lineWidth(.65).moveTo(52, y).lineTo(544, y).stroke();
  const write = (text: string, x: number, y: number, width: number, size = 8, align: "left" | "right" = "left") =>
    doc.font("Statement").fontSize(size).fillColor(ink).text(text, x, y, { width, align });
  function newPage() {
    doc.addPage();
    doc.font("Statement").fontSize(16).fillColor("#b36805").text("BRITIUM ",52,50,{ continued: true });
    doc.fillColor(ink).text("EXPRESS");
    write("Merchant Settlement Statement",52,70,280,9);
    write(statement.batch_number,350,48,194,9,"right");
    write(statementDate(statement.created_at),350,60,194,8,"right");
    write("Status: " + displayReportStatus(statement.status),350,72,194,8,"right");
    rule(86,ink);
    const meta = `Merchant: ${statement.merchant_name}   |   Parcels: ${statement.items.length}   |   Payment: ${statement.payment_method || "—"}`;
    doc.font("Statement").fontSize(9);
    const metaHeight = Math.max(25, doc.heightOfString(meta,{ width: 472 })+14);
    doc.roundedRect(52,98,492,metaHeight,4).strokeColor("#b7c6d8").stroke();
    write(meta,62,105,472,9);
    const bottom = 98+metaHeight;
    const header = ["#", "WAYBILL / DATE", "RECIPIENT", "BASE", "ADJUSTMENTS & DESCRIPTIONS", "LINE NET"];
    header.forEach((label,index) => {
      doc.font("Statement").fontSize(7).fillColor(gold).text(label,columns[index],bottom+12, {
        width: columns[index+1]-columns[index]-5, align: index === 3 || index === 5 ? "right" : "left",
      });
    });
    return bottom+27;
  }

  let y = newPage();
  statement.items.forEach((item, index) => {
    const adjustments = statementAdjustments(item).map(entry => `${statementMoney(entry.amount)} · ${entry.label}`).join("\n") || "—";
    doc.font("Statement").fontSize(8);
    const height = Math.max(27, doc.heightOfString(item.recipient || "—", { width: 73 }) + 8,
      doc.heightOfString(adjustments, { width: 143 }) + 8);
    if (y+height > 768) y = newPage();
    write(String(index+1),columns[0],y,15);
    write(item.waybill,columns[1],y,109);
    const parcelDate = item.pickup_date ? "Pickup: " + item.pickup_date : item.delivered_date ? "Delivered: " + item.delivered_date : "—";
    write(parcelDate,columns[1],y+11,109,7);
    write(item.recipient || "—",columns[2],y,73);
    write(statementMoney(item.base),columns[3],y,58,8,"right");
    write(adjustments,columns[4],y,143);
    write(statementMoney(item.net),columns[5],y,70,8,"right");
    y += height;
    rule(y-4);
  });
  if (statement.items.length === 0) {
    write("No parcel line items are available for this batch.",52,y,492);
    y += 22;
  }

  const { summary, payout } = statementTotals(statement);
  const height = 38 + summary.length*14;
  if (y+height > 770) y = newPage();
  const boxTop = y+8;
  doc.roundedRect(296,boxTop,248,height,4).strokeColor(ink).stroke();
  let rowY = boxTop+9;
  summary.forEach(({ label, amount }) => {
    write(label,305,rowY,122);
    write(statementMoney(amount),425,rowY,110,8,"right");
    rowY += 14;
  });
  doc.strokeColor("#b7c6d8").moveTo(305,rowY+1).lineTo(535,rowY+1).stroke();
  write(payout < 0 ? "Clawback due" : "Net merchant payout",305,rowY+8,126,10);
  write(statementMoney(payout),425,rowY+8,110,10,"right");
  doc.end();
  return completion;
}

export async function downloadMerchantStatement(statement: MerchantStatement) {
  const response = await fetch("/merchant-portal/fonts/BritiumStatementSans-Regular.ttf");
  if (!response.ok) throw new Error("The statement font could not be loaded. Try again.");
  const pdf = await buildMerchantStatementPdf(statement, await response.arrayBuffer());
  const url = URL.createObjectURL(pdf);
  const link = document.createElement("a");
  link.href = url;
  link.download = `Britium-${statement.batch_number.replace(/[^A-Za-z0-9_-]/g,"_")}.pdf`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
