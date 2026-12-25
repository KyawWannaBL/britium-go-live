import { useLanguage } from '@/contexts/LanguageContext';
import AccountAccessPanel from '@/components/accounts/AccountAccessPanel';
import ExistingMerchantLoginLink from '@/components/accounts/ExistingMerchantLoginLink';
export default function AccountsPage(){
 const {t}=useLanguage();
 return <main className="space-y-5 text-[#eef8ff]">
  <AccountAccessPanel defaultOpen heading={t('Account Management','အကောင့် စီမံခန့်ခွဲမှု')}/>
  <ExistingMerchantLoginLink/>
 </main>;
}
