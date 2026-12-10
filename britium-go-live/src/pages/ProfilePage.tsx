import { useLanguage } from '@/contexts/LanguageContext';
import { useAuth } from '@/contexts/AuthContext';
import { ProfilePortrait } from '@/components/hr/PersonnelProfileCard';
import { usePersonnelPortrait } from '@/components/hr/usePersonnelPortrait';
import { supabase } from '@/integrations/supabase/client';
import { normalizeRole } from '@/lib/portalRegistry';

function roleLabel(role?: string) {
  const normalized = normalizeRole(role);
  if (normalized === 'superadmin' || normalized === 'super-admin') return 'SUPER ADMIN';
  return normalized.replace(/-/g, ' ').toUpperCase();
}

export default function ProfilePage() {
  const { t } = useLanguage();
  const { user, profile } = useAuth();
  const portrait = usePersonnelPortrait(supabase, user?.id || "");

  const email = profile?.email || user?.email || '-';
  const fallbackName = email.includes('@') ? email.split('@')[0] : email;
  const displayName = profile?.full_name || user?.user_metadata?.full_name || user?.user_metadata?.name || fallbackName || '-';
  const role = roleLabel(profile?.role);
  const status = (profile?.status || (profile?.authorized ? 'active' : 'unknown')).toUpperCase();
  const branch = profile?.branch_code || '-';
  const territories = profile?.territories ?? [];

  return (
    <div className="mx-auto max-w-5xl space-y-5 rounded-3xl border border-[#dce6f1] bg-[#f5f7fa] p-4 text-[#152238] sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#dce6f1] pb-4">
        <div>
          <h1 className="mb-1 text-2xl font-bold tracking-tight text-[#0a1628]">{t('My profile', 'ကိုယ်ရေးအချက်အလက်')}</h1>
          <p className="text-[13px] text-[#526279]">{t('Current login identity and authorized operating scope.', 'လက်ရှိဝင်ရောက်ထားသည့် အကောင့်နှင့် ခွင့်ပြုထားသော လုပ်ငန်းနယ်ပယ်။')}</p>
        </div>
        <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-4 py-2 text-[11px] font-bold uppercase tracking-widest text-emerald-800">
          {status}
        </span>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="self-start rounded-2xl bg-gradient-to-br from-[#0a1628] to-[#183a61] p-6 text-white">
          <ProfilePortrait name={displayName} portrait={portrait} className="mb-4 h-56 w-full" />
          <h2 className="mb-1 text-lg font-bold text-white">{displayName}</h2>
          <p className="mb-4 break-all text-[13px] text-[#dae7fb]">{email}</p>
          <span className="rounded-full bg-[#1a3a5c] px-4 py-1.5 text-[11px] uppercase tracking-widest text-[#dae7fb]">
            {role}
          </span>
        </div>

        <div className="space-y-6 lg:col-span-2">
          <div className="rounded-2xl border border-[#dce6f1] bg-white p-6">
            <h3 className="mb-6 border-b border-[#dce6f1] pb-4 text-[14px] uppercase tracking-widest text-[#152238]">{t('Login Information', 'ဝင်ရောက်အသုံးပြုသူ အချက်အလက်')}</h3>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <Info label={t('DISPLAY NAME', 'အမည်')} value={displayName} />
              <Info label={t('EMAIL ADDRESS', 'အီးမေးလ်')} value={email} />
              <Info label={t('ROLE', 'တာဝန်/အခန်းကဏ္ဍ')} value={role} />
              <Info label={t('ACCOUNT STATUS', 'အကောင့်အခြေအနေ')} value={status} />
              <Info label={t('BRANCH', 'ရုံးခွဲ')} value={branch} />
              <Info label={t('USER ID', 'အသုံးပြုသူ ID')} value={profile?.auth_user_id || user?.id || '-'} />
            </div>
          </div>

          <a href="https://www.britiumexpress.com/account-deletion.html" className="block rounded-xl bg-white px-3 py-3 text-center text-sm font-medium text-[#31547b] underline">{t("Request account and data deletion", "အကောင့်နှင့် အချက်အလက် ဖျက်ရန် တောင်းဆိုမည်")}</a>
          <div className="rounded-2xl border border-[#dce6f1] bg-white p-6">
            <h3 className="mb-4 border-b border-[#dce6f1] pb-4 text-[14px] uppercase tracking-widest text-[#152238]">{t('Authorized Territory', 'ခွင့်ပြုထားသော လုပ်ငန်းနယ်ပယ်')}</h3>
            {territories.length ? (
              <div className="space-y-3">
                {territories.map((territory, index) => (
                  <div key={`${territory.scope_type}-${territory.branch_code ?? ''}-${territory.township_key ?? ''}-${index}`} className="rounded-xl border border-[#dce6f1] bg-[#eef4fb] p-4">
                    <div className="flex flex-wrap items-center gap-2 text-[12px] text-[#152238]">
                      <strong>{territory.scope_type}</strong>
                      {territory.branch_code ? <span>• {territory.branch_code}</span> : null}
                      {territory.township_key ? <span>• {territory.township_key}</span> : null}
                    </div>
                    <div className="mt-2 text-[11px] uppercase tracking-wide text-[#526279]">
                      {territory.can_read ? 'READ ' : ''}{territory.can_create ? 'CREATE ' : ''}{territory.can_update ? 'UPDATE ' : ''}{territory.can_delete ? 'DELETE' : ''}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-[12px] text-[#526279]">{t('No territory restriction is assigned to this role.', 'ဤအခန်းကဏ္ဍအတွက် သီးခြားနယ်ပယ်ကန့်သတ်ချက် မသတ်မှတ်ထားပါ။')}</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="mb-2 text-[11px] uppercase tracking-widest text-[#526279]">{label}</div>
      <div className="min-h-12 break-all rounded-xl border border-[#dce6f1] bg-[#eef4fb] p-3 text-[13px] text-[#152238]">{value}</div>
    </div>
  );
}
