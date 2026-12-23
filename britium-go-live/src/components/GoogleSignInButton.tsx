import type { ReactNode } from "react";
export default function GoogleSignInButton({ onClick, disabled, children }: {
  onClick: () => void; disabled?: boolean; children?: ReactNode;
}) {
  return <button type="button" disabled={disabled} onClick={onClick}
    className="flex min-h-12 w-full items-center justify-center gap-3 rounded-xl border border-[#dadce0] bg-white px-4 py-3 text-sm font-semibold text-[#202124] shadow-sm hover:bg-[#f8f9fa] disabled:opacity-60">
    <span aria-hidden="true" className="text-lg font-black text-[#4285f4]">G</span>
    {children || "Sign in with Google"}
  </button>;
}
