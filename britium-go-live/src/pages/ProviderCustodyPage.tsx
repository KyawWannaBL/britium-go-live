import WorkspaceSections from "@/components/WorkspaceSections";
import ProviderCustodyForm from "@/components/parcel/ProviderCustodyForm";
import ProviderTransferPanel from "@/components/parcel/ProviderTransferPanel";

export default function ProviderCustodyPage() {
  return (
    <div className="mx-auto min-w-0 max-w-screen-xl space-y-4 p-4 text-slate-100">
      <header data-scroll-screen-chrome className="be-reporting-header space-y-2 rounded-xl border border-slate-700 bg-[#0b2236] px-3 py-2 shadow-sm">
        <h1 className="text-lg font-bold sm:text-xl">Provider Custody</h1>
        <WorkspaceSections label="Provider custody sections" sections={[
          ["provider-transfer", "Provider transfers"],
          ["provider-handover", "Physical handover"],
        ]} />
      </header>
      <div id="provider-transfer" tabIndex={-1} className="be-register-target">
        <ProviderTransferPanel />
      </div>
      <div id="provider-handover" tabIndex={-1} className="be-register-target">
        <ProviderCustodyForm />
      </div>
    </div>
  );
}
