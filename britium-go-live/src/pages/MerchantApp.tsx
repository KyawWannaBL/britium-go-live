import { lazy, Suspense, useState, type FormEvent, type ReactNode } from "react";
import { useAuth, getErrorMessage } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { supabase } from "@/integrations/supabase/client";
import "../styles/merchantSignIn.css";

const MerchantPortalPage = lazy(() => import("./MerchantPortalPage"));
const AccountSupportView = lazy(() => import("../components/accounts/AccountSupportView"));
const inputStyle = "mt-1 block min-h-11 w-full rounded-lg border border-[#9cb2c5] bg-white px-3 text-[#10213a]";
const buttonStyle = "min-h-11 w-full rounded-lg bg-[#e9be55] px-4 py-2 font-bold text-[#10213a] disabled:opacity-60";

function MerchantSignIn({ children }: { children: ReactNode }) {
  const { lang, setLang, t } = useLanguage();
  return (
    <main data-be-merchant-sign-in lang={lang} className="grid min-h-dvh place-items-center bg-[#0b1c30] px-4 py-8 text-white">
      <section data-be-merchant-sign-in-card className="w-full max-w-md rounded-2xl border border-[#34516c] bg-[#102a49] p-6 shadow-xl sm:p-8">
        <header className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <img src="/merchant-portal/logo.webp" alt="Britium Express" width="54" height="54" className="object-contain bg-transparent" />
          <div className="flex gap-1" role="group" aria-label={t("Language", "ဘာသာစကား")}>
            {(["en", "my"] as const).map(locale => (
              <button key={locale} type="button" lang={locale} aria-pressed={lang === locale}
                className="rounded-md border border-[#6b87a1] px-3 py-1.5 text-sm font-semibold aria-pressed:bg-[#e9be55] aria-pressed:text-[#10213a]"
                onClick={() => setLang(locale)}>{locale === "en" ? "EN" : "မြန်မာ"}</button>
            ))}
          </div>
        </header>
        <h1 className="mb-5 text-2xl font-bold">{t("Britium Express Merchant App", "Britium Express ကုန်သည်အက်ပ်")}</h1>
        {children}
      </section>
    </main>
  );
}

export default function MerchantApp() {
  const { t } = useLanguage();
  const { loading, session, profile, signIn, signOut, refreshProfile } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const verificationReturn = new URLSearchParams(window.location.search).get("verified") === "1";
  const merchantRole = String(profile?.role ?? "").toLowerCase().replaceAll("-", "_");
  const merchant = profile?.authorized && ["merchant", "vip_customer"].includes(merchantRole);
  const supportAdmin = profile?.authorized && merchantRole.replace(/[^a-z]/g, "") === "superadmin";
  const waiting = t("Checking your account…", "သင့်အကောင့်ကို စစ်ဆေးနေပါသည်…");

  async function perform(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try { await action(); }
    catch (failure) { setError(getErrorMessage(failure)); }
    finally { setBusy(false); }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    if (!session) {
      void perform(() => signIn(String(values.get("email") ?? "").trim(), String(values.get("password") ?? "")));
      return;
    }
    if (!merchant || !profile?.must_change_password) return;

    const password = String(values.get("password") ?? "");
    if (password.length < 8 || password !== values.get("confirmPassword")) {
      setError(t("Use at least 8 characters and enter the same password twice.", "အနည်းဆုံး စာလုံး ၈ လုံး အသုံးပြုပြီး စကားဝှက်ကို တူညီစွာ နှစ်ကြိမ်ထည့်ပါ။"));
      return;
    }
    void perform(async () => {
      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) throw updateError;
      const { error: completionError } = await supabase.rpc("be_complete_password_change");
      if (completionError) throw completionError;
      await refreshProfile();
    });
  }

  const waitingContent = <div className="space-y-4"><p role="status">{waiting}</p>
    {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-[#701515]">{error}</p>}
    {session && <button type="button" className={buttonStyle} disabled={busy} onClick={() => void perform(signOut)}>{t("Log out", "အကောင့်မှ ထွက်ရန်")}</button>}
  </div>;

  if (loading) return <MerchantSignIn>{waitingContent}</MerchantSignIn>;

  if (session && supportAdmin && !profile?.must_change_password) {
    return <MerchantSignIn><Suspense fallback={<p role="status">{waiting}</p>}><AccountSupportView /></Suspense><button type="button" className={buttonStyle} disabled={busy} onClick={()=>void perform(signOut)}>{t("Log out","အကောင့်မှ ထွက်ရန်")}</button>{error&&<p role="alert">{error}</p>}</MerchantSignIn>;
  }

  if (session && merchant && !profile?.must_change_password) {
    return <Suspense fallback={<MerchantSignIn>{waitingContent}</MerchantSignIn>}><MerchantPortalPage /></Suspense>;
  }

  return (
    <MerchantSignIn>
      {verificationReturn && !session && !error && <p role="status" className="mb-4 text-sm text-[#d5e8f5]">
        {t("If your email verification succeeded, Britium can now review your request. You can sign in after approval.",
          "အီးမေးလ် အတည်ပြုမှု အောင်မြင်ပါက Britium မှ သင့်တောင်းဆိုချက်ကို စစ်ဆေးနိုင်ပါပြီ။ အတည်ပြုပြီးမှ ဝင်ရောက်နိုင်ပါမည်။")}
      </p>}
      {error && <p role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-[#701515]">{error}</p>}
      {!session && <button type="button" className={buttonStyle + " mb-4"} disabled={busy}
        onClick={() => void perform(async () => {
          const { data, error } = await supabase.auth.signInWithOAuth({
            provider: "google",
            options: { redirectTo: new URL("/merchant", window.location.origin).href, skipBrowserRedirect: true, queryParams: { prompt: "select_account" } },
          });
          if (error) throw error;
          if (!data?.url) throw new Error(t("Google sign-in could not be started. Please try again or sign in with your password.", "Google ဖြင့် ဝင်ရောက်၍ မရပါ။ ထပ်ကြိုးစားပါ သို့မဟုတ် စကားဝှက်ဖြင့် ဝင်ရောက်ပါ။"));
          window.location.assign(data.url);
        })}>{t("Sign in with Google", "Google ဖြင့် ဝင်ရောက်ရန်")}</button>}
      {session && !merchant ? (
        <div className="space-y-4">
          <p>{profile ? t("Sign in with your linked merchant account to use this app.", "ချိတ်ဆက်ထားသော ကုန်သည်အကောင့်ဖြင့် ဝင်ရောက်ပါ။")
            : t("Your account access could not be verified.", "သင့်အကောင့် အသုံးပြုခွင့်ကို အတည်ပြု၍ မရပါ။")}</p>
          {!profile && <button type="button" className={buttonStyle} disabled={busy} onClick={() => void perform(refreshProfile)}>{t("Retry", "ထပ်ကြိုးစားရန်")}</button>}
          <button type="button" className={buttonStyle} disabled={busy} onClick={() => void perform(signOut)}>{t("Log out", "အကောင့်မှ ထွက်ရန်")}</button>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          {session ? (
            <p>{t("Set a new password before opening the Merchant Portal.", "ကုန်သည်ပေါ်တယ် မဖွင့်မီ စကားဝှက်အသစ် သတ်မှတ်ပါ။")}</p>
          ) : (
            <label className="block text-sm font-semibold">
              {t("Merchant email", "ကုန်သည် အီးမေးလ်")}
              <input className={inputStyle} type="email" name="email" autoComplete="username" required />
            </label>
          )}
          <label className="block text-sm font-semibold">
            {session ? t("New password", "စကားဝှက်အသစ်") : t("Password", "စကားဝှက်")}
            <input className={inputStyle} type="password" name="password" autoComplete={session ? "new-password" : "current-password"}
              minLength={session ? 8 : undefined} required />
          </label>
          {session && <label className="block text-sm font-semibold">
            {t("Confirm new password", "စကားဝှက်အသစ် အတည်ပြုရန်")}
            <input className={inputStyle} type="password" name="confirmPassword" autoComplete="new-password" minLength={8} required />
          </label>}
          <button className={buttonStyle} disabled={busy} type="submit">{busy ? t("Please wait…", "ခဏစောင့်ပါ…")
            : session ? t("Change password", "စကားဝှက် ပြောင်းရန်") : t("Sign in", "ဝင်ရောက်ရန်")}</button>
          {session
            ? <button type="button" disabled={busy} className="text-sm underline" onClick={() => void perform(signOut)}>{t("Log out", "အကောင့်မှ ထွက်ရန်")}</button>
            : <div className="flex flex-wrap justify-between gap-3 text-sm text-[#d5e8f5]">
              <a className="underline" href="/#/forgot-password">{t("Forgot password?", "စကားဝှက် မေ့နေပါသလား။")}</a>
              <a className="underline" href="/#/signup?mode=merchant">{t("Request merchant access", "ကုန်သည်အကောင့် အသုံးပြုခွင့် တောင်းရန်")}</a>
            </div>}
        </form>
      )}
    </MerchantSignIn>
  );
}
