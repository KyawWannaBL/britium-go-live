export type StaffMember={staff_key:number;department:string;staff_name:string;staff_code:string;role:string;branch:string;active:boolean;capability:string;done:number;outstanding:number};
export type StaffItem={staff_key:number|null;department:string;kind:"DONE"|"OUTSTANDING";status:string;title:string;instruction:string;at_time:string|null;reference:string|null};
export type SharedItem={department:string;branch:string;status:string;title:string;instruction:string;pending_count:number|null;ref:string|null};
export type StaffReadiness={ok:true;generated_at:string;finance_date:string;warehouse_date:string;finance_today:string;warehouse_today:string;warehouse_cutoff:string;finance_optional:boolean;finance_available:boolean;finance_mode:string;warehouse_mode:string;staff:StaffMember[];items:StaffItem[];shared:SharedItem[]};
export const staffLabels:Record<string,string>={
 FINANCE:"ဘဏ္ဍာရေး / Finance",WAREHOUSE:"ဂိုဒေါင် / Warehouse",TRAINING:"လေ့ကျင့်ဆဲ / Training",SCHEDULED:"စတင်ရက်သတ်မှတ်ပြီး / Scheduled",ACTIVE:"မဖြစ်မနေ / Mandatory",
 ENTRY_REVIEW:"ပြုစု / စစ်ဆေးနိုင်",ENTRY:"ပြုစုနိုင်",REVIEW:"သီးခြားစစ်ဆေးနိုင်",SUPERVISOR:"ဂိုဒေါင်ကြီးကြပ်သူ",NO_WRITE:"ကြည့်ရှုရန် / လုပ်ပိုင်ခွင့်မရှိ",
 DONE:"ဆောင်ရွက်ပြီး",OUTSTANDING:"ဆက်လုပ်ရန်",SUBMITTED:"အထောက်အထားတင်ပြီး",VERIFIED:"သီးခြားအတည်ပြုပြီး",RETURNED:"ပြင်ဆင်ရန် ပြန်ပို့ပြီး",RETURNED_TO_PREPARER:"ပြုစုသူ ပြန်ပြင်ရန်",OPEN_EXCEPTION:"မရှင်းလင်းသေးသော ကွာခြားချက်",
 REGISTERED_BATCH:"ပါဆယ်စာရင်းတင်ပြီး",DOCUMENT_UPLOADED:"အထောက်အထားတင်ပြီး",ASSIGNMENTS_COMPLETE:"နေ့စဉ်စာရင်း ပြီးစီး",NO_PARCELS:"ပါဆယ်မရှိ အတည်ပြုပြီး",EVIDENCE_OVERDUE:"၂၄ နာရီပြည့် အထောက်အထားတင်ရန်",UNASSIGNED:"တာဝန်ရှိသူ မသတ်မှတ်ရသေး",INDEPENDENT_REVIEW:"သီးခြားစစ်ဆေးရန်",FOLLOW_UP:"ဆက်လုပ်ရန်",PARCELS_PENDING:"ပါဆယ်စာရင်းတင်ရန်",SIGNOFF_PENDING:"နေ့စဉ်အတည်ပြုရန်",HISTORICAL_NO_SIGNOFF:"ယခင်ရက် မှတ်တမ်းမတွေ့"
};
export const staffLabel=(v:string)=>staffLabels[v]||v;
export const mmTime=(v:string|null)=>v?new Date(v).toLocaleString("en-GB",{timeZone:"Asia/Yangon"}):"—";
export const staffGuidance="လုပ်ဆောင်ပြီး အရေအတွက်သည် ဝန်ထမ်းက မှတ်တမ်းတင်ထားသော ဆောင်ရွက်ချက်များသာ ဖြစ်သည်။ တာဝန်အပြီးသတ်မှု သို့မဟုတ် ကျွမ်းကျင်မှုအဆင့် မဟုတ်ပါ။ အမည်တပ်မထားသော တာဝန်များကို ဌာန/ရုံးခွဲ၏ စုပေါင်းတာဝန်အဖြစ် သီးခြားဖော်ပြထားသည်။ အထောက်အထား တင်ရန်ကျန်သည်ကို Batch တင်သူထံ ချိတ်ဆက်ဖော်ပြထားသော်လည်း ခွင့်ပြုထားသော အခြားကြီးကြပ်သူလည်း တင်နိုင်ပါသည်။ လေ့ကျင့်ဆဲကာလတွင် ပိတ်ပင်မှုအသစ် မရှိပါ။";
export const dateGuidance="ရွေးထားသော ဘဏ္ဍာရေးရက်၏ နောက်ဆုံးစစ်ဆေးမှုအခြေအနေကို ဖော်ပြသည်။ ဂိုဒေါင်အထောက်အထားကို ရွေးထားသောရက်၏ နောက်ဆုံးအချိန် (ယနေ့ဆို လက်ရှိအချိန်) အထိတွက်ထားသည်။ ယခင်ရက်၏ ကျန်ပါဆယ်အရေအတွက်ကို ပြန်လည်တွက်ချက်မထားပါ။ ဝန်ထမ်းစာရင်းနှင့် လုပ်ပိုင်ခွင့်သည် လက်ရှိစာရင်းဖြစ်သည်။";
export function staffSelection(r:StaffReadiness,department:string,staffKey:string){
 const staff=r.staff.filter(p=>(department==="ALL"||p.department===department)&&(staffKey==="ALL"||String(p.staff_key)===staffKey));
 const keys=new Set(staff.map(p=>p.staff_key));
 const items=r.items.filter(i=>(department==="ALL"||i.department===department)&&(i.staff_key===null?staffKey==="ALL":keys.has(i.staff_key)));
 const shared=r.shared.filter(i=>department==="ALL"||i.department===department);
 return {staff,items,shared};
}
export function makeStaffReadinessTables(r:StaffReadiness,department="ALL",staffKey="ALL"){
 const {staff,items,shared}=staffSelection(r,department,staffKey),byKey=new Map(r.staff.map(p=>[p.staff_key,p]));
 return [
 {name:"Report information",title:"အစီရင်ခံစာ အချက်အလက်",headers:["အချက်အလက်","တန်ဖိုး"],rows:[
 ["ဘဏ္ဍာရေး လုပ်ငန်းရက်",r.finance_date],["ဂိုဒေါင် လုပ်ငန်းရက်",r.warehouse_date],["ဘဏ္ဍာရေး အခြေအနေ",staffLabel(r.finance_mode)],["ဂိုဒေါင် အခြေအနေ",staffLabel(r.warehouse_mode)],["ဘဏ္ဍာရေးလုပ်ငန်းရက်",!r.finance_available?"စနစ်မစတင်မီ":r.finance_optional?"ရုံးပိတ်ရက် / ဆန္ဒအလျောက်":"လုပ်ငန်းရက်"],["အစီရင်ခံစာ ထုတ်ချိန် (မြန်မာ)",mmTime(r.generated_at)],["ဂိုဒေါင်အထောက်အထား ဖြတ်ချိန်",mmTime(r.warehouse_cutoff)],["ရွေးချယ်ထားသောဌာန",department==="ALL"?"အားလုံး":staffLabel(department)],["ရွေးချယ်ထားသောဝန်ထမ်း",staffKey==="ALL"?"အားလုံး":staff[0]?.staff_name||"—"],["ဖတ်ရှုရန် လမ်းညွှန်",staffGuidance],["ရက်စွဲ သတ်မှတ်ချက်",dateGuidance]]},
 {name:"Staff summary",title:"ဝန်ထမ်းအလိုက် အခြေအနေ",headers:["ဌာန","ဝန်ထမ်းအမည်","ဝန်ထမ်းကုဒ်","ရုံးခွဲ","Role","လုပ်ပိုင်ခွင့်","လက်ရှိအကောင့်","လုပ်ဆောင်ပြီး","ဆက်လုပ်ရန်"],rows:staff.map(p=>[staffLabel(p.department),p.staff_name,p.staff_code,p.branch,p.role,staffLabel(p.capability),p.active?"Active":"Inactive / history",p.done,p.outstanding])},
 {name:"Task details",title:"လုပ်ဆောင်ချက် အသေးစိတ်နှင့် လမ်းညွှန်",headers:["ဌာန","ဝန်ထမ်း","ဝန်ထမ်းကုဒ်","အမျိုးအစား","အခြေအနေ","တာဝန်","မှတ်တမ်း / သတ်မှတ်ချိန် (မြန်မာ)","ရည်ညွှန်းချက်","မြန်မာလမ်းညွှန်"],rows:items.map(i=>[staffLabel(i.department),byKey.get(i.staff_key??-1)?.staff_name||"အမည်မတွေ့",byKey.get(i.staff_key??-1)?.staff_code||"—",staffLabel(i.kind),staffLabel(i.status),i.title,mmTime(i.at_time),i.reference||"—",i.instruction])},
 {name:"Shared tasks",title:"အမည်မသတ်မှတ်ရသေးသော စုပေါင်းတာဝန်",headers:["ဌာန","ရုံးခွဲ","အခြေအနေ","တာဝန်","ကျန်ပါဆယ်","ရည်ညွှန်းချက်","မြန်မာလမ်းညွှန်"],rows:shared.map(i=>[staffLabel(i.department),i.branch,staffLabel(i.status),i.title,i.pending_count??"—",i.ref||"—",i.instruction])}
 ];
}
export function staffReadinessPrintHtml(r:StaffReadiness,department="ALL",staffKey="ALL"){
 const escape=(v:unknown)=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]!));
 const tables=makeStaffReadinessTables(r,department,staffKey);
 return '<!doctype html><html lang="my"><head><meta charset="utf-8"><title>Britium Daily Staff Readiness '+escape(r.finance_date)+'</title><style>@page{size:A4 landscape;margin:10mm}body{font-family:"Noto Sans Myanmar","Myanmar Text","Padauk",Arial,sans-serif;color:#10243a;font-size:11px}h1{font-size:20px}h2{font-size:15px;color:#173e5b;break-after:avoid}table{border-collapse:collapse;width:100%;margin-bottom:16px;table-layout:auto}thead{display:table-header-group}th,td{border:1px solid #b8c5d0;padding:6px;text-align:left;vertical-align:top;overflow-wrap:anywhere}th{background:#dbe8f0}tr{break-inside:avoid}p{line-height:1.6}.print{padding:9px;background:#0b3753;color:white;border:0;border-radius:4px}@media print{.print{display:none}}</style></head><body><button class="print" onclick="window.print()">Print / Save as PDF</button><h1>Britium Express — နေ့စဉ် ဝန်ထမ်းအဆင်သင့်ဖြစ်မှု</h1>'+tables.map(t=>'<h2>'+escape(t.title)+'</h2><table><thead><tr>'+t.headers.map(h=>'<th>'+escape(h)+'</th>').join('')+'</tr></thead><tbody>'+(t.rows.length?t.rows.map(row=>'<tr>'+row.map(v=>'<td>'+escape(v)+'</td>').join('')+'</tr>').join(''):'<tr><td colspan="'+t.headers.length+'">မှတ်တမ်းမရှိပါ / No recorded items</td></tr>')+'</tbody></table>').join('')+'</body></html>';
}
