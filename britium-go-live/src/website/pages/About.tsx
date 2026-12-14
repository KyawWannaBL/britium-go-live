import { useLanguage } from "../language";
import { ArrowRight, Handshake, PackageCheck, MessagesSquare } from "lucide-react";
import { PublicLink as Link } from "../navigation";
import { ContactBanner, PageHeading } from "../components/SiteLayout";
export default function About() {
  const {
    t
  } = useLanguage();
  return <><PageHeading eyebrow={t("ABOUT BRITIUM EXPRESS")} title={t("People behind every parcel.")} description={t("A delivery is never just a journey from one address to another. It connects people, businesses and everyday possibilities.")} />
    <section className="section"><div className="container about-grid about-branded"><figure><img data-image-slot="about.fleet" src="/website-media/fleet.webp" alt={t("Britium Express supplied artwork showing branded vans in front of a building")} width="2048" height="1152" /></figure><div><span className="eyebrow">{t("OUR APPROACH")}</span><h2>{t("Small details.")}<br />{t("Meaningful connections.")}</h2><p>{t("Britium Express provides parcel-delivery support for people and merchants. This public website brings service information, customer support and policy information together in a place that is easy to navigate.")}</p><p>{t("Whether you are preparing a parcel, discussing merchant deliveries or following up on an existing shipment, start by speaking with our team. Availability and arrangements are confirmed for your enquiry.")}</p><Link to="/contact" className="text-link">{"" + t("Get to know our service") + " "}<ArrowRight size={17} /></Link></div></div></section>
    <section className="values-section section"><div className="container"><span className="eyebrow">{t("WHAT MATTERS IN A DELIVERY")}</span><h2>{t("Care is in the details.")}</h2><div className="values-grid"><article><PackageCheck size={27} /><h3>{t("Handle with care")}</h3><p>{t("Thoughtful preparation and clear parcel information help support a smoother delivery.")}</p></article><article><Handshake size={27} /><h3>{t("Start with clarity")}</h3><p>{t("Ask about coverage, fees and service arrangements before handing over your parcel.")}</p></article><article><MessagesSquare size={27} /><h3>{t("Keep the conversation open")}</h3><p>{t("Use our published support number for delivery questions and personal-information enquiries.")}</p></article></div></div></section><ContactBanner /></>;
}
