const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript'),React=require('react'),{renderToStaticMarkup}=require('react-dom/server'),{chromium}=require('playwright-core');
// Render the real shell/sidebar with read-only auth/navigation adapters. No login
// or backend writes are made. The browser uses the actual production CSS bundle.
function load(code,mocks,win){const box={exports:{}};vm.runInNewContext(ts.transpileModule(code,{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText,{module:box,exports:box.exports,require:n=>mocks[n]??require(n),window:win,console});return box.exports;}
function markup(width){
 const win={innerWidth:width,localStorage:{getItem:()=> '1'}};
 const icon=()=>React.createElement('svg',{width:18,height:18});
 const icons=new Proxy({},{get:()=>icon});
 const sidebar=load(fs.readFileSync('src/components/Sidebar.tsx','utf8'),{'lucide-react':icons,'react-router-dom':{Link:({to,children,...props})=>React.createElement('a',{...props,href:to},children),useLocation:()=>({pathname:'/dashboard'}),useNavigate:()=>()=>{}},'@/integrations/supabase/client':{supabase:{}},'@/contexts/AuthContext':{useAuth:()=>({profile:{role:'SUPERADMIN'}})},'@/lib/accessControl':{filterAuthorizedPaths:(_,links)=>links}},win);
 const source=ts.createSourceFile('App.tsx',fs.readFileSync('src/App.tsx','utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
 const shell=source.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='AppShell').getText(source).replace('function AppShell','export function AppShell');
 const compiled=load(`import {useState,useEffect} from 'react';import Sidebar,{workspaceTitle} from 'sidebar';import {useLocation} from 'router';import {Sheet,SheetTrigger,SheetContent,SheetTitle} from 'drawer';import {useLanguage} from 'language';import {Globe,Menu} from 'lucide-react';import WarehousePendingGlobalAlert from 'alert';const GLOBAL_FONT='';${shell}`,{sidebar,router:{useLocation:()=>({pathname:'/dashboard'})},drawer:{Sheet:({children})=>children,SheetTrigger:({children})=>children,SheetContent:()=>null,SheetTitle:()=>null},language:{useLanguage:()=>({lang:'my',toggleLang:()=>{}})},'lucide-react':icons,alert:{default:()=>null}},win).AppShell;
 const child=React.createElement('section',null,
  React.createElement('h1',null,'Merchant settlement / ငွေစာရင်း'),
  React.createElement('div',{className:'be-table-scroll',tabIndex:0},
   React.createElement('table',{style:{minWidth:1900}},
    React.createElement('thead',null,React.createElement('tr',null,React.createElement('th',null,'Way ID'))),
    React.createElement('tbody',null,Array.from({length:40},(_,id)=>React.createElement('tr',{key:id,style:{height:34}},React.createElement('td',null,'Record '+id)))))),
  React.createElement('div',{style:{height:900}},
   React.createElement('button',{id:'jump-target',style:{marginTop:700}},'Jump target')));
 return renderToStaticMarkup(React.createElement(compiled,null,child));
}
async function geometry(browser, css, width, height, insets = false) {
 const page = await browser.newPage({viewport:{width,height}, hasTouch:width<1024});
 try {
  const insetValues = {'safe-area-inset-top':'20px','safe-area-inset-bottom':'16px','safe-area-inset-left':'12px'};
  const styles = insets ? css.replace(/env\((safe-area-inset-[a-z]+)(?:,[^)]*)?\)/g,(_,name)=>insetValues[name]||'0px') : css;
  await page.setContent(`<style>${styles}</style><div id="root">${markup(width)}<div aria-hidden="true" style="height:300px"></div></div>`);
  const m = await page.evaluate(() => {
   const element = (selector) => document.querySelector(selector);
   const shell = element('[data-be-app-shell]');
   const main = element('[data-be-main]');
   const bar = element('.be-workspace-bar');
   const scroll = element('.be-table-scroll');
   const head = scroll.querySelector('thead');
   const barTop = bar.getBoundingClientRect().top;
   const headTop = head.getBoundingClientRect().top;
   scroll.scrollTop = 140;
   scroll.scrollLeft = 120;
   const headDelta = head.getBoundingClientRect().top - headTop;
   element('#jump-target').scrollIntoView({block:'start'});
   return {
    sidebar:element('[data-be-sidebar]').getBoundingClientRect().width,
    menu:element('.be-workspace-menu').getBoundingClientRect().width,
    shellHeight:shell.getBoundingClientRect().height, documentWidth:document.documentElement.scrollWidth,
    mainLeft:main.getBoundingClientRect().left, mainRight:main.getBoundingClientRect().right,
    rootY:document.getElementById("root").scrollTop, mainY:main.scrollTop, tableX:scroll.scrollLeft, tableY:scroll.scrollTop, headDelta,
    barDelta:bar.getBoundingClientRect().top-barTop, barTop,
   };
  });
  assert.ok(m.documentWidth<=width+1 && m.mainRight<=width+1, 'horizontal scrolling stays within the screen');
  assert.ok(Math.abs(m.shellHeight-height)<1, 'shell fits the visible height');
  assert.equal(m.sidebar,width<1024?0:64,'phones and tablets reserve no space for desktop navigation');
  assert.equal(m.menu,width<1024?44:0,'compact layouts show the drawer trigger');
  assert.ok(m.mainY>0 && m.tableX>0 && m.tableY>0,'workspace and table scroll independently');
  assert.equal(m.barDelta,0,'workspace heading remains visible after a section jump');
  assert.equal(m.rootY,0,'scrollIntoView must leave the app root at the top');
  assert.ok(Math.abs(m.headDelta)<2,'column headers stay fixed while the table scrolls');
  if(insets) {
   assert.ok(m.mainLeft >= 12 && m.barTop >= 20, "workspace clears the display cutout");
  }
  console.log(`${width}×${height}${insets?' with safe-area insets':''}: PASS`);
 } finally { await page.close(); }
}

(async()=>{
 const css=fs.readdirSync('dist/assets').filter(x=>x.endsWith('.css')).map(x=>fs.readFileSync(`dist/assets/${x}`,'utf8')).join('\n');
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE_PATH,headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
 try {
  for(const [width,height] of [[320,568],[360,640],[390,844],[360,300],[640,360],[768,1024],[1024,768],[1280,800],[1920,1080]]) await geometry(browser,css,width,height);
  await geometry(browser,css,320,568,true);
 } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
