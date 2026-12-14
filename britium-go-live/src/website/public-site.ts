export const SUPPORT_PHONE = "09897447744";
export const SUPPORT_TEL = "tel:+959897447744";
export const SITE_ORIGIN = "https://www.britiumexpress.com";
export const PORTAL_URL = "/enterprise-portal";
export const PRIVACY_EMAIL = "md@britiumventures.com";
export const publicRoutes = [
  { path: "/", title: "Parcel Delivery, with Care | Britium Express", description: "Discover Britium Express parcel delivery and merchant support. Contact our team for service availability, delivery enquiries and shipment assistance." },
  { path: "/about", title: "About Britium Express | People Behind Every Parcel", description: "Learn about Britium Express and our approach to parcel handling, merchant delivery and customer support." },
  { path: "/contact", title: "Contact & Support | Britium Express", description: "Call Britium Express on 09897447744 for delivery enquiries, merchant support and help with privacy or data-deletion requests." },
  { path: "/privacy-policy", title: "Privacy Policy | Britium Express", description: "Review the Britium Express privacy policy, including personal information, service processing, retention and privacy enquiries." },
  { path: "/terms-of-service", title: "Terms of Service | Britium Express", description: "Review the Britium Express service terms covering parcel preparation, quotations, delivery, payment and service enquiries." },
  { path: "/data-deletion", title: "Data Deletion Requests | Britium Express", description: "Request deletion of your Britium Express account and personal data by email without signing in." },
] as const;
export const supportTopics = {
  shipment: { label: "An existing delivery", checklist: ["Your waybill or shipment reference", "The sender or recipient contact used for the booking", "A short description of the issue"] },
  shipping: { label: "Sending a parcel", checklist: ["Pickup and destination townships", "Approximate parcel size, weight and contents", "Your preferred collection arrangement"] },
  merchant: { label: "Merchant delivery support", checklist: ["Your business name and pickup location", "Your expected shipment pattern", "Any cash-on-delivery or settlement questions"] },
  privacy: { label: "Privacy or personal data", checklist: ["Whether you are a sender, recipient or merchant", "The information or request you want reviewed", "A safe way for the team to contact you"] },
};
export type SupportTopic = keyof typeof supportTopics;
export type DeletionScope = "account" | "shipment" | "marketing";
export const deletionScopes: Record<DeletionScope, string> = {
  account: "Account and profile information",
  shipment: "Personal information connected with a shipment",
  marketing: "Marketing contact preferences",
};
export function buildDeletionRequest(scope: DeletionScope, t: (text: string) => string = text => text): string {
  return [
    t("To Britium Express Support,"),
    "",
    t("I would like to request a review and deletion of my personal information."),
    t("Request scope:") + " " + t(deletionScopes[scope]) + ".",
    "",
    t("Please explain the minimum information needed to verify my identity, what can be deleted, and whether any records must be retained for an applicable legal or operational reason."),
    t("Please confirm the outcome and tell me how I can follow up."),
    "",
    t("I understand this is a request for review, not confirmation that deletion has already happened."),
  ].join("\n");
}
