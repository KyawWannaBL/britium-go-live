import { useEffect, useState } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { PublicLink as Link, PublicNavLink as NavLink } from "../navigation";
import { ArrowDown, ArrowRight, ArrowUpRight, Menu, Phone, X } from "lucide-react";
import { SUPPORT_PHONE, SUPPORT_TEL, PORTAL_URL, publicRoutes, SITE_ORIGIN } from "../public-site";
import { LanguageToggle, useLanguage } from "../language";

export function Brand() {
  const { t } = useLanguage();
  return <Link to="/" className="brand" aria-label={t("Britium Express home")}>
    <img data-image-slot="brand.logo" src="/website-media/brand.webp" width="86" height="86" alt={t("Britium Express logo")}/>
    <span className="brand-wordmark"><span className="brand-name">BRITIUM<span className="brand-dash">/</span></span><span className="brand-sub">E X P R E S S</span></span>
  </Link>;
}
export function SiteLayout() {
  const { t, language } = useLanguage();
  const [menuOpen, setMenuOpen] = useState(false);
  const { pathname } = useLocation();
  const { hash } = useLocation();
  useEffect(() => {
    if (!hash) window.scrollTo({ top: 0, behavior: "instant" });
  }, [pathname, hash]);
  useEffect(() => {
    const page = publicRoutes.find(item => item.path === (pathname.replace(/[/]+$/, "") || "/"));
    if (!page) return;
    document.title = t(page.title);
    document.querySelector('meta[name="description"]')?.setAttribute("content", t(page.description));
    document.querySelector('link[rel="canonical"]')?.setAttribute("href", SITE_ORIGIN + page.path);
  }, [pathname, language, t]);
  useEffect(() => {
    if (!menuOpen) return;
    const close = (event: KeyboardEvent) => { if (event.key === "Escape") setMenuOpen(false); };
    document.addEventListener("keydown", close);
    return () => document.removeEventListener("keydown", close);
  }, [menuOpen]);
  const navigationLabel = (path: string) => t(path === "/" ? "Home" : path === "/about" ? "About us" : path === "/contact" ? "Contact & support" : path === "/privacy-policy" ? "Privacy Policy" : path === "/terms-of-service" ? "Terms of Service" : "Data Deletion");
  return <div className={"site language-" + language} lang={language}><a href="#main" className="skip-link">{t("Skip to content")}</a>
    <header className="site-header"><div className="container header-inner"><Brand/>
      <nav className="desktop-nav" aria-label={t("Main navigation")}>
        <NavLink end to="/">{t("Home")}</NavLink><NavLink to="/about">{t("About us")}</NavLink><NavLink to="/contact">{t("Contact & support")}</NavLink>
      </nav><div className="header-actions"><LanguageToggle/><a href={SUPPORT_TEL} className="header-phone"><Phone size={15}/><span>{SUPPORT_PHONE}</span></a><a href={PORTAL_URL} className="button button-gold small">{t("Enterprise Portal")} <ArrowUpRight size={16}/></a><button className="menu-button" aria-label={menuOpen ? t("Close menu") : t("Open menu")} aria-expanded={menuOpen} aria-controls="mobile-menu" onClick={() => setMenuOpen(!menuOpen)}>{menuOpen ? <X/> : <Menu/>}</button></div>
    </div>
    {menuOpen && <nav id="mobile-menu" className="mobile-nav container" aria-label={t("Mobile navigation")}>{publicRoutes.map(item => <Link key={item.path} to={item.path} onClick={() => setMenuOpen(false)}>{navigationLabel(item.path)}<ArrowUpRight size={17}/></Link>)}<a href={PORTAL_URL}>{t("Enterprise Portal")}<ArrowUpRight size={17}/></a><a href={SUPPORT_TEL}>{SUPPORT_PHONE}<Phone size={17}/></a></nav>}
    </header>
    <main id="main" tabIndex={-1}><Outlet/></main>
    <footer className="site-footer"><div className="container footer-main"><div className="footer-brand"><Brand/><p>{t("Every parcel connects people.")}<br/>{t("Let’s make that connection count.")}</p><a href={SUPPORT_TEL} className="footer-call"><Phone size={17}/>{SUPPORT_PHONE}<ArrowUpRight size={16}/></a></div>
      <div><h2>{t("Explore")}</h2><Link to="/">{t("Home")}</Link><Link to="/about">{t("About Britium Express")}</Link><Link to="/contact">{t("Contact & Support")}</Link><a href={PORTAL_URL}>{t("Enterprise Portal")} <ArrowUpRight size={12}/></a></div>
      <div><h2>{t("Policies & your data")}</h2><Link to="/privacy-policy">{t("Privacy Policy")}</Link><Link to="/terms-of-service">{t("Terms of Service")}</Link><Link to="/data-deletion">{t("Data Deletion")}</Link></div>
    </div><div className="container footer-bottom"><span>{t("© 2026 Britium Express. All rights reserved.")}</span><span>{t("Britium Ventures Company Limited")}</span></div></footer>
  </div>;
}
export function PageHeading({ eyebrow, title, description }: { eyebrow: string; title: string; description: string }) {
  const { t } = useLanguage();
  return <section className="page-heading"><div className="container"><Link to="/" className="breadcrumb">{t("Home")} <ArrowRight size={12}/><span>{eyebrow}</span></Link><div className="page-heading-row"><div><span className="eyebrow"><span/>{eyebrow}</span><h1>{title}</h1><p>{description}</p></div></div></div></section>;
}
export function ContactBanner() {
  const { t } = useLanguage();
  return <section className="contact-banner container"><div><span className="eyebrow">{t("A CONVERSATION IS A GOOD START")}</span><h2>{t("Your next delivery starts here.")}</h2><p>{t("Tell us what you need to send. We’ll help you find the next step.")}</p></div><Link to="/contact" className="button button-gold">{t("Talk to our team")} <ArrowUpRight size={20}/></Link></section>;
}
export function DownCue() {
  const { t } = useLanguage();
  return <a className="down-cue" href="#how-it-works">{t("Discover how it works")} <ArrowDown size={14}/></a>;
}
