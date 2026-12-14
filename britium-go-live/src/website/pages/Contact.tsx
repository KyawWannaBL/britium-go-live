import { useLanguage } from "../language";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { PublicLink as Link } from "../navigation";
import { ArrowRight, ArrowUpRight, Check, Copy, Phone } from "lucide-react";
import { PageHeading } from "../components/SiteLayout";
import { supportTopics, type SupportTopic, SUPPORT_PHONE, SUPPORT_TEL } from "../public-site";
export default function Contact() {
  const {
    t
  } = useLanguage();
  const [search] = useSearchParams();
  const candidate = search.get("topic");
  const initial: SupportTopic = candidate === "shipping" || candidate === "merchant" || candidate === "privacy" ? candidate : "shipment";
  const [topic, setTopic] = useState<SupportTopic>("shipment");
  useEffect(() => setTopic(initial), [initial]);
  const [copyStatus, setCopyStatus] = useState("");
  async function copyPhone() {
    try {
      await navigator.clipboard.writeText(SUPPORT_PHONE);
      setCopyStatus("Support number copied.");
    } catch {
      setCopyStatus("Copy is unavailable. Select the number above or call directly.");
    }
  }
  return <><PageHeading eyebrow={t("CONTACT & SUPPORT")} title={t("Let’s get you moving.")} description={t("A delivery question, a business enquiry or a concern about your data — start with a conversation.")} />
    <section className="section"><div className="container contact-grid"><div className="contact-primary"><span className="eyebrow">{t("CALL BRITIUM EXPRESS")}</span><Phone size={34} strokeWidth={1.4} /><a className="big-phone" href={SUPPORT_TEL}>{SUPPORT_PHONE}<ArrowUpRight size={28} /></a><p>{t("Our published telephone contact for customer support, service enquiries and personal-data requests.")}</p><div className="button-row"><a href={SUPPORT_TEL} className="button button-gold">{"" + t("Call support") + " "}<Phone size={16} /></a><button type="button" className="copy-phone" onClick={copyPhone}><Copy size={15} />{t("Copy number")}</button></div><p className="status-line" role="status">{t(copyStatus)}</p><div className="contact-boundary"><strong>{t("A direct conversation")}</strong><p>{t("Call our support team to discuss a booking, report a shipment issue or ask how to share supporting documents.")}</p></div></div>
    <div className="contact-prep"><span className="eyebrow">{t("BEFORE YOU CALL")}</span><h2>{t("A little preparation.")}<br />{t("A clearer conversation.")}</h2><label htmlFor="support-topic">{t("What can we help you with?")}</label><select id="support-topic" value={topic} onChange={event => setTopic(event.target.value as SupportTopic)}>{Object.entries(supportTopics).map(([value, data]) => <option key={value} value={value}>{t(data.label)}</option>)}</select><h3>{t("Have these details ready")}</h3><ul className="checklist">{supportTopics[topic].checklist.map(item => <li key={item}><Check size={17} />{t(item)}</li>)}</ul><p className="safety-note">{t("Keep passwords, verification codes and payment-card details private.")}</p><Link to="/data-deletion" className="text-link">{"" + t("Looking to request data deletion?") + " "}<ArrowRight size={16} /></Link></div></div></section>
    <section className="section faq-section"><div className="container faq-grid"><div><span className="eyebrow">{t("HELPFUL TO KNOW")}</span><h2>{t("A few quick answers.")}</h2></div><div className="faq-list"><details><summary>{t("How do I check delivery availability?")}</summary><p>{t("Call support with your pickup and destination township, parcel size and contents. Confirm coverage, fees and the expected arrangement before booking.")}</p></details><details><summary>{t("What do I need for a shipment follow-up?")}</summary><p>{t("Have your waybill or shipment reference ready. Share enough information for the team to identify the delivery, without sending unnecessary sensitive information.")}</p></details><details><summary>{t("Can I submit a request on this website?")}</summary><p>{t("Call support for delivery and service enquiries. Use the email link on the Data Deletion page to send a deletion request.")}</p></details><details><summary>{t("Where can I ask about privacy?")}</summary><p>{"" + t("Call support about personal information, or read the") + " "}<Link to="/privacy-policy">{t("Privacy Policy")}</Link>{" " + t("and") + " "}<Link to="/data-deletion">{t("Data Deletion")}</Link>{" " + t("guidance first.") + ""}</p></details></div></div></section></>;
}
