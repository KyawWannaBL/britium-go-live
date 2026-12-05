-- Route creation performs per-stop checks and writes within one transaction.
-- Give this RPC enough time for the existing 75-stop routes. Other API calls
-- keep the normal role timeout and the client still bounds retries at 60s.
alter function public.be_generate_multi_van_v43(jsonb) set statement_timeout = '25s';

-- PostgREST reads per-function transaction settings from its schema cache.
notify pgrst, 'reload schema';
