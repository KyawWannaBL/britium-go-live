import * as XLSX from "xlsx";
import {specs,inputType,validatePatch,type Kind,type Patch,type Value,type SheetSpec} from "./financeAssignmentModel";
export const originalHashes:Record<Kind,string>={reports:"aea2e854ebcb37a4e80881f89c7ddfafc196f15080cbb2130fee1862382043c7",questions:"d375428769c15a6dc4853ed38ba6a03f3bd47225838834d566531461a9be8377"};
export function decode(b64:string){const bytes=Uint8Array.from(atob(b64),c=>c.charCodeAt(0));return XLSX.read(bytes,{type:"array",cellFormula:true,cellNF:true,cellStyles:true,cellDates:false,sheetStubs:true});}
export function verifyBook(kind:Kind,wb:XLSX.WorkBook){
 if(wb.SheetNames.length!==specs[kind].length||specs[kind].some(s=>!wb.Sheets[s.name]))throw Error("Workbook does not match the supplied Finance template. Select "+kind);
 for(const s of specs[kind]){const ws=wb.Sheets[s.name];if(!ws["!ref"]||XLSX.utils.decode_range(ws["!ref"]).e.r+1!==s.end&&s.name!=="November COD bridge"&&s.name!=="ငွေစာရင်းတိုက်ဆိုင်မှု")throw Error("Unexpected worksheet size: "+s.name);}
 const q=wb.Sheets["မေးခွန်းနှင့်အဖြေ"];
 if(kind==="questions"&&Array.from({length:104},(_,i)=>q?.["B"+(i+7)]?.v).some((v,i)=>v!=="Q"+String(i+1).padStart(3,"0")))throw Error("Question IDs do not match Q001–Q104.");
}
export function rawValue(ws:XLSX.WorkSheet,patch:Patch,sheet:string,addr:string):Value {return Object.prototype.hasOwnProperty.call(patch[sheet]||{},addr)?patch[sheet][addr]:(ws[addr]?.v??null) as Value;}
export function cellText(ws:XLSX.WorkSheet,patch:Patch,spec:SheetSpec,addr:string){
 const c=ws[addr];if(c?.f)return "Calculated in Excel";
 const v=rawValue(ws,patch,spec.name,addr);if(v===null||v===undefined)return "";
 if(inputType(spec,addr)==="date"&&typeof v==="number")return new Date(Date.UTC(1899,11,30)+v*86400000).toISOString().slice(0,10);
 if(!Object.prototype.hasOwnProperty.call(patch[spec.name]||{},addr)&&c?.w!=null)return String(c.w);
 return String(v);
}
export function applyPatch(wb:XLSX.WorkBook,kind:Kind,patch:Patch){
 validatePatch(kind,patch);
 for(const [sheet,cells] of Object.entries(patch))for(const [addr,value] of Object.entries(cells)){
  const ws=wb.Sheets[sheet];if(ws[addr]?.f)throw Error("Formula is protected: "+sheet+"!"+addr);
  const old=ws[addr];if(value===null){if(old){const next={...old,t:"z" as const};delete next.v;delete next.w;delete next.h;ws[addr]=next;}continue;}
  // User strings are written as string cells, never formula or hyperlink objects.
  const next:any={...old,v:value,t:typeof value==="number"?"n":typeof value==="boolean"?"b":"s"};delete next.w;delete next.h;delete next.f;delete next.l;
  if(inputType(specs[kind].find(s=>s.name===sheet)!,addr)==="date")next.z="yyyy-mm-dd";
  ws[addr]=next;
 }
 // Preserve formulas but never show historical cached results after editing.
 for(const name of wb.SheetNames)for(const cell of Object.values(wb.Sheets[name]))if(cell&&typeof cell==="object"&&"f" in cell){delete (cell as any).v;delete (cell as any).w;}
}
