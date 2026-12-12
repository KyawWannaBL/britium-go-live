import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { isSupabaseConfigured, supabase } from "@/lib/supabase";

const inputClass = "min-h-12 rounded-xl border border-[#64748B] bg-[#0A1628] px-3 text-[#E8F0FE]";
const actionClass = "block min-h-12 w-full rounded-xl bg-[#C9A84C] px-4 py-3 text-center font-bold text-[#0A1628]";

export default function MerchantSignupForm({ emailReturn }: { emailReturn: boolean }) {
  const [businessName, setBusinessName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const name = businessName.trim();
    const address = email.trim().toLowerCase();
    if (name.length < 2 || !/^[a-z0-9._+%-]+@gmail[.]com$/.test(address)) {
      setError("Enter your business name and a Gmail address.");
      return;
    }
    if (!isSupabaseConfigured) {
      setError("Merchant registration is temporarily unavailable. Please try again later.");
      return;
    }

    setBusy(true);
    setError("");
    try {
      const { error } = await supabase.auth.signUp({
        email: address,
        password,
        options: {
          emailRedirectTo: new URL("/signup?mode=merchant&verified=1", window.location.origin).href,
          data: { britium_merchant_application: { business_name: name } },
        },
      });
      if (error && error.code !== "user_already_exists" && error.code !== "email_exists") {
        setError(error.status === 429
          ? "Too many attempts. Please wait before trying again."
          : error.code === "weak_password"
            ? "Choose a stronger Britium password."
            : "We couldn’t send a verification email. Please try again later.");
        return;
      }
      setPassword("");
      setSubmitted(true);
    } catch {
      setError("Merchant registration is temporarily unavailable. Please try again later.");
    } finally {
      setBusy(false);
    }
  }

  return <>
    <h1 id="account-access-heading" className="text-2xl font-bold">Request Britium Merchant access</h1>
    {emailReturn ? (
      <p className="mt-4 leading-7 text-[#C7D7EE]">
        If your Gmail verification succeeded, Britium can now review your request. You can sign in after Britium approves it.
      </p>
    ) : submitted ? (
      <p role="status" className="mt-4 leading-7 text-[#C7D7EE]">
        Check your Gmail inbox and spam folder for a verification link. After you verify, Britium will review your request. If you already have an approved account, you can sign in below.
      </p>
    ) : (
      <>
        <p className="mt-4 leading-7 text-[#C7D7EE]">
          Verify your Gmail address, then wait for Britium to approve access to your merchant account.
        </p>
        <form onSubmit={submit} className="mt-5 grid gap-4">
          <label className="grid gap-1 text-sm">Business name
            <input className={inputClass} autoComplete="organization" value={businessName} onChange={event => setBusinessName(event.target.value)} minLength={2} maxLength={120} required />
          </label>
          <label className="grid gap-1 text-sm">Gmail address
            <input className={inputClass} type="email" autoComplete="email" value={email} onChange={event => setEmail(event.target.value)} maxLength={254} required />
          </label>
          <label className="grid gap-1 text-sm">Create a Britium password
            <input className={inputClass} type="password" autoComplete="new-password" value={password} onChange={event => setPassword(event.target.value)} minLength={12} maxLength={72} aria-describedby="merchant-password-help" required />
            <span id="merchant-password-help" className="text-[#C7D7EE]">Use at least 12 characters and choose a password unique to Britium.</span>
          </label>
          {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
          <button className={actionClass + " disabled:opacity-60"} disabled={busy}>
            {busy ? "Submitting…" : "Send verification email"}
          </button>
        </form>
      </>
    )}
    <Link to="/login?mode=merchant" className="mt-4 block min-h-12 rounded-xl border border-[#64748B] px-4 py-3 text-center font-bold text-[#E8F0FE]">
      Merchant sign in
    </Link>
  </>;
}
