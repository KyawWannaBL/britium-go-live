import * as XLSX from "xlsx";

export const confirmationLimit = 100;
export const custodyHeaders = ["Way ID","Manifest Reference","Physical Receiver Name","Signed Provider Receipt Reference","Evidence / Photo Reference"];
export const csHeaders = ["Way ID","Outcome","Reason","Verification Notes","Evidence Reference"];

// Keep the import headers stable; these plain-language captions and examples are guidance only.
export const custodyFieldGuidance = [
 {key:"manifest",header:"Manifest Reference",label:"Handover list / manifest number",my:"ပါဆယ်လွှဲပြောင်းစာရင်း အမှတ်",example:"e.g. RE-YGN-20261228-001",help:"Enter the actual dispatch / handover list reference. Use the same genuine number for Ways on the same manifest.",helpMy:"တကယ်အသုံးပြုထားသော ပါဆယ်လွှဲပြောင်းစာရင်းအမှတ် ထည့်ပါ။ စာရင်းတစ်ခုတည်းရှိ Way များအတွက် အမှတ်တူ ပြန်သုံးနိုင်ပါသည်။",min:5,max:500},
 {key:"receiver",header:"Physical Receiver Name",label:"Received by (person's name)",my:"ပါဆယ်လက်ခံသူ အမည်",example:"e.g. Ko Aung Aung",help:"Enter the actual provider staff member who physically accepted the parcels, not the provider company name.",helpMy:"ပါဆယ်ကို လက်တွေ့လက်ခံခဲ့သော ပြင်ပပို့ဆောင်ရေးဝန်ထမ်းအမည် ထည့်ပါ။ ကုမ္ပဏီအမည် မဟုတ်ပါ။",min:3,max:200},
 {key:"receipt",header:"Signed Provider Receipt Reference",label:"Signed receipt / acknowledgement number",my:"လက်မှတ်ထိုး လက်ခံပြေစာအမှတ်",example:"e.g. RE-RCP-00125",help:"Enter the number or actual document ID on the signed acknowledgement. If it has no printed number, use its existing filing reference; do not invent a receipt number.",helpMy:"လက်မှတ်ထိုး လက်ခံပြေစာပေါ်ရှိ အမှတ် သို့မဟုတ် သိမ်းထားသော စာရွက်စာတမ်းအညွှန်း ထည့်ပါ။ မရှိသောအမှတ် မဖန်တီးပါနှင့်။",min:5,max:500},
 {key:"proof",header:"Evidence / Photo Reference",label:"Supporting document or photo reference",my:"အထောက်အထားဖိုင် / ဓာတ်ပုံ အညွှန်း",example:"e.g. RE-RCP-00125-signed.jpg",help:"Enter the actual retained file name, document ID or internal evidence reference. This box records a reference; it does not upload the file.",helpMy:"သိမ်းဆည်းပြီးသော လက်မှတ်ထိုးပြေစာ ဓာတ်ပုံ/ PDF ဖိုင်အမည် သို့မဟုတ် အထောက်အထားအညွှန်း ထည့်ပါ။ ဤအကွက်၌ အမှတ်သာ သိမ်းသည်၊ ဖိုင်တင်ခြင်း မဟုတ်ပါ။",min:5,max:500}
] as const;
export type CustodyEvidence = Record<(typeof custodyFieldGuidance)[number]["key"],string>;
export function nextCustodyEvidence(row:CustodyEvidence){
 return custodyFieldGuidance.find(f=>row[f.key].trim().length<f.min||row[f.key].length>f.max);
}
export function buildConfirmationWorkbook(headers: string[], rows: string[][] = []) {
  const book = XLSX.utils.book_new();
  const sheet = XLSX.utils.aoa_to_sheet([headers,...rows]);
  sheet["!cols"] = headers.map(h=>({wch:Math.max(22,h.length+4)}));
  XLSX.utils.book_append_sheet(book,sheet,"Confirmations");
  const instructionRows = [
    ["Maximum "+confirmationLimit+" unique Way IDs per file. Use the exact column headers."],
    ["Provide actual evidence; never invent a receipt, delivery outcome or payment."],
    ["Upload for preview, review every row, then explicitly confirm. A rejected row rolls back the entire file."],
    ["အချက်အလက်မှန်ကန်မှုနှင့် အထောက်အထား စိစစ်ပြီးမှ အတည်ပြုပါ။ စာရင်းတင်ခြင်းသည် ငွေရှင်းခြင်း မဟုတ်ပါ။"]
  ];
  const isCustody=headers.length===custodyHeaders.length&&headers.every((h,i)=>h===custodyHeaders[i]);
  if(isCustody){
   instructionRows.push(["Examples are for guidance only; do not copy them as actual evidence. The Confirmations sheet is blank for real records."],["ဥပမာအမှတ်များကို အမှန်တကယ် အထောက်အထားအဖြစ် မသုံးပါနှင့်။"]);
   instructionRows.push(["Column / အကွက်","What to enter","မြန်မာလမ်းညွှန်","Example only"]);
   instructionRows.push(["Way ID","Actual Delivery Way ID from dispatch scan","လက်တွေ့ Dispatch Scan လုပ်ထားသော Way ID ထည့်ပါ။","e.g. actual scanned Way ID"]);
   for(const f of custodyFieldGuidance)instructionRows.push([f.header,f.help,f.helpMy,f.example]);
  }
  const instructions=XLSX.utils.aoa_to_sheet(instructionRows);
  instructions["!cols"]=isCustody?[{wch:42},{wch:75},{wch:85},{wch:36}]:[{wch:110}];
  XLSX.utils.book_append_sheet(book,instructions,"Instructions");
  return book;
}
export function downloadConfirmationTemplate(headers:string[],filename:string,rows:string[][]=[]){
 XLSX.writeFile(buildConfirmationWorkbook(headers,rows),filename);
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
