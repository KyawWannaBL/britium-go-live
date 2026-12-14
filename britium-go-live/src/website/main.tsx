import { createRoot, hydrateRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import Website from "./App";
import "./public-site.css";
import "./bilingual.css";

if (!document.documentElement.hasAttribute("data-enterprise-redirect")) {
  const container = document.getElementById("website-root")!;
  const app = <BrowserRouter><Website /></BrowserRouter>;
  if (container.hasChildNodes()) hydrateRoot(container, app);
  else createRoot(container).render(app);
}
