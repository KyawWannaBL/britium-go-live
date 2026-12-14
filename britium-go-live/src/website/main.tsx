import { createRoot, hydrateRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import Website from "./App";
import "./public-site.css";
import "./bilingual.css";

if (!document.documentElement.hasAttribute("data-enterprise-redirect")) {
  // Existing policy links can still point to the public HTML filename.
  const canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (canonical && window.location.pathname.endsWith(".html")) {
    const { pathname } = new URL(canonical.href);
    const { search, hash } = window.location;
    window.history.replaceState(window.history.state, "", pathname + search + hash);
  }

  const container = document.getElementById("website-root")!;
  const app = <BrowserRouter><Website /></BrowserRouter>;
  if (container.hasChildNodes()) hydrateRoot(container, app);
  else createRoot(container).render(app);
}
