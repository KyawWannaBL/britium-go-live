import { useEffect, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";

/** Live invalidation only; fetch records via the existing role-gated RPCs. */
export function useProviderReconciliationLive(refresh: () => void, paused = false) {
  const callback = useRef(refresh);
  callback.current = refresh;
  const active = useRef(!paused);
  active.current = !paused;
  useEffect(() => {
    let pending: ReturnType<typeof setTimeout> | undefined;
    const schedule = () => {
      if (!active.current || document.visibilityState === "hidden") return;
      if (pending) clearTimeout(pending);
      pending = setTimeout(() => { if (active.current) callback.current(); }, 400);
    };
    const channel = supabase.channel("provider-review-" + Math.random().toString(36).slice(2))
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "be_provider_reconciliation_signal_v1" }, schedule)
      .subscribe(status => { if (status === "SUBSCRIBED") schedule(); });
    const timer = setInterval(schedule, 30000);
    document.addEventListener("visibilitychange", schedule);
    window.addEventListener("online", schedule);
    return () => {
      if (pending) clearTimeout(pending);
      clearInterval(timer);
      document.removeEventListener("visibilitychange", schedule);
      window.removeEventListener("online", schedule);
      void supabase.removeChannel(channel);
    };
  }, []);
  useEffect(() => { if (!paused) callback.current(); }, [paused]);
}
