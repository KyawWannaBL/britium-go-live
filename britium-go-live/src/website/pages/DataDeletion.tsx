import { useLanguage } from "../language";
import { useState } from "react";
import { ArrowRight, Check, Copy, FileText, Phone, ShieldCheck } from "lucide-react";
import { PublicLink as Link } from "../navigation";
import { PageHeading } from "../components/SiteLayout";
import GooglePrivacyGuidance from "../components/GooglePrivacyGuidance";
import { buildDeletionRequest, deletionScopes, PRIVACY_EMAIL, type DeletionScope, SUPPORT_PHONE, SUPPORT_TEL } from "../public-site";
export default function DataDeletion() {
  const {
    t
  } = useLanguage();
  const [scope, setScope] = useState<DeletionScope>("account");
  const [status, setStatus] = useState("");
  const request = buildDeletionRequest(scope, t);
  async function copyRequest() {
    try {
      await navigator.clipboard.writeText(request);
      setStatus("Request copied. Paste it into your email and send it to Britium Express.");
    } catch {
      setStatus("Select the request text and copy it into your email.");
    }
  }
  return <><PageHeading eyebrow={t("POLICIES & YOUR DATA")} title={t("Request account and data deletion")} description={t("Send a deletion request for your Britium Express Rider, Enterprise or Merchant account and associated personal data.")} />
    <section className="section"><div className="container deletion-layout"><div className="deletion-content"><span className="eyebrow">{t("HOW TO MAKE A REQUEST")}</span><h2>{t("How to send a request")}</h2><ol className="steps deletion-steps"><li><span>01</span><div><h3>{t("Email Britium Express")}</h3><p>{t("Include the app you use, your registered email or phone number and the data you want deleted. Send from your registered email where possible.")}</p><a className="button button-dark" href={"mailto:" + PRIVACY_EMAIL + "?subject=Britium%20Express%20account%20and%20data%20deletion%20request"}>{t("Email a deletion request")}<ArrowRight size={16}/></a></div></li><li><span>02</span><div><h3>{t("Identify the relevant records safely")}</h3><p>{t("The team may ask for information to verify account ownership. Keep passwords, verification codes, identity documents and payment-card details private.")}</p></div></li><li><span>03</span><div><h3>{t("Ask for the outcome and follow-up")}</h3><p>{t("Ask what can be deleted, whether any information must be retained, and how you can check the result. Preparing or making a request is not confirmation that deletion has happened.")}</p></div></li></ol><div className="retention-note"><ShieldCheck size={23} /><div><h3>{t("Some records may need to be retained")}</h3><p>{t("A full request covers your login, profile and associated personal data. Delivery evidence, settlement records and security records may need to be retained for legal obligations, fraud prevention or dispute resolution.")}</p></div></div><Link to="/privacy-policy" className="text-link">{t("Privacy Policy")}<ArrowRight size={16} /></Link></div>
      <aside className="request-builder"><FileText size={27} /><span className="eyebrow">{t("OPTIONAL REQUEST HELPER")}</span><h2>{t("Prepare what to say.")}</h2><p>{t("This helper creates text on your device. It does not submit a request, access customer records or delete data.")}</p><label htmlFor="deletion-scope">{t("What would you like reviewed?")}</label><select id="deletion-scope" value={scope} onChange={event => {
            setScope(event.target.value as DeletionScope);
            setStatus("");
          }}>{Object.entries(deletionScopes).map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}</select><label htmlFor="deletion-text">{t("Your prepared request")}</label><textarea id="deletion-text" value={request} readOnly rows={13} /><button type="button" className="copy-request" onClick={copyRequest}><Copy size={16} />{t("Copy request text")}</button><p className="status-line" role="status">{t(status)}</p><div className="helper-boundary"><Check size={15} /><span>{t("Not sent. No information is stored by this helper.")}</span></div><a href={SUPPORT_TEL} className="button button-dark">{"" + t("Call") + " "}{SUPPORT_PHONE}<Phone size={16} /></a></aside>
    </div></section><section className="section"><div className="container"><GooglePrivacyGuidance kind="deletion" /></div></section></>;
}
