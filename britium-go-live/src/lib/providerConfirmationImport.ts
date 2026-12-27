import * as XLSX from "xlsx";

export const confirmationLimit = 100;
export const custodyHeaders = ["Way ID","Manifest Reference","Physical Receiver Name","Signed Provider Receipt Reference","Evidence / Photo Reference"];
export const csHeaders = ["Way ID","Outcome","Reason","Verification Notes","Evidence Reference"];

export function downloadConfirmationTemplate(headers: string[], filename: string, rows: string[][] = []) {
  const book = XLSX.utils.book_new();
  const sheet = XLSX.utils.aoa_to_sheet([headers,...rows]);
  sheet["!cols"] = headers.map(h=>({wch:Math.max(22,h.length+4)}));
  XLSX.utils.book_append_sheet(book,sheet,"Confirmations");
  const instructions = XLSX.utils.aoa_to_sheet([
    ["Maximum "+confirmationLimit+" unique Way IDs per file. Use the exact column headers."],
    ["Provide actual evidence; never invent a receipt, delivery outcome or payment."],
    ["Upload for preview, review every row, then explicitly confirm. A rejected row rolls back the entire file."],
    ["အချက်အလက်မှန်ကန်မှုနှင့် အထောက်အထား စိစစ်ပြီးမှ အတည်ပြုပါ။ စာရင်းတင်ခြင်းသည် ငွေရှင်းခြင်း မဟုတ်ပါ။"]
  ]);
  instructions["!cols"]=[{wch:110}];XLSX.utils.book_append_sheet(book,instructions,"Instructions");
  XLSX.writeFile(book,filename);
}

export async function readConfirmationFile(file: File, headers: string[]) {
  if (!/\.(xlsx|xls|csv)$/i.test(file.name) || file.size>5_000_000) throw Error("Use an Excel or CSV file, maximum 5 MB.");
  const book = XLSX.read(await file.arrayBuffer(),{type:"array",raw:true});
  const sheet = book.Sheets["Confirmations"]||book.Sheets[book.SheetNames[0]];
  if (!sheet) throw Error("Missing worksheet.");
  for (const [i,header] of headers.entries()) {
    const c=sheet[XLSX.utils.encode_cell({r:0,c:i})];
    if(c?.f || String(c?.v??"").trim()!==header) throw Error("Use the official template: "+headers.join(", "));
  }
  const numbers=new Set<number>();
  for(const key of Object.keys(sheet)) {
    if(!/^[A-Z]+[1-9]\d*$/.test(key))continue;
    const cell=sheet[key];const pos=XLSX.utils.decode_cell(key);
    if(pos.c>=headers.length) {if(cell?.f||String(cell?.v??"").trim())throw Error("Unexpected extra column: "+key);continue;}
    if(pos.r>0&&(cell?.f||String(cell?.v??"").trim()))numbers.add(pos.r);
  }
  if(!numbers.size||numbers.size>confirmationLimit)throw Error("Enter 1–"+confirmationLimit+" unique Way IDs.");
  const seen=new Set<string>();
  return [...numbers].sort((a,b)=>a-b).map(r=>{
    const cells=headers.map((_,c)=>sheet[XLSX.utils.encode_cell({r,c})]);
    if(cells.some(c=>c?.f))throw Error("Row "+(r+1)+": formulas are not allowed.");
    const vals=cells.map(c=>String(c?.v??"").trim());
    vals[0]=vals[0].toUpperCase();
    if(!vals[0]||vals[0].length>100||seen.has(vals[0]))throw Error("Row "+(r+1)+": duplicate or missing Way ID.");
    seen.add(vals[0]);
    return vals;
  });
}
