import { Route, Routes } from "react-router-dom";
import { SiteLayout } from "./components/SiteLayout";
import { LanguageProvider } from "./language";
import Home from "./pages/Home";
import About from "./pages/About";
import Contact from "./pages/Contact";
import Legal from "./pages/Legal";
import DataDeletion from "./pages/DataDeletion";

export default function Website() {
  return (
    <LanguageProvider>
      <Routes>
        <Route element={<SiteLayout />}>
          <Route path="/" element={<Home />} />
          <Route path="/about" element={<About />} />
          <Route path="/contact" element={<Contact />} />
          <Route path="/privacy-policy" element={<Legal kind="privacy" />} />
          <Route path="/terms-of-service" element={<Legal kind="terms" />} />
          <Route path="/data-deletion" element={<DataDeletion />} />
        </Route>
      </Routes>
    </LanguageProvider>
  );
}
