// Server-authoritative routing; do not infer grouping from a browser flag or a Way ID string.
export type GroupingStage = {
  id: string;
  parcel_sequence: number;
  revision: number;
  status: "STAGED" | "RESERVED" | "FINALIZED";
  merchant_code: string;
  owned: boolean;
  way_id: string | null;
  editor_snapshot?: Record<string, unknown> | null;
};
export type WarehouseHeldSlot = { way_id:string; parcel_sequence:number; hold_reason:string; latest_review?:string|null; review_submitted_at?:string|null };
export type GroupingPickupState = {
  pickup_id: string;
  managed: boolean;
  pickup_date: string | null;
  rows: GroupingStage[];
  protected_sequences: number[];
  warehouse_held_rows?: WarehouseHeldSlot[];
};
type RpcClient = { rpc: (name: string, params: Record<string, unknown>) => PromiseLike<{data: any; error: any}> };

export async function readGroupingPickupState(client: RpcClient, pickupId: string): Promise<GroupingPickupState> {
  const {data,error}=await client.rpc("be_wayid_grouping_pickup_state_v1",{p_pickup_id:pickupId});
  if(error || data?.ok!==true || typeof data.managed!=="boolean" || !Array.isArray(data.rows) ||
     !Array.isArray(data.protected_sequences) ||
     (data.managed && !/^\d{4}-\d{2}-\d{2}$/.test(String(data.pickup_date)))) {
    throw new Error(error?.message || "Unable to verify Way ID grouping state. Refresh before saving.");
  }
  const sequences=new Set<number>();
  for(const row of data.rows){
    if(!row || typeof row.id!=="string" || !Number.isInteger(row.parcel_sequence) || row.parcel_sequence<1 ||
        sequences.has(row.parcel_sequence) || !Number.isInteger(row.revision) || row.revision<1 ||
        !["STAGED","RESERVED","FINALIZED"].includes(row.status) || typeof row.owned!=="boolean" ||
        (row.status==="FINALIZED" && !/^D\d{4}-[A-Z0-9]+-\d{4}$/.test(String(row.way_id))) ||
        (row.status!=="FINALIZED" && row.way_id!=null)) {
      throw new Error("Unexpected grouping state. Refresh and retry.");
    }
    if(!row.owned && row.editor_snapshot!=null) throw new Error("Unexpected grouping ownership response.");
    sequences.add(row.parcel_sequence);
  }
  if(data.protected_sequences.some((x:unknown)=>!Number.isInteger(x)||Number(x)<1||sequences.has(Number(x)))) {
    throw new Error("Unexpected protected Way ID response.");
  }
  const held=data.warehouse_held_rows??[];
  if(!Array.isArray(held)||held.some((r:any)=>!r||!/^D1231-[A-Z0-9]+-\d{4}$/.test(r.way_id)||!Number.isInteger(r.parcel_sequence)||r.parcel_sequence<1||typeof r.hold_reason!=="string"))throw new Error("Unexpected warehouse-held status. Refresh before saving.");
  return {pickup_id:pickupId,managed:data.managed,pickup_date:data.pickup_date,rows:data.rows,protected_sequences:data.protected_sequences,warehouse_held_rows:held};
}

export function groupingDisposition(state: GroupingPickupState, sequence: number): "LEGACY"|"STAGE"|"LOCKED"|"FINALIZED"|"PROTECTED" {
  if(state.warehouse_held_rows?.some(r=>r.parcel_sequence===sequence))return "PROTECTED";
  const stage=state.rows.find(g=>g.parcel_sequence===sequence);
  if(stage?.status==="FINALIZED") return "FINALIZED";
  if(stage&&!stage.owned)return "LOCKED";
  if(stage)return "STAGE";
  if(!state.managed)return "LEGACY";
  if(state.protected_sequences.includes(sequence))return "PROTECTED";
  return "STAGE";
}
export const groupingProvisionalReference=(pickupId:string,sequence:number)=>"TQR-"+pickupId.trim().toUpperCase()+"-"+sequence;

export async function stageGroupingEditor(client: RpcClient,state:GroupingPickupState,sequence:number,expected:GroupingStage|undefined,payload:Record<string,unknown>,editor:Record<string,unknown>):Promise<GroupingStage>{
  if(groupingDisposition(state,sequence)!=="STAGE")throw new Error("This registration cannot enter the new Way ID queue.");
  if(payload.pickup_id!==state.pickup_id||payload.parcel_sequence!==sequence)throw new Error("Pickup or parcel changed; refresh before saving.");
  const current=state.rows.find(g=>g.parcel_sequence===sequence);
  if((current?.id??null)!==(expected?.id??null)||(current?.revision??null)!==(expected?.revision??null)||(current?.status??null)!==(expected?.status??null)) {
    throw new Error("Registration changed in another session. Refresh before saving.");
  }
  const snapshot={...editor};
  for(const k of ["proof_url","proof_ref","locationCandidate","grouping","groupingManaged","registrationExists","registrationVersion","waybillPublished","saved","delivery_way_id","pickup_id","parcel_sequence"])delete snapshot[k];
  const {data,error}=await client.rpc("be_wayid_grouping_stage_editor_v1",{
    p_payload:{...payload,delivery_way_id:groupingProvisionalReference(state.pickup_id,sequence)},
    p_expected_revision:expected?.revision??null,p_editor_snapshot:snapshot
  });
  if(error||data?.ok!==true||typeof data.id!=="string"||data.pickup_id!==state.pickup_id||
      data.parcel_sequence!==sequence||!Number.isInteger(data.revision)||data.revision!==(expected?.revision??0)+1||
      (expected&&data.id!==expected.id)||!["STAGED","RESERVED"].includes(data.status)||
      (expected?.status==="RESERVED"&&data.status!=="RESERVED")) {
    throw new Error(error?.message||"Staging was not confirmed. Refresh before retrying.");
  }
  return {id:data.id,parcel_sequence:sequence,revision:data.revision,status:data.status,merchant_code:data.merchant_code,owned:true,way_id:null};
}
