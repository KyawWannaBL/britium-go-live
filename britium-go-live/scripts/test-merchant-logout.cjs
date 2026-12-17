const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const React = require('react');
const { create, act } = require('react-test-renderer');
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((yes,no) => { resolve=yes; reject=no; });
  return {promise, resolve, reject};
};
let request = deferred(), logout = deferred(), logoutCalls = 0, lang = 'en';
let user = {id:'merchant-test',email:'merchant@example.test'};
const mockAuth = () => ({user,signOut:() => { logoutCalls++; return logout.promise; }});
const mockLanguage = () => ({lang,setLang:v => {lang=v;}});
const empty = () => null;
const passthrough = ({children}) => children;
const mocks = {
  '@/integrations/supabase/client': {supabase:{rpc:(name, args) => {
    assert.equal(name,'be_merchant_portal_workflow');
    assert.equal(args.p_action,'snapshot');
    return {abortSignal:()=>request.promise};
  }}},
  '@/contexts/AuthContext': {useAuth:mockAuth},
  '@/contexts/LanguageContext': {useLanguage:mockLanguage},
  './merchantPortalLanguage': {merchantLabel:(value,locale) => value==='Sign out' && locale==='my' ? 'အကောင့်မှ ထွက်ရန်' : value},
  './merchantPortal.css': {},
  './MerchantReports': {MerchantShipmentHistory:passthrough,MerchantStatementHistory:passthrough,MerchantStatus:empty},
  './merchantReportApi': {merchantReport:async()=>null},
  './DailyMerchantParcelActivity': {MerchantDailyActivities:empty,MerchantOperationNotifications:empty},
  './merchantRateCalculator': {calculateParcelVolume:empty,resolveMerchantQuoteTownship:empty},
  '@/components/MerchantFinanceWorkspace': {MerchantPendingSettlement:empty},
  '@/lib/merchantFinanceWorkspace': {loadMerchantDashboard:async()=>({total:0,delivered_today:0,pending_settlement:0}),loadMerchantJourney:async()=>[]},
  '@/components/parcel/ParcelPhotoGallery': {default:empty},
  '@/components/hr/PersonnelProfileCard': {ProfilePanel:empty,ProfilePortrait:empty},
  '@/components/SettlementReceiptLink': {default:empty},
  'qrcode.react': {QRCodeSVG:empty},
};
const output={};
const compiled=ts.transpileModule(fs.readFileSync('src/pages/MerchantPortalPage.tsx','utf8'),{
  compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022}
}).outputText;
Function('require','exports','window',compiled)(name=>mocks[name]??require(name),output,{setInterval:()=>1,clearInterval:()=>{}});
const app=()=>React.createElement(output.default);
const text=n=>typeof n==='string'?n:(n?.children||[]).map(text).join('');
const logoutButton=tree=>tree.root.findByType('header').findAllByType('button').find(n=>n.props['data-merchant-logout']===true);
const labeled=(tree,label)=>tree.root.findAllByType('button').find(n=>text(n)===label);
const validate=(tree,expected='Log out')=>{
  const button=logoutButton(tree);
  assert.ok(button,'Logout must be in the visible persistent header');
  assert.equal(text(button),expected);
  assert.equal(button.props.type,'button','Logout must not submit a parcel form');
  assert.equal(button.props.disabled,false);
  assert.match(button.props.className,/merchant-logout/);
  return button;
};
(async()=>{
  let tree;
  await act(async()=>{tree=create(app());});
  validate(tree);
  await act(async()=>request.resolve({error:{message:'Snapshot unavailable'},data:null}));
  validate(tree);
  assert.ok(text(tree.toJSON()).includes('Snapshot unavailable'));
  request=deferred();
  await act(async()=>labeled(tree,'Retry').props.onClick());
  validate(tree);
  await act(async()=>request.resolve({error:null,data:{merchant_code:'TEST',merchant_name:'Long Merchant Account Name',pickups:[],shipments:[],settlements:[],payments:[],wallet:{},tickets:[]}}));
  validate(tree);
  const bottom=tree.root.findByProps({className:"merchant-bottom-nav print:hidden"});
  assert.deepEqual(bottom.findAllByType("button").map(text),["Home","Pickups","Shipments","Finance"]);
  await act(async()=>bottom.findAllByType("button")[1].props.onClick());
  assert.ok(text(tree.toJSON()).includes("Request pickup"));
  await act(async()=>bottom.findAllByType("button")[3].props.onClick());
  assert.ok(text(tree.toJSON()).includes("Statements"));
  await act(async()=>tree.root.findAllByType("button").find(n=>n.props["aria-label"]==="Open tools menu").props.onClick());
  assert.ok(labeled(tree,'Profile'));
  await act(async()=>labeled(tree,'Profile').props.onClick());
  validate(tree);
  lang='my';
  await act(async()=>tree.update(app()));
  validate(tree,'အကောင့်မှ ထွက်ရန်');
  lang='en';
  await act(async()=>tree.update(app()));
  const click=validate(tree).props.onClick;
  await act(async()=>{click();click();});
  assert.equal(logoutCalls,1,'Duplicate taps must not issue duplicate logout calls');
  assert.equal(logoutButton(tree).props.disabled,true);
  await act(async()=>logout.reject(new Error('Sign-out unavailable')));
  validate(tree);
  assert.ok(text(tree.toJSON()).includes('Sign-out unavailable'));
  logout=deferred();
  await act(async()=>validate(tree).props.onClick());
  assert.equal(logoutCalls,2);
  await act(async()=>{user=null;logout.resolve();tree.update(app());});
  assert.equal(tree.toJSON(),null,'Signed-out merchant data must be unmounted');
  await act(async()=>tree.unmount());
  const css=fs.readFileSync('src/pages/merchantPortal.css','utf8');
  assert.match(css,/grid-template-areas:\s*"brand controls logout"/);
  assert.match(css,/grid-template-areas:\s*"brand logout" "controls controls"/);
  assert.match(css,/\.merchant-header \.merchant-logout\s*\{[^}]*min-height:\s*44px/);
  assert.match(css,/\.merchant-top\s*\{[^}]*position:\s*sticky/);
  const main=fs.readFileSync('src/merchant-main.tsx','utf8');
  assert.match(main,/AuthProvider signOutScope="local"/,'Never widen merchant logout scope');
  console.log('PASS merchant logout persistent header, loading/failure/retry, profile, localization, duplicate guard, local session scope and responsive layout contract');
})().catch(e=>{console.error(e);process.exitCode=1;});
