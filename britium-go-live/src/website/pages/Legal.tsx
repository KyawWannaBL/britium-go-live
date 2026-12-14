import { ArrowRight } from "lucide-react";
import { PublicLink as Link } from "../navigation";
import { PageHeading } from "../components/SiteLayout";
import { PRIVACY_EMAIL, SUPPORT_PHONE, SUPPORT_TEL } from "../public-site";
import { useLanguage } from "../language";

type Section = { id: string; title: string; body: string };

const privacy: Section[] = [
  { id: "operator", title: "Who operates Britium Express", body: "Britium Ventures Company Limited operates the Britium Express website, Enterprise Portal, Rider and Merchant applications. This policy covers the information used in those services." },
  { id: "information", title: "Information we process", body: "Depending on your role and service, we process account names, contact details, identifiers and roles; sender and recipient names, phone numbers and addresses; shipment references, pickup and delivery locations, parcel details and evidence; operational status and support records; cash-on-delivery and settlement information; and technical information used to operate and secure the services." },
  { id: "google", title: "Sign in with Google", body: "If you choose Google sign-in, our authentication provider uses the Google account identifier and email address to verify your identity and link your sign-in to the appropriate Britium Express account. Google may also return basic profile information such as your name and profile image. We use it for account identification and sign-in. Our authentication provider stores the account identifier and email with the linked account, and your browser stores the active session. Access is limited to authorized personnel and providers supporting authentication and account security." },
  { id: "uses", title: "How we use information", body: "We use information to authenticate users, register and deliver parcels, coordinate routes and staff, verify pickup and delivery, support customers, reconcile payments, resolve disputes, maintain operational records and protect the services." },
  { id: "devices", title: "Device access and browser storage", body: "The applications may request camera, file, location or notification access for features such as parcel proof, shipment files, navigation and alerts. Your browser or device may store sign-in and application information to keep sessions and features working. The public website’s support tools prepare text for you to copy or send through your own email or phone." },
  { id: "sharing", title: "Sharing and security", body: "Authorized personnel and providers supporting hosting, authentication, storage, mapping, delivery and notifications may access the information needed for their work. Infrastructure providers may process information outside Myanmar. We use authentication and access controls to protect operational information." },
  { id: "audience", title: "Intended audience", body: "The operational applications are intended for authorized business users. They are not directed to children." },
  { id: "retention", title: "Retention and privacy requests", body: "We retain records as needed to provide logistics services, reconcile payments, handle inquiries and disputes, protect the service and meet applicable obligations. You may contact us to request access, correction or deletion. Some records may need to be retained for legal or operational reasons." },
];

const terms: Section[] = [
  { id: "service", title: "Service arrangements", body: "Britium Ventures Company Limited operates Britium Express. Confirm available pickup and delivery locations, parcel eligibility, charges, estimated timing and any special requirements before handing over a parcel. Your confirmed quotation or merchant agreement sets the applicable commercial terms." },
  { id: "preparation", title: "Preparing a parcel", body: "Provide accurate contact and delivery details, describe the contents and handling needs, package the parcel suitably and keep the waybill or shipment reference. Ask support about special handling and restricted items before arranging collection." },
  { id: "handling", title: "Changes, returns and payment", body: "Ask support how a change of address, unsuccessful attempt, return or re-delivery will be handled and whether charges apply. Agree applicable fees, payment methods and any cash-on-delivery or settlement arrangement before service begins." },
  { id: "accounts", title: "Using the portal", body: "Use your authorized account, keep your credentials secure and access only the shipment and account information you are permitted to use. Tell Britium Express if you suspect unauthorized access." },
  { id: "support", title: "Shipment concerns", body: "Contact support with your shipment reference and a description of the issue. Keep relevant records or packaging. Claims, liability, remedies and dispute handling are governed by the applicable service agreement and law." },
];

export default function Legal({ kind }: { kind: "privacy" | "terms" }) {
  const { t } = useLanguage();
  const isPrivacy = kind === "privacy";
  const sections = isPrivacy ? privacy : terms;

  return (
    <>
      <PageHeading
        eyebrow={t("POLICIES & YOUR DATA")}
        title={t(isPrivacy ? "Privacy Policy" : "Terms of Service")}
        description={t(isPrivacy ? "How Britium Express uses personal information and handles privacy requests." : "Service arrangements, shipment responsibilities and portal access.")}
      />
      <section className="section legal-section">
        <div className="container legal-grid">
          <aside className="legal-sidebar">
            <span className="eyebrow">{t("ON THIS PAGE")}</span>
            <nav aria-label={t("Document contents")}>
              {sections.map(section => <a href={"#" + section.id} key={section.id}>{t(section.title)}</a>)}
            </nav>
          </aside>
          <article className="legal-document">
            {sections.map(section => (
              <section id={section.id} key={section.id}>
                <h2>{t(section.title)}</h2>
                <p>{t(section.body)}</p>
              </section>
            ))}
            <section>
              <h2>{t("Contact & Support")}</h2>
              <p>{t("Britium Ventures Company Limited")} · <a href={SUPPORT_TEL}>{SUPPORT_PHONE}</a> · <a href={"mailto:" + PRIVACY_EMAIL}>{PRIVACY_EMAIL}</a></p>
            </section>
            <div className="legal-related">
              <Link to={isPrivacy ? "/data-deletion" : "/privacy-policy"}>
                {t(isPrivacy ? "How to request data deletion" : "Privacy Policy")}<ArrowRight size={17} />
              </Link>
              <Link to="/contact">{t("Contact & Support")}<ArrowRight size={17} /></Link>
            </div>
          </article>
        </div>
      </section>
    </>
  );
}
