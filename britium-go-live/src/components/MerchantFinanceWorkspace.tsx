import { useEffect, useRef, useState, type FormEvent } from "react";
import { merchantFinanceRequest } from "@/lib/merchantFinanceWorkspace";
import { displayReportStatus, statementDate, statementMoney } from "@/pages/merchantReportModel";

type Label = (value: string) => string;
type Inquiry = {
  id: string;
  merchant_code: string;
  merchant_name: string;
  delivery_way_id: string;
  delivery_way_ids?: string[];
  message: string;
  created_at: string;
  reply: string | null;
  replied_at: string | null;
};
type PendingParcel = {
  delivery_way_id: string;
  recipient_name: string | null;
  township: string | null;
  settlement_state: string;
  parcel_net: number | null;
  batch_number: string | null;
};
type ReportPage<T> = { rows: T[]; has_more: boolean };

const financeButton = "rounded-lg border border-sky-700 px-3 py-2 text-sm font-semibold disabled:opacity-40";
const financeField = "w-full rounded-lg border border-slate-600 bg-slate-950 p-2 text-white";
const selectionLimit = 100;

function inquiryWayIds(inquiry: Inquiry) {
  return inquiry.delivery_way_ids?.length ? inquiry.delivery_way_ids : [inquiry.delivery_way_id];
}

function useReport<T>(action: string, revision: number, offset: number, search = "", filter = "") {
  const [state,setState] = useState<{ data?: ReportPage<T>; error?: string; loading: boolean }>({loading:true});
  useEffect(() => {
    const controller = new AbortController();
    setState({loading:true});
    void merchantFinanceRequest<ReportPage<T>>(action,{offset,search,filter},controller.signal).then(data => {
      if (!controller.signal.aborted) setState({data,loading:false});
    }).catch(error => {
      if (!controller.signal.aborted) setState({error:error.message,loading:false});
    });
    return () => controller.abort();
  },[action,revision,offset,search,filter]);
  return state;
}

function PageButtons({ offset, setOffset, hasMore, busy, label, buttonClass }: {
  offset:number; setOffset:(offset:number)=>void; hasMore:boolean; busy:boolean; label:Label; buttonClass:string;
}) {
  return <div className="flex flex-wrap gap-2">
    <button type="button" className={buttonClass} disabled={busy||offset===0} onClick={() => setOffset(Math.max(0,offset-25))}>{label("Previous")}</button>
    <button type="button" className={buttonClass} disabled={busy||!hasMore} onClick={() => setOffset(offset+25)}>{label("Next")}</button>
  </div>;
}

function MessageForm({ send, close, submitLabel, label, buttonClass, fieldClass }: {
  send:(text:string,id:string)=>Promise<void>; close:()=>void; submitLabel:string; label:Label; buttonClass:string; fieldClass:string;
}) {
  const [message,setMessage] = useState("");
  const [error,setError] = useState("");
  const [busy,setBusy] = useState(false);
  const lock = useRef(false);
  const retry = useRef<{ text: string; id: string }>();
  async function submit(event:FormEvent) {
    event.preventDefault();
    if (lock.current || message.trim().length<3) return;
    lock.current = true;
    setBusy(true);
    setError("");
    const text = message.trim();
    const id = retry.current?.text===text ? retry.current.id : crypto.randomUUID();
    retry.current = {id,text};
    try { await send(text,id); close(); }
    catch (failure) {setError(label(failure instanceof Error ? failure.message : "Try again."));}
    finally {lock.current=false;setBusy(false);}
  }
  return <form className="my-3 grid gap-2" onSubmit={event => void submit(event)}>
    <label className="grid gap-1 text-sm font-semibold">{label("Message")}
      <textarea className={fieldClass} value={message} onChange={e=>setMessage(e.target.value)} rows={3} minLength={3} maxLength={2000} required disabled={busy}/>
    </label>
    {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
    <div className="flex flex-wrap gap-2"><button className={buttonClass} disabled={busy||message.trim().length<3}>{submitLabel}</button>
      <button type="button" className={buttonClass} disabled={busy} onClick={close}>{label("Cancel")}</button></div>
  </form>;
}

export function MerchantPendingSettlement({ label, revision, openWay }: { label:Label; revision:number; openWay:(way:string)=>void }) {
  const [offset,setOffset] = useState(0);
  const [historyOffset,setHistoryOffset] = useState(0);
  const [search,setSearch] = useState("");
  const [query,setQuery] = useState("");
  const [version,setVersion] = useState(0);
  const [selected,setSelected] = useState<Set<string>>(() => new Set());
  const [messageWays,setMessageWays] = useState<string[]>([]);
  const [notice,setNotice] = useState("");
  const pending = useReport<PendingParcel>("pending",revision,offset,query);
  const history = useReport<Inquiry>("messages",version+revision,historyOffset);
  const pageWays = pending.data?.rows.map(row=>row.delivery_way_id) ?? [];
  const selectedOnPage = pageWays.filter(way=>selected.has(way)).length;
  const pageChecked = pageWays.length > 0 && selectedOnPage === pageWays.length;
  const composing = messageWays.length > 0;

  function toggleWays(ways: string[], checked: boolean) {
    setSelected(current => {
      const next = new Set(current);
      for (const way of ways) {
        if (checked) next.add(way);
        else next.delete(way);
      }
      return next.size <= selectionLimit ? next : current;
    });
  }

  function compose(ways: string[]) {
    setNotice("");
    setMessageWays(ways);
  }
  return <div className="space-y-4">
    <section className="merchant-panel space-y-3">
      <h2 className="merchant-heading">{label("Pending settlements")}</h2>
      <form className="flex flex-wrap gap-2" onSubmit={event=>{event.preventDefault();setOffset(0);setQuery(search.trim());}}>
        <input className="merchant-field max-w-sm" aria-label={label("Search pending settlements")} value={search}
          onChange={e=>setSearch(e.target.value)} placeholder={label("Way ID, recipient or batch")} maxLength={120}/>
        <button className="merchant-button">{label("Search")}</button>
      </form>
      {(pageWays.length>0||selected.size>0) && <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm" aria-live="polite">{label("Parcels selected")} {selected.size}/{selectionLimit}</span>
        <button type="button" className="merchant-button merchant-primary" disabled={composing||selected.size===0}
          onClick={()=>compose([...selected])}>{label("Message Finance about selected parcels")}</button>
        <button type="button" className="merchant-button" disabled={composing||selected.size===0}
          onClick={()=>setSelected(new Set())}>{label("Clear selection")}</button>
      </div>}
      {composing && <div className="merchant-inset rounded-lg p-3">
        <h3 className="font-semibold">{label("Message Finance")}</h3>
        <p className="mt-1 break-words text-sm">{messageWays.join(", ")}</p>
        <MessageForm send={async (message,id)=>{
          if (messageWays.length===1) await merchantFinanceRequest("send",{message,id,way:messageWays[0]});
          else await merchantFinanceRequest("send_batch",{message,id,ways:messageWays});
          toggleWays(messageWays, false);
          setHistoryOffset(0);setVersion(v=>v+1);setNotice(label("Message sent to the Finance inbox."));
        }} close={()=>setMessageWays([])} label={label} submitLabel={label("Send to Finance")} buttonClass="merchant-button merchant-primary" fieldClass="merchant-field"/>
      </div>}
      {notice&&<p role="status">{notice}</p>}
      {pending.loading && <p role="status">{label("Loading pending settlements…")}</p>}
      {pending.error && <p role="alert" className="merchant-error">{pending.error}</p>}
      {pending.data?.rows.length===0 && <p>{label("No pending parcels match this view.")}</p>}
      {pending.data && pending.data.rows.length>0 && <div className="merchant-table-wrap" tabIndex={0} aria-label={label("Pending settlements")}>
        <table className="merchant-table"><thead><tr>
          <th scope="col"><input type="checkbox" className="h-4 w-4 accent-amber-500" aria-label={label("Select all parcels on this page")}
            checked={pageChecked} ref={input=>{if(input) input.indeterminate=selectedOnPage>0&&!pageChecked;}}
            disabled={composing||(!pageChecked&&selected.size+pageWays.length-selectedOnPage>selectionLimit)}
            onChange={event=>toggleWays(pageWays,event.target.checked)}/></th>
          {["Delivery Way ID","Recipient","Settlement status","Parcel net","Finance"].map(title=><th key={title} scope="col">{label(title)}</th>)}
        </tr></thead>
          <tbody>{pending.data.rows.map(row=><tr key={row.delivery_way_id}>
            <td><input type="checkbox" className="h-4 w-4 accent-amber-500" aria-label={`${label("Select parcel")} ${row.delivery_way_id}`}
              checked={selected.has(row.delivery_way_id)} disabled={composing||(!selected.has(row.delivery_way_id)&&selected.size>=selectionLimit)}
              onChange={event=>toggleWays([row.delivery_way_id], event.target.checked)}/></td>
            <td><button type="button" className="merchant-link" onClick={()=>openWay(row.delivery_way_id)}>{row.delivery_way_id}</button></td>
            <td>{row.recipient_name||"—"}{row.township&&<span className="merchant-subline">{row.township}</span>}</td>
            <td>{label(displayReportStatus(row.settlement_state||"REVIEW_REQUIRED"))}{row.batch_number&&<span className="merchant-subline">{row.batch_number}</span>}</td>
            <td>{row.parcel_net==null?"—":statementMoney(row.parcel_net)}</td>
            <td><button type="button" className="merchant-button" disabled={composing} onClick={()=>compose([row.delivery_way_id])}>{label("Message Finance")}</button></td>
          </tr>)}</tbody></table>
      </div>}
      <PageButtons offset={offset} setOffset={setOffset} hasMore={!!pending.data?.has_more} busy={pending.loading} label={label} buttonClass="merchant-button"/>
    </section>
    <section className="merchant-panel space-y-3">
      <h3 className="merchant-heading">{label("Messages to Finance")}</h3>
      {history.loading&&<p role="status">{label("Loading messages…")}</p>}
      {history.error&&<p role="alert" className="merchant-error">{history.error}</p>}
      {history.data?.rows.length===0&&<p>{label("No messages to Finance yet.")}</p>}
      {history.data?.rows.map(row=><article key={row.id} className="merchant-record-card">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-x-3 gap-y-1">
            {inquiryWayIds(row).map(way=><button key={way} type="button" className="merchant-link" onClick={()=>openWay(way)}>{way}</button>)}
          </div>
          <span className="merchant-subline">{statementDate(row.created_at)}</span>
        </div>
        <p className="mt-2 whitespace-pre-wrap break-words">{row.message}</p>
        <div className="mt-2 border-t merchant-rim pt-2">{row.reply
          ? <><strong>{label("Finance reply")}</strong>{row.replied_at&&<span className="merchant-subline">{statementDate(row.replied_at)}</span>}
            <p className="mt-1 whitespace-pre-wrap break-words">{row.reply}</p></>
          : <span className="merchant-subline">{label("Awaiting Finance reply")}</span>}</div>
      </article>)}
      <PageButtons offset={historyOffset} setOffset={setHistoryOffset} hasMore={!!history.data?.has_more} busy={history.loading} label={label} buttonClass="merchant-button"/>
    </section>
  </div>;
}

const english = (value:string) => value;

export function EnterpriseMerchantFinanceInbox({ openWay }: { openWay:(code:string,way:string)=>void }) {
  const [offset,setOffset] = useState(0);
  const [version,setVersion] = useState(0);
  const [all,setAll] = useState(false);
  const [search,setSearch] = useState("");
  const [query,setQuery] = useState("");
  const [selected,setSelected] = useState<string>();
  const [notice,setNotice] = useState("");
  const inbox = useReport<Inquiry>("finance_inbox",version,offset,query,all?"all":"open");

  return <section id="settlement-inbox" role="tabpanel" className="space-y-4 rounded-xl border border-slate-700 bg-[#0a192f] p-4">
    <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-xl font-bold">Merchant messages</h2>
      <button type="button" className={financeButton} disabled={inbox.loading} onClick={()=>setVersion(v=>v+1)}>Refresh inbox</button></div>
    <div className="flex flex-wrap gap-2"><form className="flex gap-2" onSubmit={event=>{event.preventDefault();setQuery(search.trim());setOffset(0);}}>
      <input className={financeField} value={search} onChange={event=>setSearch(event.target.value)} aria-label="Search merchant messages" placeholder="Way ID or merchant" maxLength={120}/>
      <button className={financeButton}>Search</button>
    </form><button type="button" className={financeButton} aria-pressed={all} onClick={()=>{setAll(value=>!value);setOffset(0);}}>{all?"Show awaiting reply":"Show all messages"}</button></div>
    {notice&&<p role="status" className="text-emerald-300">{notice}</p>}
    {inbox.loading&&<p role="status">Loading merchant messages…</p>}
    {inbox.error&&<p role="alert" className="text-red-300">{inbox.error}</p>}
    {inbox.data?.rows.length===0&&<p>No merchant messages match this view.</p>}
    {inbox.data?.rows.map(row=><article className="rounded-lg border border-slate-700 p-3" key={row.id}>
      <div className="flex flex-wrap justify-between gap-2"><div><strong>{row.merchant_name} ({row.merchant_code})</strong>
        <p className="text-xs text-slate-400">{statementDate(row.created_at)}</p></div>
        <div className="flex flex-wrap gap-2">
          {inquiryWayIds(row).map(way=><button key={way} type="button" className={financeButton}
            onClick={()=>openWay(row.merchant_code,way)}>Review parcel {way}</button>)}
        </div>
      </div>
      <p className="my-3 whitespace-pre-wrap break-words">{row.message}</p>
      {row.reply ? <div className="border-t border-slate-700 pt-2"><strong>Finance reply</strong><p className="whitespace-pre-wrap break-words">{row.reply}</p></div>
        : selected===row.id ? <MessageForm close={()=>setSelected(undefined)} label={english} submitLabel="Send reply" buttonClass={financeButton}
            fieldClass={financeField} send={async message=>{
              await merchantFinanceRequest("finance_reply",{id:row.id,message});setVersion(v=>v+1);setNotice("Reply sent to the merchant.");
            }}/>
          : <button type="button" className={financeButton} onClick={()=>{setSelected(row.id);setNotice("");}}>Reply</button>}
    </article>)}
    <PageButtons offset={offset} setOffset={setOffset} hasMore={!!inbox.data?.has_more} busy={inbox.loading} label={english} buttonClass={financeButton}/>
  </section>;
}
