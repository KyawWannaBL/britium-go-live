// Collect all server pages before exposing a report, its totals or a download.
export async function completeReport(client:any,name:string,args:Record<string,unknown>,key:(r:any)=>string,current=()=>true) {
  if(args.p_from && args.p_to && String(args.p_from)>String(args.p_to)) throw new Error("Check the date range.");
  const rows:any[]=[], seen=new Set<string>();
  let first:any;
  do {
    if(!current()) throw new Error("Report superseded");
    const {data,error}=await client.rpc(name,{...args,p_offset:rows.length});
    if(error || !data?.ok || !Array.isArray(data.rows) || !Number.isSafeInteger(data.total) || data.total<0)
      throw new Error(error?.message || data?.error || "Incomplete report response");
    first ??= data;
    if(data.total!==first.total || (!data.rows.length && rows.length<data.total) || rows.length+data.rows.length>data.total)
      throw new Error("Report changed while loading. Refresh before exporting.");
    for(const row of data.rows) {
      const id=key(row);
      if(!id || seen.has(id)) throw new Error("Missing or repeated report key. Refresh before exporting.");
      seen.add(id);
      rows.push(row);
    }
  } while(rows.length<first.total);
  return {...first,rows};
}
