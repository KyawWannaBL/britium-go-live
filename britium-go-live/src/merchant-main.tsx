import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { AuthProvider } from "@/contexts/AuthContext";
import { LanguageProvider } from "@/contexts/LanguageContext";
import MerchantApp from "@/pages/MerchantApp";
import "./index.css";
import "./scrollingWorkspace";
import "./styles/mobileViewport.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <LanguageProvider>
      <AuthProvider signOutScope="local">
        <MerchantApp />
      </AuthProvider>
    </LanguageProvider>
  </StrictMode>,
);
