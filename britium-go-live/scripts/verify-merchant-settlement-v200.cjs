// Run with: node scripts/verify-merchant-settlement-v200.cjs
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const React = require('react');
const {create, act} = require('react-test-renderer');
let calls = [], snapshot;
const source = fs.readFileSync('src/pages/MerchantSettlementPage.tsx', 'utf8');
const compiled = ts.transpileModule(source, {compilerOptions:{module:ts.ModuleKind.CommonJS, jsx:ts.JsxEmit.ReactJSX, target:ts.ScriptTarget.ES2020}}).outputText;
let uploadReply, uploadPending;
const rtoRows = [
  {delivery_way_id:'RETURN-01',policy_month:'2026-11-01',monthly_ways:100,waiver_limit:5,rto_position:1,return_fee:0,fee_status:'EXEMPT'},
  {delivery_way_id:'RETURN-06',policy_month:'2026-11-01',monthly_ways:100,waiver_limit:5,rto_position:6,return_fee:4000,fee_status:'PENDING_DEDUCTION'},
];
const client={from:(name)=>({select:()=>({limit:async()=>({data:name==='merchant_master'?[{merchant_code:'TSW',merchant_name:'Three & Six Online Store',business_name:'Three & Six'}]:[],error:null})})}),rpc:async(name,args)=>{calls.push({name,args});return {data:name==='be_report_merchant_page_v2'?{...snapshot,ok:true,total:snapshot.rows.length,rows:snapshot.rows.slice(args.p_offset,args.p_offset+1)}:name==='be_finance_settlement_snapshot_v3'?snapshot:name==='be_finance_monthly_rto_preview'?rtoRows:name==='be_merchant_return_queue_v1'?[]:{ok:true},error:null};},auth:{getUser:async()=>({data:{user:{id:'USER1'}},error:null})},storage:{from:bucket=>({upload:async()=>uploadPending||uploadReply||{data:{path:'receipt.png'},error:null},getPublicUrl:path=>({data:{publicUrl:'https://example.supabase.co/storage/v1/object/public/'+bucket+'/'+path}}),createSignedUrl:async()=>({data:{signedUrl:'https://example.supabase.co/signed'},error:null})})}};
function loadLocal(path){const m={exports:{}};vm.runInNewContext(ts.transpileModule(fs.readFileSync(path,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2020}}).outputText,{exports:m.exports,require:localRequire,URL,crypto:require('node:crypto').webcrypto,console});return m.exports;}
function localRequire(name){if(name==='@/integrations/supabase/client')return {supabase:client};if(name.startsWith('@/lib/'))return loadLocal('src/lib/'+name.slice(6)+'.ts');if(name.startsWith('@/pages/'))return loadLocal('src/pages/'+name.slice(8)+'.ts');if(name.startsWith('@/components/'))return loadLocal('src/components/'+name.slice(13)+'.tsx');return require(name);}
const mod = {exports:{}};
vm.runInNewContext(compiled, {exports:mod.exports, require:localRequire, crypto:require('node:crypto').webcrypto, console, URL, setTimeout, clearTimeout});
const Page = mod.exports.default;
const text = n => typeof n==='string'?n:(n?.children||[]).map(text).join('');
function fixture(role='SUPERADMIN') { return {scope:{role},wallet:{britium_owes:30000,paid_amount:20000,owes_britium:0},rows:[{parcel_id:'P1',delivery_way_id:'WAY1',merchant_id:'TSW',merchant_name:'TSW',status:'DELIVERED',validation_status:'OK',settlement_eligible:true,merchant_final_settlement_amount:50000},{parcel_id:'P2',delivery_way_id:'WAY2',merchant_id:'TSW',status:'DELIVERED',validation_status:'OK',settlement_eligible:false,settlement_state:'WAITING_COD_REMITTANCE'}],batches:[{id:'B1',batch_number:'BATCH1',merchant_id:'TSW',merchant_name:'TSW',status:'PARTIALLY_PAID',batch_net_payable:50000,paid_amount:20000,outstanding_amount:30000}],payments:[]}; }
async function render(role) { calls=[];snapshot=fixture(role);let tree;await act(async()=>{tree=create(React.createElement(Page));});return tree; }
const button = (tree,prefix)=>tree.root.findAllByType('button').find(n=>text(n).startsWith(prefix));
const input = (tree,label)=>tree.root.findAllByType('label').find(n=>text(n).startsWith(label)).findByType('input');
async function change(node,value) { await act(async()=>node.props.onChange({target:{value}})); }
async function openPayments(tree) { await act(async()=>button(tree,'03 · Record payment').props.onClick()); }
(async()=>{
 let tree=await render();
 const toolbar=()=>tree.root.findByProps({'data-settlement-action-toolbar':'true'});
 assert.ok(toolbar(),'visible action toolbar must exist on parcel stage');
 assert.ok(tree.root.findAllByProps({'data-action':'create-draft'}).length===1,'create-draft shortcut must be visible');
 for(const [tab,action] of [['02 · Review & approval',null],['03 · Record payment','record-payment'],['04 · Adjustments','request-adjustment'],['05 · Payment history','export-payment-history']]){
   await act(async()=>button(tree,tab).props.onClick());
   assert.ok(toolbar(),'action toolbar missing after switching to '+tab);
   if(action)assert.equal(tree.root.findAllByProps({'data-action':action}).length,1,'missing visible '+action+' button');
 }
 await act(async()=>button(tree,'01 · Merchant settlement').props.onClick());
 const merchantOption=tree.root.findAllByType('option').find(n=>n.props.value==='TSW');
 assert.ok(text(merchantOption).includes('Three & Six Online Store (TSW)'),'merchant selector must show full merchant name');
 assert.ok(tree.root.findAllByType('h2').some(n=>text(n).includes('Three & Six Online Store (TSW)')),'cashier payout title must show merchant full name');
 assert.equal(tree.root.findByProps({'aria-label':'Select WAY1'}).props.disabled,false);
 assert.equal(tree.root.findByProps({'aria-label':'Select WAY2'}).props.disabled,true);
 await act(async()=>tree.root.findByProps({'aria-label':'Select WAY1'}).props.onChange());
 assert.ok(text(tree.toJSON()).includes('46,000 MMK'),'selected draft preview deducts only the non-waived return fee');
 await act(async()=>button(tree,'Review RTO allowance').props.onClick());
 assert.ok(calls.some(call=>call.name==='be_merchant_return_queue_v1'),'RTO inspector retains merchant return custody history');
 assert.ok(text(tree.toJSON()).includes('Return fee waived'),'RTO inspector shows the fee waiver');
 assert.ok(text(tree.toJSON()).includes('100 Britium-managed ways'),'RTO inspector shows the monthly basis');
 await act(async()=>tree.root.findByProps({'aria-label':'Close drawer'}).props.onClick());
 await act(async()=>button(tree,'Create draft batch').props.onClick());
 assert.deepEqual(JSON.parse(JSON.stringify(calls.find(c=>c.name==='be_finance_create_settlement_batch_v3').args.p_parcel_ids)),['P1']);
 await openPayments(tree);
 await change(tree.root.findByProps({'aria-label':'Payment amount BATCH1'}),'30001');
 await change(input(tree,'Transfer / receipt reference'),'REF1');
 await change(input(tree,'Beneficiary bank'),'Merchant bank');
 await change(input(tree,'Receipt / evidence'),'https://example.test/receipt');
 assert.equal(button(tree,'Record ').props.disabled,true,'overpayment blocked');
 assert.match(text(tree.root.findByProps({id:'settlement-payment-status'})),/outstanding balance/);
 await change(tree.root.findByProps({'aria-label':'Payment amount BATCH1'}),'10000');
 await change(input(tree,'Receipt / evidence'),'http://example.test/receipt');
 assert.equal(button(tree,'Record ').props.disabled,true,'HTTPS evidence required');
 assert.match(text(tree.root.findByProps({id:'settlement-payment-status'})),/HTTPS evidence/);
 await change(input(tree,'Receipt / evidence'),'https://example.test/receipt');
 assert.equal(button(tree,'Record ').props.disabled,false);
 const send=button(tree,'Record ').props.onClick;
 await act(async()=>{send();send();});
 const payments=calls.filter(c=>c.name==='be_finance_record_payment_transfers_v1');
 assert.equal(payments.length,1,'double click must submit once');
 assert.deepEqual(JSON.parse(JSON.stringify(payments[0].args)),{p_transfers:[{allocations:[{batch_id:'B1',amount:10000}],reference:'REF1',method:'BANK_TRANSFER',account:'Merchant bank',evidence_url:'https://example.test/receipt'}]});
 tree.unmount();tree=await render('FINANCE_MANAGER');
 await openPayments(tree);
 await change(tree.root.findByProps({'aria-label':'Payment amount BATCH1'}),'20000');
 await change(input(tree,'Transfer / receipt reference'),'F09-UPLOAD');
 await change(input(tree,'Beneficiary bank'),'KBZ merchant');
 const receiptInput=tree.root.findAllByType('input').find(n=>n.props.type==='file');
 assert.ok(receiptInput,'Finance needs a receipt file picker');
 let finish;uploadPending=new Promise(resolve=>{finish=resolve});
 let request;
 await act(async()=>{request=receiptInput.props.onChange({target:{files:[{name:'kbz.png',type:'image/png',size:30}],value:'kbz.png'}});});
 assert.equal(button(tree,'Record ').props.disabled,true,'payment blocked during receipt upload');
 await act(async()=>{finish({data:{path:'receipt.png'},error:null});await request});uploadPending=null;
 assert.equal(button(tree,'Record ').props.disabled,false,'successful upload supplies required evidence');
 assert.ok(tree.root.findByProps({'aria-label':'Replace receipt'}));
 assert.match(text(tree.toJSON()),/Receipt attached · kbz\.png/);
 assert.ok(button(tree,'Preview receipt'));
 await act(async()=>button(tree,'Add transfer').props.onClick());
 const second=tree.root.findAllByType('fieldset')[1];
 await change(second.findByProps({'aria-label':'Payment amount BATCH1'}),'10001');
 await change(second.findByType('select'),'KBZ_PAY');
 await change(input({root:second},'Transfer / receipt reference'),'F09-SPLIT');
 await act(async()=>second.findByProps({'aria-label':'Upload receipt'}).props.onChange({target:{files:[{name:'split.png',type:'image/png',size:30}],value:'split.png'}}));
 assert.equal(button(tree,'Record ').props.disabled,true,'split transfers cannot overpay in aggregate');
 await change(second.findByProps({'aria-label':'Payment amount BATCH1'}),'10000');
 await change(input({root:second},'Transfer / receipt reference'),'f09-upload');
 assert.equal(button(tree,'Record ').props.disabled,true,'duplicate transfer references are blocked');
 await change(input({root:second},'Transfer / receipt reference'),'F09-SPLIT');
 await act(async()=>button(tree,'Record ').props.onClick());
 const uploadedPayment=calls.find(c=>c.name==='be_finance_record_payment_transfers_v1');
 const posted=uploadedPayment.args.p_transfers;
 assert.equal(posted[0].allocations[0].amount,20000);
 assert.equal(posted[1].allocations[0].amount,10000);
 assert.equal(posted[1].method,'KBZ_PAY');
 for(const transfer of posted){
   assert.match(transfer.evidence_url,/object\/authenticated\/merchant-settlement-receipts\/USER1\//);
   assert.ok(!transfer.evidence_url.includes('token='));
 }
 assert.notEqual(posted[0].evidence_url,posted[1].evidence_url);
 assert.equal(input(tree,'Receipt / evidence').props.value,'','successful payment clears receipt for next transfer');
 uploadReply={data:null,error:{message:'Upload denied'}};
 await act(async()=>tree.root.findByProps({'aria-label':'Upload receipt'}).props.onChange({target:{files:[{name:'kbz.png',type:'image/png',size:30}],value:'kbz.png'}}));
 assert.ok(tree.root.findAllByProps({role:'alert'}).some(n=>text(n).includes('Upload denied')));
 assert.equal(button(tree,'Record ').props.disabled,true,'failed upload must not enable payment');
 tree.unmount();
 uploadReply=null;
 for(const financeRole of ['FINANCE','FINANCE_CREATOR','FINANCE_REVIEWER','FINANCE_APPROVER']){
  tree=await render(financeRole);
  await openPayments(tree);
  const picker=tree.root.findByProps({'aria-label':'Upload receipt'});
  assert.equal(picker.props.disabled,false,financeRole+' can upload receipts');
  await act(async()=>picker.props.onChange({target:{files:[{name:'staff.png',type:'image/png',size:30}],value:'staff.png'}}));
  assert.match(input(tree,'Receipt / evidence').props.value,/object\/authenticated\/merchant-settlement-receipts/);
  assert.equal(button(tree,'Record ').props.disabled,true,financeRole+' retains payment restriction');
  tree.unmount();
 }
 tree=await render('FINANCE_CREATOR');
 await openPayments(tree);
 assert.equal(button(tree,'Record ').props.disabled,true,'creator cannot record payment');
 tree.unmount();
 console.log('Merchant settlement V200 UI PASS: COD eligibility, batch selection, partial allocation, overpayment/evidence validation, role gate and double-click guard');
})().catch(e=>{console.error(e);process.exitCode=1;});
