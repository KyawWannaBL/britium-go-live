const assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript'),React=require('react');const {create,act}=require('react-test-renderer');
const text=n=>typeof n==='string'?n:(Array.isArray(n)?n:n?.children||[]).map(text).join('');let role='superadmin',calls=[],throwNetwork=false,pending=null;const rows=[{auth_user_id:'LOGIN',full_name:'Existing',email:'existing@example.test',role_code:'merchant',status:'active',active:true}];
const directory=[...rows,
 {auth_user_id:'BLOCKED',full_name:'Blocked Merchant',email:'blocked@example.test',role_code:'merchant',status:'blocked',active:false},
 {user_id:'UNASSIGNED',auth_user_id:null,full_name:'Unassigned Employee',email:'unassigned@example.test',status:'unassigned'},
 ...Array.from({length:7},(_,i)=>({auth_user_id:'EXTRA'+i,full_name:'Extra '+i,email:'extra'+i+'@example.test',role_code:'warehouse',worker_code:'WH_'+i,status:'active'}))
];
const client={functions:{invoke:async(name,{body})=>{calls.push(body);if(throwNetwork)throw Error('Network interrupted');if(pending)return pending;return {data:body.action==='list_accounts'?{success:true,rows:body.merchant_code?rows:directory}:{success:true,message:'Account updated'},error:null};}}};
let Page;try{const source=fs.readFileSync('src/components/accounts/AccountAccessPanel.tsx','utf8');const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText;const out={};Function('require','exports','window',compiled)(n=>n.includes('supabase')?{supabase:client}:n.includes('AuthContext')?{useAuth:()=>({role})}:require(n),out,{confirm:()=>true});Page=out.default;}catch(e){if(e.code!=='ENOENT')throw e;Page=()=>null;}
const button=(tree,label)=>tree.root.findAllByType('button').find(n=>text(n)===label);const input=(tree,label)=>tree.root.findByProps({'aria-label':label});
(async()=>{let tree;await act(async()=>{tree=create(React.createElement(Page,{merchantCode:'ABC',name:'Merchant',email:'merchant@example.test',defaultOpen:true}));});assert.ok(text(tree.toJSON()).includes('existing@example.test'),'render live linked accounts');await act(async()=>button(tree,'Edit login').props.onClick());await act(async()=>input(tree,'Login name').props.onChange({target:{value:'Changed'}}));await act(async()=>button(tree,'Save login').props.onClick());assert.deepEqual(calls.find(x=>x.action==='update_account'),{action:'update_account',user_id:'LOGIN',full_name:'Changed',phone:''});throwNetwork=true;await act(async()=>button(tree,'Refresh logins').props.onClick());assert.ok(text(tree.toJSON()).includes('Network interrupted'));assert.equal(button(tree,'Refresh logins').props.disabled,false);await act(async()=>tree.unmount());role='finance';calls=[];await act(async()=>{tree=create(React.createElement(Page,{defaultOpen:true}));});assert.ok(text(tree.toJSON()).includes('administrator'));assert.equal(calls.length,0,'non-admin UI cannot call privileged backend');await act(async()=>tree.unmount());role='superadmin';throwNetwork=false;calls=[];
let focused=false;
await act(async()=>{tree=create(React.createElement(Page,{defaultOpen:true}),{createNodeMock:node=>node.type==='h3'?{focus(){focused=true;}}:null});});
assert.ok(text(tree.toJSON()).includes('Page 1 of 2'));
await act(async()=>button(tree,'Next').props.onClick());
assert.ok(text(tree.toJSON()).includes('Page 2 of 2'));
await act(async()=>input(tree,'Search accounts').props.onChange({target:{value:'WH 6'}}));
assert.ok(text(tree.toJSON()).includes('extra6@example.test'));
assert.ok(!text(tree.toJSON()).includes('existing@example.test'));
await act(async()=>input(tree,'Search accounts').props.onChange({target:{value:''}}));
await act(async()=>button(tree,'Blocked · 1').props.onClick());
assert.ok(text(tree.toJSON()).includes('blocked@example.test'));
assert.ok(!text(tree.toJSON()).includes('existing@example.test'));
await act(async()=>button(tree,'All accounts · 10').props.onClick());
await act(async()=>button(tree,'Create account').props.onClick());
const visible=text(tree.toJSON());
assert.ok(visible.indexOf('Create linked login')<visible.indexOf('existing@example.test'));
assert.ok(focused,'create account moves focus to the form');
for(const [label,value] of [['Login link type','merchant'],['Saved master code','ABC'],['Login name','New Merchant'],['Login email','new@example.test'],['Temporary password','User-supplied-secret']])await act(async()=>input(tree,label).props.onChange({target:{value}}));
let finish;pending=new Promise(resolve=>finish=resolve);const submit=button(tree,'Create linked login').props.onClick;await act(async()=>{submit();submit();});assert.equal(calls.filter(x=>x.action==='create_account').length,1,'double create must submit once');assert.equal(calls.find(x=>x.action==='create_account').merchant_code,'ABC');assert.equal(calls.find(x=>x.action==='create_account').role,'merchant');pending=null;await act(async()=>finish({data:{success:true},error:null}));
await act(async()=>button(tree,'Reset password').props.onClick());await act(async()=>input(tree,'Temporary password').props.onChange({target:{value:'New-temporary-secret'}}));await act(async()=>button(tree,'Set temporary password').props.onClick());assert.equal(calls.find(x=>x.action==='reset_password').user_id,'LOGIN');
await act(async()=>button(tree,'Delete login').props.onClick());assert.equal(calls.find(x=>x.action==='delete_account').user_id,'LOGIN');await act(async()=>tree.unmount());console.log('PASS rendered account listing, edit, create, reset, delete, duplicate-submit protection, network recovery and role boundary');})().catch(e=>{console.error(e);process.exitCode=1;});
