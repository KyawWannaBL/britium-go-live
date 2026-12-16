import BranchDepartmentRoute from '@/components/branch/BranchDepartmentRoute';
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import { HashRouter, Navigate, Outlet, Route, Routes, useLocation } from "react-router-dom";
import { Globe, Menu, Minus, Plus } from "lucide-react";
import WayCodStatusLookup from "@/components/finance/WayCodStatusLookup";
import GlobalNextProcessGuide from "@/components/GlobalNextProcessGuide";
import Sidebar, { workspaceTitle } from "@/components/Sidebar";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import AppErrorBoundary from "@/components/system/AppErrorBoundary";
import EnvironmentBadge from "@/components/system/EnvironmentBadge";
import WarehousePendingGlobalAlert from "@/components/WarehousePendingGlobalAlert";
import { AuthProvider, useAuth } from "@/contexts/AuthContext";
import { LanguageProvider, useLanguage } from "@/contexts/LanguageContext";
import { normalizeRole, defaultPortalForRole } from "@/lib/portalRegistry";
import { canRoleOpenPath } from "@/lib/accessControl";
import { getEnterpriseFitZoom } from "@/horizontalWorkspaceScroll";
import { WORKSPACE_ZOOM_DEFAULT, WORKSPACE_ZOOM_MIN, WORKSPACE_ZOOM_MAX, WORKSPACE_ZOOM_STEP, clampWorkspaceZoom } from "@/lib/workspaceZoom";

function WithWayCodStatus({ children }: { children: ReactNode }) {
  return <><WayCodStatusLookup />{children}</>;
}

function BranchDispatchRoute() {
  const { profile } = useAuth();
  return normalizeRole(profile?.role) === 'branch-manager' ? <SupervisorWayplanReviewPage /> : <DispatchCommandCenterPage />;
}

const GLOBAL_FONT = "font-['Poppins','Noto_Sans_Myanmar',sans-serif] antialiased";

// Browser tabs can reference removed hashed chunks after a Production deployment.
// Refresh the document with a unique query string so a stale HTML or service
// worker cache cannot keep returning the retired bundle.
const CHUNK_RECOVERY_KEY = "britium_chunk_recovery_at";
const CHUNK_RECOVERY_COOLDOWN_MS = 60_000;

function isChunkLoadError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? "");
  return /failed to fetch dynamically imported module|importing a module script failed|error loading dynamically imported module|loading (?:css )?chunk .* failed|failed to load module script|failed to preload|load failed|mime type of ["']text\/html|unexpected token ['"]?</i.test(message);
}

function reloadCurrentPortalVersion(): void {
  if (typeof window === "undefined") return;
  const next = new URL(window.location.href);
  next.searchParams.set("be_latest", Date.now().toString());

  // Some older versions installed a service worker; remove its document
  // interception without touching localStorage, IndexedDB or parcel drafts.
  const navigate = () => window.location.replace(next.toString());
  if ("serviceWorker" in navigator) {
    void navigator.serviceWorker.getRegistrations()
      .then((registrations) =>
        Promise.allSettled(
          registrations
            .filter((registration) => registration.scope.startsWith(window.location.origin + "/"))
            .map((registration) => registration.unregister()),
        ),
      )
      .catch((error) => console.warn("Service worker refresh was unavailable", error))
      .finally(navigate);
    return;
  }
  navigate();
}

function recoverFromStaleChunk(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const previous = Number(window.sessionStorage.getItem(CHUNK_RECOVERY_KEY) || "0");
    if (previous && Date.now() - previous < CHUNK_RECOVERY_COOLDOWN_MS) return false;
    window.sessionStorage.setItem(CHUNK_RECOVERY_KEY, String(Date.now()));
  } catch {
    // Never auto-reload indefinitely if session storage is unavailable.
    return false;
  }
  reloadCurrentPortalVersion();
  return true;
}

if (typeof window !== "undefined") {
  window.addEventListener("vite:preloadError", (event: Event) => {
    const preloadError = (event as Event & { payload?: unknown }).payload;
    if (isChunkLoadError(preloadError) && recoverFromStaleChunk()) {
      event.preventDefault();
    }
  });
}

const safeLazy = (importPage: () => Promise<{ default: React.ComponentType }>) =>
  lazy(() =>
    importPage().catch((error: unknown) => {
      console.error("Module load error", error);
      if (isChunkLoadError(error) && recoverFromStaleChunk()) {
        return { default: () => null };
      }
      const details = error instanceof Error ? error.message : String(error ?? "Unknown module error");
      return {
        default: () => (
          <div className={`flex min-h-screen w-full flex-col items-center justify-center gap-5 bg-[#061524] px-5 text-center text-[#c8dff0] ${GLOBAL_FONT}`}>
            <h2 className="text-lg font-bold">Unable to open this screen</h2>
            <p className="max-w-md text-sm">
              A required application module could not start. Try fetching the current version.
            </p>
            <button
              type="button"
              onClick={reloadCurrentPortalVersion}
              className="rounded-lg bg-[#f6b84b] px-6 py-3 text-sm font-bold text-[#061524] hover:bg-[#e5a93a]"
            >
              Load latest version
            </button>
            <p className="max-w-lg break-all text-xs text-[#7590a7]" role="status">
              Technical detail: {details}
            </p>
          </div>
        ),
      };
    }),
  );

const LoginPage = lazy(() => import("@/pages/Login"));
const DashboardPage = safeLazy(() => import("@/pages/DashboardPage"));
const MerchantAccountsPage = safeLazy(() => import("@/pages/MerchantAccountsPage"));
const AccountsPage = safeLazy(() => import("@/pages/AccountsPage"));
const AdminHRPage = safeLazy(() => import("@/pages/AdminHRPage"));
const AnalyticsPage = safeLazy(() => import("@/pages/AnalyticsPage"));
const AuditLogsPage = safeLazy(() => import("@/pages/AuditLogsPage"));
const BizDevPage = safeLazy(() => import("@/pages/BizDevPage"));
const BranchAdminPage = safeLazy(() => import("@/pages/BranchAdminPage"));
const BranchOfficePage = safeLazy(() => import("@/pages/BranchOfficePage"));
const HQBranchIntakePage = safeLazy(() => import("@/pages/HQBranchIntakePage"));
const BranchTeamPage = safeLazy(() => import("@/pages/BranchTeamPage"));
const CODSettlementPage = safeLazy(() => import("@/pages/CODSettlementPage"));
const CustomerPortalPage = safeLazy(() => import("@/pages/CustomerPortalPage"));
const CustomerServiceCommandCenterPage = safeLazy(() => import("@/pages/CustomerServiceCommandCenterPage"));
const CustomerServicePortalPage = safeLazy(() => import("@/pages/CustomerServicePortalPage"));
const ThirdPartyDeliveryConfirmationPage = safeLazy(() => import("@/pages/ThirdPartyDeliveryConfirmationPage"));
const DataEntryFinancialV2Page = safeLazy(() => import("@/pages/DataEntryFinancialV2Page"));
const FinanceDataEntryReviewPage = safeLazy(() => import("@/pages/FinanceDataEntryReviewPage"));
const MerchantSettlementPage = safeLazy(() => import("@/pages/MerchantSettlementPage"));
const AccountingPortalPage = safeLazy(() => import("@/pages/AccountingPortalPage"));
const AccountingMasterWorkspacePage = safeLazy(() => import("@/pages/AccountingMasterWorkspacePage"));
const DispatchCommandCenterPage = safeLazy(() => import("@/pages/DispatchCommandCenterPage"));
const DocumentPrintRoomPage = safeLazy(() => import("@/pages/DocumentPrintRoomPage"));
const DocumentPrintStudioPage = safeLazy(() => import("@/pages/DocumentPrintStudioPage"));
const DriverPage = safeLazy(() => import("@/pages/DriverPage"));
const ExceptionsPage = safeLazy(() => import("@/pages/ExceptionsPage"));
const ExecutiveOpsPage = safeLazy(() => import("@/pages/ExecutiveOpsPage"));
const FinancePortalPage = safeLazy(() => import("@/pages/FinancePortalPage"));
const ForgotPasswordPage = safeLazy(() => import("@/pages/ForgotPasswordPage"));
const GoLiveControlPanel = safeLazy(() => import("@/pages/GoLiveControlPanel"));
const GoLiveTemplateCenterPage = safeLazy(() => import("@/pages/GoLiveTemplateCenterPage"));
const InvoiceStudioPage = safeLazy(() => import("@/pages/InvoiceStudioPage"));
const ManifestPrintStudioPage = safeLazy(() => import("@/pages/ManifestPrintStudioPage"));
const MarketingPage = safeLazy(() => import("@/pages/MarketingPage"));
const MarketingPortalPage = safeLazy(() => import("@/pages/MarketingPortalPage"));
const MasterDataPage = safeLazy(() => import("@/pages/MasterDataPage"));
const MerchantPortalPage = safeLazy(() => import("@/pages/MerchantPortalPage"));
const PickupFormPage = safeLazy(() => import("@/pages/PickupFormPage"));
const ProfilePage = safeLazy(() => import("@/pages/ProfilePage"));
const RiderPage = safeLazy(() => import("@/pages/RiderPage"));
const RiderAppPage = safeLazy(() => import("@/pages/RiderAppPage"));
const RiderSettlementPage = safeLazy(() => import("@/pages/RiderSettlementPage"));
const SettingsPage = safeLazy(() => import("@/pages/SettingsPage"));
const SignupPage = safeLazy(() => import("@/pages/SignupPage"));
const SupervisorPickupAssignmentGoLivePage = safeLazy(() => import("@/pages/SupervisorPickupAssignmentGoLivePage"));
const SupervisorWayplanReviewPage = safeLazy(() => import("@/pages/SupervisorWayplanReviewPage"));
const TariffPage = safeLazy(() => import("@/pages/TariffPage"));
const UATGoLiveCommandCenterPage = safeLazy(() => import("@/pages/UATGoLiveCommandCenterPage"));
const UnifiedOperationsWorkflowPage = safeLazy(() => import("@/pages/UnifiedOperationsWorkflowPage"));
const WarehouseOperationPage = safeLazy(() => import("@/pages/WarehouseOperationPage"));
const WarehousePage = safeLazy(() => import("@/pages/WarehousePage"));
const WarehouseWayplanViewPage = safeLazy(() => import("@/pages/WarehouseWayplanViewPage"));
const WarehouseRtoReportPage = safeLazy(() => import("@/pages/WarehouseRtoReportPage"));
const WarehouseDispatchCommandViewPage = safeLazy(() => import("@/pages/WarehouseDispatchCommandViewPage"));
const WarehousePendingParcelsPage = safeLazy(() => import("@/pages/WarehousePendingParcelsPage"));
const HarmonizedParcelControlPage = safeLazy(() => import("@/pages/HarmonizedParcelControlPage"));
const ParcelFollowUpPage = safeLazy(() => import("@/pages/ParcelFollowUpPage"));
const WaybillStudioPage = safeLazy(() => import("@/pages/WaybillStudioPage"));
const WayplanCreatePage = safeLazy(() => import("@/pages/WayplanCreatePage"));
const WayplanCommandCenterPage = safeLazy(() => import("@/pages/WayplanCommandCenterPage"));
const WorkforceCommissionPage = safeLazy(() => import("@/pages/WorkforceCommissionPage"));

const DataEntryExcelRegisterPage = safeLazy(() => import("@/pages/DataEntryExcelRegisterPage"));
const DataEntryPhotoCheckPage = safeLazy(() => import("@/pages/DataEntryPhotoCheckPage"));
const DataEntrySynchronizedPage = safeLazy(() => import("@/pages/DataEntrySynchronizedPage"));
const DataEntryUATUploadPage = safeLazy(() => import("@/pages/DataEntryUATUploadPage"));
const DataEntryWaybillStudio = safeLazy(() => import("@/pages/DataEntryWaybillStudio"));
const ProofGalleryPortalPage = safeLazy(() => import("@/pages/ProofGalleryPortalPage"));
const ParcelLifecycleReportPage = safeLazy(() => import("@/pages/ParcelLifecycleReportPage"));
const ProviderCustodyPage = safeLazy(() => import("@/pages/ProviderCustodyPage"));
const ReportingPage = safeLazy(() => import("@/pages/ReportingPage"));
const WarehouseOperations = safeLazy(() => import("@/pages/WarehouseOperations"));
const WarehouseRegistrationTemplatePage = safeLazy(() => import("@/pages/WarehouseRegistrationTemplatePage"));
const WarehouseUATUploadPage = safeLazy(() => import("@/pages/WarehouseUATUploadPage"));
const WaybillInvoicePage = safeLazy(() => import("@/pages/WaybillInvoicePage"));
const WayplanDetailPage = safeLazy(() => import("@/pages/WayplanDetailPage"));

function PageLoader() {
  return (
    <div className={`notranslate flex h-screen w-full flex-col items-center justify-center gap-5 bg-[#061524] ${GLOBAL_FONT}`} translate="no">
      <div className="h-14 w-14 animate-spin rounded-full border-4 border-[#1a3a5c] border-t-[#f6b84b]" />
      <div className="text-[12px] font-bold uppercase tracking-widest text-[#4d7a9b]">Loading module</div>
    </div>
  );
}

function AppShell({ children }: { children: ReactNode }) {
  const { toggleLang, lang } = useLanguage();
  const { pathname } = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const [zoom, setZoom] = useState(WORKSPACE_ZOOM_DEFAULT);
  const mainRef = useRef<HTMLElement>(null);
  const zoomLabels = lang === "my"
    ? { group: "မြင်ကွင်း အရွယ်အစား", out: "ချုံ့ရန်", in: "ချဲ့ရန်", reset: "၁၀၀% သို့ ပြန်ထားရန်", fit: "အံကိုက်", fitLabel: "ဇယားကို မြင်ကွင်းအရွယ်နှင့် ညှိရန်" }
    : { group: "Workspace zoom", out: "Zoom out", in: "Zoom in", reset: "Reset zoom to 100%", fit: "Fit", fitLabel: "Fit table to workspace width" };
  const title = workspaceTitle(pathname);

  useEffect(() => {
    const desktop = window.matchMedia("(min-width: 1024px)");
    const closeOnDesktop = () => { if (desktop.matches) setMenuOpen(false); };
    desktop.addEventListener("change", closeOnDesktop);
    return () => desktop.removeEventListener("change", closeOnDesktop);
  }, []);

  return (
    <div data-be-app-shell="true" className={`flex h-screen w-full overflow-hidden bg-[#061524] ${GLOBAL_FONT}`}>
      <Sidebar />
      <div data-be-workspace="true" className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
        <header className="be-workspace-bar">
          <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
            <SheetTrigger asChild>
              <button type="button" className="be-workspace-menu" aria-label={lang === "my" ? "လုပ်ငန်း မီနူး" : "Open navigation"}>
                <Menu size={20} aria-hidden="true" />
              </button>
            </SheetTrigger>
            <SheetContent side="left" className="be-navigation-drawer" aria-describedby={undefined}>
              <SheetTitle className="sr-only">{lang === "my" ? "လုပ်ငန်း မီနူး" : "Enterprise navigation"}</SheetTitle>
              <Sidebar onNavigate={() => setMenuOpen(false)} />
            </SheetContent>
          </Sheet>
          {title && <span className="be-workspace-title" title={title}>{title}</span>}
          <div className="be-workspace-zoom-controls" role="group" aria-label={zoomLabels.group}>
            <button type="button" aria-label={zoomLabels.out} title={zoomLabels.out} disabled={zoom <= WORKSPACE_ZOOM_MIN}
              onClick={() => setZoom(value => clampWorkspaceZoom(value - WORKSPACE_ZOOM_STEP))}>
              <Minus size={16} aria-hidden="true" />
            </button>
            <button type="button" aria-label={zoomLabels.reset} title={zoomLabels.reset} onClick={() => setZoom(WORKSPACE_ZOOM_DEFAULT)}>
              <span aria-live="polite">{zoom}%</span>
            </button>
            <button type="button" aria-label={zoomLabels.in} title={zoomLabels.in} disabled={zoom >= WORKSPACE_ZOOM_MAX}
              onClick={() => setZoom(value => clampWorkspaceZoom(value + WORKSPACE_ZOOM_STEP))}>
              <Plus size={16} aria-hidden="true" />
            </button>
            <button type="button" aria-label={zoomLabels.fitLabel} title={zoomLabels.fitLabel}
              onClick={() => { if (mainRef.current) setZoom(getEnterpriseFitZoom(mainRef.current, zoom)); }}>
              {zoomLabels.fit}
            </button>
          </div>
          <button
            type="button"
            onClick={toggleLang}
            className="be-workspace-language"
          >
            <Globe size={14} />
            <span>{lang === "en" ? "မြန်မာ" : "English"}</span>
          </button>
        </header>
        <WarehousePendingGlobalAlert />
        <main ref={mainRef} data-be-main="true" className="custom-scrollbar relative flex-1 overflow-auto">
          {!title && <div data-scroll-screen-title aria-hidden="true"><span /></div>}
          <div data-be-content="true" data-be-workspace-zoom={zoom} style={{ zoom: zoom / 100 }} className="min-h-full min-w-0 p-4 md:p-6">
            {children}
          </div>
        </main>
        <div data-be-horizontal-dock-slot data-be-horizontal-dock-lang={lang} />
      </div>
    </div>
  );
}

function AuthLayout() {
  const { loading, session, profile } = useAuth();
  const location = useLocation();

  if (loading) return <PageLoader />;
  if (!session) {
    const way = location.pathname === "/cs-portal" ? new URLSearchParams(location.search).get("way") : null;
    const merchantAccounts = location.pathname === "/merchant-accounts" ? location.pathname + location.search : null;
    const from = merchantAccounts || (way ? "/cs-portal?way=" + encodeURIComponent(way) : null);
    return <Navigate to="/" replace state={from ? { from } : undefined} />;
  }
  if (!profile?.authorized || !canRoleOpenPath(profile.role, location.pathname)) {
    return <Navigate to={defaultPortalForRole(profile?.role)} replace />;
  }

  return (
    <AppShell>
      <Suspense fallback={<PageLoader />}>
        <Outlet />
      </Suspense>
    </AppShell>
  );
}

function AppRoutes() {
  const location = useLocation();

  return (
    <AppErrorBoundary pathname={location.pathname}>
      <Suspense fallback={<PageLoader />}>
        <Routes>
          <Route path="/" element={<LoginPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/signup" element={<SignupPage />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />

          {/* Mobile Sandbox owns its field-team Supabase session. Keep it outside
              Enterprise AuthLayout so Rider/Driver/Helper authentication cannot
              be bounced back to the enterprise login page. Backend field RPC/RLS
              remains the authorization boundary for operational actions. */}
          <Route path="/rider-app" element={<RiderAppPage />} />

          <Route element={<AuthLayout />}>
            <Route path="/dashboard" element={<DashboardPage />} />
            <Route path="/branch-office" element={<BranchOfficePage />} />
            <Route path="/branch-hq-intake" element={<HQBranchIntakePage />} />
            <Route path="/branch-team/riders" element={<BranchTeamPage />} />
            <Route path="/branch-team/drivers" element={<BranchTeamPage />} />
            <Route path="/branch-team/helpers" element={<BranchTeamPage />} />
            <Route path="/branch-team/accounts" element={<BranchTeamPage />} />
            <Route path="/branch-team/finance" element={<BranchTeamPage />} />
            <Route path="/cs-command" element={<BranchDepartmentRoute module="cs"><CustomerServiceCommandCenterPage /></BranchDepartmentRoute>} />
            <Route path="/cs-portal" element={<BranchDepartmentRoute module="cs"><CustomerServicePortalPage /></BranchDepartmentRoute>} />
            <Route path="/cs-third-party" element={<WithWayCodStatus><ThirdPartyDeliveryConfirmationPage /></WithWayCodStatus>} />
            <Route path="/data-entry" element={<DataEntryFinancialV2Page />} />
            <Route path="/finance/data-entry-review" element={<FinanceDataEntryReviewPage />} />
            <Route path="/finance/merchant-settlement" element={<WithWayCodStatus><MerchantSettlementPage /></WithWayCodStatus>} />
            <Route path="/finance/accounting" element={<AccountingPortalPage />} />
            <Route path="/finance/accounting-master" element={<AccountingMasterWorkspacePage />} />
            <Route path="/merchant-accounts" element={<MerchantAccountsPage />} />
            <Route path="/accounts" element={<AccountsPage />} />
            <Route path="/admin-hr" element={<BranchDepartmentRoute module="hr"><AdminHRPage /></BranchDepartmentRoute>} />
            <Route path="/analytics" element={<AnalyticsPage />} />
            <Route path="/audit-logs" element={<AuditLogsPage />} />
            <Route path="/biz-dev" element={<BranchDepartmentRoute module="bd"><BizDevPage /></BranchDepartmentRoute>} />
            <Route path="/branch-admin" element={<BranchAdminPage />} />
            <Route path="/cod-settlement" element={<CODSettlementPage />} />
            <Route path="/customer-portal" element={<CustomerPortalPage />} />
            <Route path="/doc-print-room" element={<DocumentPrintRoomPage />} />
            <Route path="/doc-print" element={<DocumentPrintStudioPage />} />
            <Route path="/driver" element={<DriverPage />} />
            <Route path="/exceptions" element={<ExceptionsPage />} />
            <Route path="/exec-ops" element={<ExecutiveOpsPage />} />
            <Route path="/finance" element={<FinancePortalPage />} />
            <Route path="/go-live-control" element={<GoLiveControlPanel />} />
            <Route path="/invoice-studio" element={<InvoiceStudioPage />} />
            <Route path="/manifest-print" element={<ManifestPrintStudioPage />} />
            <Route path="/marketing" element={<BranchDepartmentRoute module="marketing"><MarketingPage /></BranchDepartmentRoute>} />
            <Route path="/marketing-portal" element={<BranchDepartmentRoute module="marketing"><MarketingPortalPage /></BranchDepartmentRoute>} />
            <Route path="/master-data" element={<BranchDepartmentRoute module="master"><MasterDataPage /></BranchDepartmentRoute>} />
            <Route path="/merchant-portal" element={<MerchantPortalPage />} />
            <Route path="/pickup-form" element={<PickupFormPage />} />
            <Route path="/profile" element={<ProfilePage />} />
            <Route path="/rider" element={<RiderPage />} />
            <Route path="/rider-settlement" element={<RiderSettlementPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="/supervisor-pickup" element={<WithWayCodStatus><SupervisorPickupAssignmentGoLivePage /></WithWayCodStatus>} />
            <Route path="/supervisor-portal" element={<SupervisorPickupAssignmentGoLivePage />} />
            <Route path="/supervisor" element={<SupervisorPickupAssignmentGoLivePage />} />
            <Route path="/supervisor-wayplan" element={<SupervisorWayplanReviewPage />} />
            <Route path="/tariff" element={<BranchDepartmentRoute module="tariff"><TariffPage /></BranchDepartmentRoute>} />
            <Route path="/warehouse" element={<WarehousePage />} />
            <Route path="/warehouse-operations" element={<WarehouseOperationPage />} />
            <Route path="/wayplan-view" element={<WarehouseWayplanViewPage />} />
            <Route path="/rto-report" element={<WarehouseRtoReportPage />} />
            <Route path="/warehouse-dispatch-command" element={<WarehouseDispatchCommandViewPage />} />
            <Route path="/warehouse-pending" element={<WarehousePendingParcelsPage />} />
            <Route path="/parcel-control" element={<HarmonizedParcelControlPage />} />
            <Route path="/parcel-follow-up" element={<ParcelFollowUpPage />} />
            <Route path="/waybill-studio" element={<WaybillStudioPage />} />
            <Route path="/wayplan/create" element={<WayplanCreatePage />} />
            <Route path="/wayplan-command" element={<WayplanCommandCenterPage />} />
            <Route path="/workforce-commission" element={<WorkforceCommissionPage />} />
            <Route path="/templates" element={<GoLiveTemplateCenterPage />} />
            <Route path="/go-live-readiness" element={<UATGoLiveCommandCenterPage />} />
            <Route path="/ops-workflow" element={<WithWayCodStatus><UnifiedOperationsWorkflowPage /></WithWayCodStatus>} />
            <Route path="/dispatch-command" element={<WithWayCodStatus><BranchDispatchRoute /></WithWayCodStatus>} />

            <Route path="/data-entry-excel" element={<DataEntryExcelRegisterPage />} />
            <Route path="/data-entry-photo" element={<DataEntryPhotoCheckPage />} />
            <Route path="/data-entry-sync" element={<DataEntrySynchronizedPage />} />
            <Route path="/data-entry-uat" element={<DataEntryUATUploadPage />} />
            <Route path="/data-entry-waybill" element={<DataEntryWaybillStudio />} />
            <Route path="/proof-gallery" element={<ProofGalleryPortalPage />} />
            <Route path="/parcel-lifecycle-report" element={<ParcelLifecycleReportPage />} />
            <Route path="/provider-custody" element={<ProviderCustodyPage />} />
            <Route path="/reporting" element={<ReportingPage />} />
            <Route path="/warehouse-ops-alt" element={<WarehouseOperations />} />
            <Route path="/warehouse-reg" element={<WarehouseRegistrationTemplatePage />} />
            <Route path="/warehouse-uat" element={<WarehouseUATUploadPage />} />
            <Route path="/waybill-invoice" element={<WaybillInvoicePage />} />
            <Route path="/wayplan-detail" element={<WayplanDetailPage />} />
          </Route>

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        <GlobalNextProcessGuide />
      </Suspense>
    </AppErrorBoundary>
  );
}

export default function App() {
  return (
    <LanguageProvider>
      <AuthProvider>
        <HashRouter>
          <EnvironmentBadge />
          <AppRoutes />
        </HashRouter>
      </AuthProvider>
    </LanguageProvider>
  );
}

