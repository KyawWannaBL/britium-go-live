import { useEffect, useRef, useState, type FormEvent } from "react";
import { Download, RefreshCw, Search } from "lucide-react";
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
  created_at: string | null;
  review_status?: string;
  delivery_evidence_at?: string | null;
  review_date_source?: string;
};
type ReportPage<T> = { rows: T[]; has_more: boolean };

const financeButton = "rounded-lg border border-sky-700 px-3 py-2 text-sm font-semibold disabled:opacity-40";
const financeField = "w-full rounded-lg border border-slate-600 bg-slate-950 p-2 text-white";
const selectionLimit = 100;

function inquiryWayIds(inquiry: Inquiry) {
  return inquiry.delivery_way_ids?.length ? inquiry.delivery_way_ids : [inquiry.delivery_way_id];
}

function useReport<T>(action: string, revision: number, offset: number, search = "", filter = "", fromDate = "", toDate = "") {
  const [state,setState] = useState<{ data?: ReportPage<T>; error?: string; loading: boolean }>({loading:true});
  useEffect(() => {
    const controller = new AbortController();
    setState({loading:true});
    void merchantFinanceRequest<ReportPage<T>>(action,{offset,search,filter,from_date:fromDate,to_date:toDate},controller.signal).then(data => {
      if (!controller.signal.aborted) setState({data,loading:false});
    }).catch(error => {
      if (!controller.signal.aborted) setState({error:error.message,loading:false});
    });
    return () => controller.abort();
  },[action,revision,offset,search,filter,fromDate,toDate]);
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

const pendingStages = [
  ["all","Last 7 days"], ["ready","Ready to settle"], ["cod","Waiting for COD"],
  ["review","Under review"], ["payment","Awaiting payment"], ["assumed","Assumed settled"], ["exception","Delivery status exceptions"],
] as const;

export function MerchantPendingSettlement({ label, revision, openWay, onRefresh, onStatements, merchant, balance, pendingCount, assumedCount, exceptionCount, unknownNet }: {
  label:Label; revision:number; openWay:(way:string)=>void; onRefresh:()=>void; onStatements:()=>void;
  merchant:string; balance:string; pendingCount?:number; assumedCount?:number; exceptionCount?:number; unknownNet?:number;
}) {
  const [offset,setOffset] = useState(0);
  const [historyOffset,setHistoryOffset] = useState(0);
  const [search,setSearch] = useState("");
  const [filters,setFilters] = useState({query:"",from:"",to:""});
  const [from,setFrom] = useState("");
  const [to,setTo] = useState("");
  const [stage,setStage] = useState<typeof pendingStages[number][0]>("all");
  const [view,setView] = useState<"parcels"|"messages">("parcels");
  const [amounts,setAmounts] = useState<Record<string,number|null>>({});
  const [exporting,setExporting] = useState(false);
  const [exportError,setExportError] = useState("");
  const [version,setVersion] = useState(0);
  const [selected,setSelected] = useState<Set<string>>(() => new Set());
  const [messageWays,setMessageWays] = useState<string[]>([]);
  const [notice,setNotice] = useState("");
  const pending = useReport<PendingParcel>("pending",revision,offset,filters.query,stage,filters.from,filters.to);
  const history = useReport<Inquiry>("messages",version+revision,historyOffset);
  const pageWays = pending.data?.rows.map(row=>row.delivery_way_id) ?? [];
  const selectedOnPage = pageWays.filter(way=>selected.has(way)).length;
  const pageChecked = pageWays.length > 0 && selectedOnPage === pageWays.length;
  const composing = messageWays.length > 0;
  const selectedNet = [...selected].every(way=>amounts[way]!=null)
    ? [...selected].reduce((total,way)=>total+Number(amounts[way]),0) : null;
  const invalidDates = Boolean(from&&to&&from>to);

  async function exportPage() {
    const rows = pending.data?.rows;
    if (exporting || !rows?.length) return;
    setExporting(true);
    setExportError("");
    try {
      const xlsx = await import("xlsx");
      const worksheet = xlsx.utils.aoa_to_sheet([
        ["Delivery Way ID","Registered date","Recipient","Township","Merchant review status","Finance status","Delivery evidence date","Date source","Parcel net (MMK)","Batch"],
        ...rows.map(row=>[row.delivery_way_id,row.created_at ? statementDate(row.created_at) : "",row.recipient_name,row.township,
          displayReportStatus(row.review_status||row.settlement_state),displayReportStatus(row.settlement_state),row.delivery_evidence_at?statementDate(row.delivery_evidence_at):"",row.review_date_source,row.parcel_net,row.batch_number]),
      ]);
      worksheet["!cols"] = [23,18,24,25,28,28,24,29,22,24].map(wch=>({wch}));
      if (worksheet["!ref"]) worksheet["!autofilter"] = {ref:worksheet["!ref"]};
      const book = xlsx.utils.book_new();
      xlsx.utils.book_append_sheet(book,worksheet,"Pending settlements");
      xlsx.writeFile(book,"Britium_Pending_Settlements.xlsx");
    } catch {
      setExportError(label("The settlement export could not be created."));
    } finally {
      setExporting(false);
    }
  }

  function toggleWays(ways: string[], checked: boolean) {
    if (checked) {
      const visibleAmounts = Object.fromEntries((pending.data?.rows ?? [])
        .filter(row=>ways.includes(row.delivery_way_id)).map(row=>[row.delivery_way_id,row.parcel_net]));
      setAmounts(current=>({...current,...visibleAmounts}));
    }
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
  return <div className="merchant-settlement space-y-4">
    <section className="merchant-panel merchant-settlement-hero">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="merchant-heading">{label("Pending settlements")}</h2>
          <p className="merchant-muted mt-1 text-sm">{merchant}</p>
        </div>
        <div className="merchant-settlement-balance">
          <span>{label("Pending review net")}</span><strong>{balance}</strong>{unknownNet? <small>{unknownNet} {label("ways with unknown amount")}</small>:null}
        </div>
      </div>
      <p className="merchant-muted mt-2 text-sm">{label("Seven-day review: older delivered ways are assumed settled for display only. Finance records and payment history are unchanged.")}</p>
      <div className="flex flex-wrap gap-3 mt-2 text-sm"><span>{label("Last 7 days")}: {pendingCount??"—"}</span><span>{label("Assumed settled")}: {assumedCount??"—"}</span><span>{label("Delivery status exceptions")}: {exceptionCount??"—"}</span></div>
      <div className="merchant-settlement-nav mt-4" aria-label={label("Settlement views")}>
        <button type="button" className="merchant-button" aria-pressed={view==="parcels"}
          onClick={()=>setView("parcels")}>{label("Pending parcels")}</button>
        <button type="button" className="merchant-button" aria-pressed={view==="messages"} disabled={composing}
          onClick={()=>setView("messages")}>{label("Messages to Finance")}</button>
        <button type="button" className="merchant-button" onClick={onStatements}>{label("COD & statements")}</button>
        <button type="button" className="merchant-button merchant-settlement-refresh" onClick={onRefresh} disabled={pending.loading}>
          <RefreshCw size={15} aria-hidden="true"/>{label("Refresh")}
        </button>
      </div>
    </section>
    {view==="parcels" && <div className="merchant-settlement-grid">
    <section className="merchant-panel min-w-0 space-y-4">
      <div className="merchant-settlement-nav" aria-label={label("Settlement status")}>
        {pendingStages.map(([key,title])=><button key={key} type="button" className="merchant-button" aria-pressed={stage===key} disabled={composing}
          onClick={()=>{setStage(key);setOffset(0);setSelected(new Set());setAmounts({});}}>{label(title)}</button>)}
      </div>
      <form className="merchant-settlement-filters" onSubmit={event=>{
        event.preventDefault();
        if (invalidDates) return;
        setOffset(0);
        setFilters({query:search.trim(),from,to});
      }}>
        <label className="merchant-filter-field">{label("Search pending settlements")}
          <input className="merchant-field" value={search} onChange={e=>setSearch(e.target.value)}
            placeholder={label("Way ID, recipient or batch")} maxLength={120}/>
        </label>
        <label className="merchant-filter-field">{label("Registered from")}
          <input className="merchant-field" type="date" max={to||undefined} value={from} onChange={e=>setFrom(e.target.value)}/>
        </label>
        <label className="merchant-filter-field">{label("Registered to")}
          <input className="merchant-field" type="date" min={from||undefined} value={to} onChange={e=>setTo(e.target.value)}/>
        </label>
        <button className="merchant-button" disabled={invalidDates}><Search size={15} aria-hidden="true"/>{label("Search")}</button>
      </form>
      {invalidDates && <p role="alert" className="merchant-error">{label("The end date must be on or after the start date.")}</p>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="merchant-heading">{label("Pending parcels")}</h3>
        <button type="button" className="merchant-button" onClick={()=>void exportPage()} disabled={exporting||!pageWays.length}>
          <Download size={15} aria-hidden="true"/>{label(exporting?"Preparing Excel…":"Export this page")}
        </button>
      </div>
      {exportError && <p role="alert" className="merchant-error">{exportError}</p>}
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
      {pending.data && pending.data.rows.length>0 && <div className="merchant-finance-card-list" aria-label={label("Pending settlements")}>
        <label className="merchant-record-card merchant-section-line"><input type="checkbox" className="h-4 w-4 accent-amber-500" aria-label={label("Select all parcels on this page")}
            checked={pageChecked} ref={input=>{if(input) input.indeterminate=selectedOnPage>0&&!pageChecked;}}
            disabled={composing||(!pageChecked&&selected.size+pageWays.length-selectedOnPage>selectionLimit)}
            onChange={event=>toggleWays(pageWays,event.target.checked)}/>{label("Select all parcels on this page")}</label>
        {pending.data.rows.map(row=><article key={row.delivery_way_id} className="merchant-record-card">
          <div className="merchant-section-line"><input type="checkbox" className="h-4 w-4 accent-amber-500" aria-label={`${label("Select parcel")} ${row.delivery_way_id}`}
              checked={selected.has(row.delivery_way_id)} disabled={composing||(!selected.has(row.delivery_way_id)&&selected.size>=selectionLimit)}
              onChange={event=>toggleWays([row.delivery_way_id], event.target.checked)}/>
            <button type="button" className="merchant-link" onClick={()=>openWay(row.delivery_way_id)}>{row.delivery_way_id}</button>
          </div>
          <dl className="merchant-record-dl"><div><dt>{label("Recipient")}</dt><dd>{row.recipient_name||"—"}{row.township&&<span className="merchant-subline">{row.township}</span>}</dd></div><div><dt>{label("Settlement status")}</dt><dd><span className="merchant-settlement-state" data-state={row.review_status||row.settlement_state}>{label(displayReportStatus(row.review_status||row.settlement_state||"REVIEW_REQUIRED"))}</span>{row.batch_number&&<span className="merchant-subline">{row.batch_number}</span>}</dd></div><div><dt>{label("Delivery evidence date")}</dt><dd>{row.delivery_evidence_at?statementDate(row.delivery_evidence_at):"—"}{row.review_date_source==="DELIVERED_STATUS_RECORDED_AT"&&<span className="merchant-subline">{label("Delivery status recorded by this date")}</span>}</dd></div><div><dt>{label("Parcel net")}</dt><dd>{row.parcel_net==null?"—":statementMoney(row.parcel_net)}</dd></div></dl>
          <button type="button" className="merchant-button w-full" disabled={composing} onClick={()=>compose([row.delivery_way_id])}>{label("Message Finance")}</button>
        </article>)}
      </div>}
      <PageButtons offset={offset} setOffset={setOffset} hasMore={!!pending.data?.has_more} busy={pending.loading} label={label} buttonClass="merchant-button"/>
    </section>
    <aside className="merchant-panel merchant-settlement-selection space-y-4">
      <h3 className="merchant-heading">{label("Selected parcels")}</h3>
      <dl className="merchant-inset space-y-2 rounded-xl p-4">
        <div className="flex items-center justify-between gap-3">
          <dt>{label("Parcels selected")}</dt><dd className="font-bold" aria-live="polite">{selected.size}/{selectionLimit}</dd>
        </div>
        <div className="flex items-center justify-between gap-3">
          <dt>{label("Selected parcel net")}</dt><dd className="font-bold">{selectedNet==null?"—":statementMoney(selectedNet)}</dd>
        </div>
      </dl>
      <div className="grid gap-2">
        <button type="button" className="merchant-button merchant-primary" disabled={composing||!selected.size}
          onClick={()=>compose([...selected])}>{label("Message Finance about selected parcels")}</button>
        <button type="button" className="merchant-button" disabled={composing||!selected.size}
          onClick={()=>{setSelected(new Set());setAmounts({});}}>{label("Clear selection")}</button>
      </div>
    </aside>
    </div>}
    {view==="messages" && <section className="merchant-panel space-y-3">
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
    </section>}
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

