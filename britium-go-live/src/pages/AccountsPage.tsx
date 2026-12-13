import WorkspaceSections from "@/components/WorkspaceSections";
import { useLanguage } from '@/contexts/LanguageContext';
import AccountAccessPanel from '@/components/accounts/AccountAccessPanel';
import ExistingMerchantLoginLink from '@/components/accounts/ExistingMerchantLoginLink';
import PendingMerchantApprovals from '@/components/accounts/PendingMerchantApprovals';
export default function AccountsPage(){
 const {t}=useLanguage();
 return <div className="be-operations-page space-y-4 text-[#eef8ff]">
  <AccountAccessPanel defaultOpen heading={t('Account Management','အကောင့် စီမံခန့်ခွဲမှု')}
    workspaceNavigation={<WorkspaceSections label={t('Account sections','အကောင့် ကဏ္ဍများ')} sections={[
      ['linked-sign-in-accounts', t('Linked accounts','ချိတ်ဆက်ထားသော အကောင့်များ')],
      ['merchant-signup-approvals', t('Merchant approvals','ကုန်သည် အကောင့် အတည်ပြုရန်')],
      ['merchant-existing-login-link', t('Link merchant login','ကုန်သည် အကောင့် ချိတ်ဆက်ရန်')],
    ]} />}
  />
  <PendingMerchantApprovals/>
  <ExistingMerchantLoginLink/>
 </div>;
}
