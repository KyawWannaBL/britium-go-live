// Template definitions contain only worksheet structure, not private finance records.
export type Kind = "reports" | "questions";
export type Value = string | number | boolean | null;
export type Patch = Record<string, Record<string, Value>>;
export type SheetSpec = { name:string; header:number; start:number; end:number; input:string; numeric?:string; dates?:string; };
export const specs: Record<Kind, SheetSpec[]> = {
 reports: [
 {name:"Submission tracker",header:7,start:8,end:17,input:"G H I J K L M N",dates:"H K N"},
 {name:"November COD bridge",header:7,start:16,end:16,input:""},
 {name:"Daily cash and bank",header:7,start:8,end:154,input:"D E F G H I J K L M N P Q R S T X Y Z",numeric:"E F G H I J K L M N P Q R S T"},
 {name:"October cash close",header:7,start:8,end:22,input:"B C D E F G H K L",numeric:"D E F G H"},
 {name:"October merchant close",header:7,start:8,end:83,input:"C D E F G H I",numeric:"D E F"},
 {name:"External payments",header:7,start:8,end:257,input:"B C D E F G H I",dates:"D",numeric:"F"},
 {name:"Payment allocations",header:7,start:8,end:607,input:"B C D E F G H I",dates:"E",numeric:"F"},
 {name:"Provider receipts",header:7,start:8,end:1507,input:"C D E F G H I J K L M O P R S T",dates:"G H P",numeric:"J K L M O"},
 {name:"Journal corrections",header:7,start:8,end:141,input:"K L M N O P Q R S T",dates:"R",numeric:"O"},
 {name:"Merchant outstanding",header:7,start:8,end:159,input:"E F G H I M N P Q R",numeric:"E F G H I M N P"},
 {name:"Prepaid fee claims",header:7,start:8,end:307,input:"B C D E F G H I J K M N P Q",dates:"G",numeric:"I J K M N"},
 {name:"Cash flow shortage",header:7,start:8,end:56,input:"Q R T V W",numeric:"Q R T"},
 {name:"November registered Ways",header:7,start:8,end:2411,input:""},
 {name:"Direct November receipts",header:7,start:8,end:1315,input:""},
 {name:"Royal November statement",header:7,start:8,end:526,input:""},
 {name:"Evidence index",header:7,start:8,end:307,input:"B C D E F G H I J K L M",dates:"D",numeric:"I"},
 {name:"START.HERE",header:7,start:8,end:15,input:""},
 ],
 questions:[
 {name:"အကျဉ်းချုပ်",header:5,start:6,end:32,input:""},
 {name:"မေးခွန်းနှင့်အဖြေ",header:6,start:7,end:110,input:"E F G H I J K M N O P",numeric:"F",dates:"J O"},
 {name:"အထောက်အထား",header:6,start:7,end:266,input:"C D E F G H I J K L M",dates:"G",numeric:"H"},
 {name:"ငွေစာရင်းတိုက်ဆိုင်မှု",header:19,start:20,end:38,input:"C D E",numeric:"C"},
 ],
};
export function editable(spec:SheetSpec,address:string):boolean {
 const m=/^([A-Z]+)(\d+)$/.exec(address);
 return !!m && Number(m[2])>=spec.start && Number(m[2])<=spec.end && spec.input.split(" ").includes(m[1]);
}
export function inputType(spec:SheetSpec,address:string):"number"|"date"|"text" {
 const col=address.replace(/\d+$/,"");
 return spec.numeric?.split(" ").includes(col)?"number":spec.dates?.split(" ").includes(col)?"date":"text";
}
const choices:Record<string,Record<string,string[]>>={
 "Submission tracker":{L:["Recommend approval","Return for correction","Escalate / hold"],M:["Approved","Returned","Held"]},
 "Provider receipts":{I:["Delivered","RTO","Cancelled","Pending"]},
 "Prepaid fee claims":{F:["All paid","RTO","Other - hold"]},
 "Evidence index":{L:["Verified","Hold","Incomplete","Not applicable"]},
 "မေးခွန်းနှင့်အဖြေ":{K:["မဖြေကြားရသေး","စိစစ်ဆဲ","တင်ပြပြီး","မသက်ဆိုင်"],M:["မစစ်ရသေး","ပြန်လည်ပြင်ဆင်ရန်","အတည်ပြုပြီး"]},
 "အထောက်အထား":{D:["ဘဏ်ရှင်းတမ်း","ငွေသားစာရင်း","Voucher","ကုန်သည်စာရင်း","Way / POD","လစာစာရင်း","System / GL","KBZPay","အခြား"],L:["မစစ်ရသေး","ထပ်မံလိုအပ်","အတည်ပြုပြီး"]},
};
export const inputOptions=(spec:SheetSpec,address:string):string[]|undefined=>choices[spec.name]?.[address.replace(/\d+$/,"")];
export function convertInput(spec:SheetSpec,address:string,raw:string):Value {
 if(!editable(spec,address))throw Error("Source and formula cells cannot be edited.");
 if(raw.trim()==="")return null;
 const options=inputOptions(spec,address);
 if(options&&!options.includes(raw))throw Error("Select one of the predefined workbook values.");
 const kind=inputType(spec,address);
 if(kind==="number"){
  if(!/^-?\d+(\.\d{1,2})?$/.test(raw.trim())||!Number.isFinite(Number(raw))||Math.abs(Number(raw))>=1e14)throw Error("Enter a valid MMK number (up to two decimal places), or leave blank.");
  return Number(raw);
 }
 if(kind==="date"){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(raw)||!Number.isFinite(Date.parse(raw+"T00:00:00Z"))||new Date(raw+"T00:00:00Z").toISOString().slice(0,10)!==raw)throw Error("Select a valid date.");
  // Excel 1900 date serial, so SUMIFS/date comparisons remain numeric.
  return Math.round((Date.parse(raw+"T00:00:00Z")-Date.UTC(1899,11,30))/86400000);
 }
 if(raw.length>4000)throw Error("Text must not exceed 4,000 characters.");
 return raw;
}
export function validatePatch(kind:Kind,patch:unknown):asserts patch is Patch {
 if(!patch||typeof patch!=="object"||Array.isArray(patch))throw Error("Invalid draft data.");
 for(const [sheet,cells] of Object.entries(patch)){
  const spec=specs[kind].find(s=>s.name===sheet);
  if(!spec||!cells||typeof cells!=="object"||Array.isArray(cells))throw Error("Invalid worksheet draft.");
  for(const [addr,value] of Object.entries(cells)){
   if(inputOptions(spec,addr)&&value!==null&&!inputOptions(spec,addr)!.includes(String(value)))throw Error("Invalid predefined selection "+sheet+"!"+addr);
   if(!editable(spec,addr)||!(value===null||typeof value==="string"&&value.length<=4000||typeof value==="number"&&Number.isFinite(value)&&Math.abs(value)<1e14||typeof value==="boolean"))throw Error("Invalid or protected cell "+sheet+"!"+addr);
  }
 }
}
export const wayKey=(v:unknown)=>typeof v==="string"?v.trim().toUpperCase():"";
export function uniqueWayIndex<T extends {delivery_way_id?:unknown}>(rows:T[]):Map<string,T>{
 const result=new Map<string,T>(),duplicate=new Set<string>();
 for(const r of rows){const key=wayKey(r.delivery_way_id);if(!key||duplicate.has(key))continue;if(result.has(key)){result.delete(key);duplicate.add(key);}else result.set(key,r);}
 return result;
}
