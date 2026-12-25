/* Non-secret software acceptance. Uses the app's actual print and scanner code,
 * synthetic records only. No Supabase access and no production network calls. */
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import {execFileSync} from "node:child_process";
import {build} from "vite";
import http from "node:http";
import {createRequire} from "node:module";
import {pathToFileURL} from "node:url";
import {chromium} from "playwright-core";
const root=process.cwd();
const dir=path.join(root,".wayid-label-acceptance");
let server,browser;
try{
 await fs.mkdir(dir,{recursive:true});
 const source=await fs.readFile(path.join(root,"src/pages/WaybillStudioPage.tsx"),"utf8");
 const start=source.indexOf("export const WAYBILL_TOWNSHIP_ONLY_BUILD");
 const end=source.indexOf("export default function BritiumUnifiedPrintStudioV33");
 assert.ok(start>=0&&end>start,"Waybill source boundaries changed");
 const pure=source.slice(start,end).replace(/^import .*;\s*$/gm,"");
 const b=source.indexOf("  function buildPrintHtml(targetRows: PrintRow[])");
 const e=source.indexOf("\n  const visibleRows = rows;",b);
 assert.ok(b>=0&&e>b,"Actual print HTML function changed");
 const builder=source.slice(b,e);
 const harness='import React from "react";\n'
 +'import {localBarcodeUrl,localQrUrl,prepareWaybillCodes} from "../src/lib/waybillLocalCodes";\n'
 +'import {renderAuthorizedPrint} from "../src/lib/authorizedPrintPreview";\n'
 +'import {normalizeWarehouseScan} from "../src/lib/warehouseScan";\n'
 +'import {BarcodeFormat,QRCodeReader,Code128Reader,RGBLuminanceSource,HybridBinarizer,BinaryBitmap,DecodeHintType} from "@zxing/library";\n'
 +pure+'\n'
 +'async function run(label: Label,mode:string){\n'
 +'const paper:Paper="4x6";const page=mode==="rp"?{width:"100mm",height:"150mm",page:"100mm 150mm"}:paperSize(paper);const layout=mode==="rp"?{columns:1,rows:1,perSheet:1,labelWidth:"100mm",labelHeight:"150mm",description:"RP-400H"}:layoutFor(paper,label);const docType:DocType="WAYBILL";\n'
 +builder+'\n'
 +'const rows=Array.from({length:label==="4x6"?(mode==="rp"?1:26):8},(_,i)=>{const n=label==="4x6"?i+1:i+27;const id="D1225-"+(n<=26?"MMA":"KSC")+"-"+String(n).padStart(4,"0");return {waybill_no:id,source_waybill_no:id,merchant_name:"Synthetic UAT only",recipient_name:"TEST — NOT A SHIPMENT",recipient_phone:"000000000",item_price:10000+n,delivery_fee:4000,cod_amount:14000+n,actual_collect:14000+n,township:"Insein",recipient_address:"Synthetic software test",created_at:"2026-12-25"};});\n'
 +'await prepareWaybillCodes(rows.map(r=>r.waybill_no));await renderAuthorizedPrint(window,buildPrintHtml(rows),rows.length);\n'
 +'const labels=Array.from(document.querySelectorAll("article.be-label"));if(labels.length!==rows.length)throw Error("Label count mismatch");\n'
 +'const decode=(img:HTMLImageElement,format:BarcodeFormat,scale:number)=>{const canvas=document.createElement("canvas");const r=img.getBoundingClientRect();canvas.width=Math.ceil(r.width*scale);canvas.height=Math.ceil(r.height*scale);const ctx=canvas.getContext("2d")!;ctx.fillStyle="white";ctx.fillRect(0,0,canvas.width,canvas.height);ctx.imageSmoothingEnabled=false;ctx.drawImage(img,0,0,canvas.width,canvas.height);const pixels=ctx.getImageData(0,0,canvas.width,canvas.height).data;const luma=new Uint8ClampedArray(canvas.width*canvas.height);for(let i=0;i<luma.length;i++)luma[i]=(pixels[i*4]*306+pixels[i*4+1]*601+pixels[i*4+2]*117)>>10;const reader=format===BarcodeFormat.QR_CODE?new QRCodeReader():new Code128Reader();const bitmap=new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(luma,canvas.width,canvas.height)));try{return reader.decode(bitmap,new Map([[DecodeHintType.TRY_HARDER,true]])).getText();}catch(e){const dark=luma.filter(v=>v<128).length;let sample="";for(let y=0;y<25;y++){for(let x=0;x<25;x++){sample+=luma[Math.min(canvas.height-1,Math.floor((y+.5)*canvas.height/25))*canvas.width+Math.min(canvas.width-1,Math.floor((x+.5)*canvas.width/25))]<128?"#":".";}sample+="/";}throw Error("Digital decode "+String(format)+" raster="+canvas.width+"x"+canvas.height+" natural="+img.naturalWidth+"x"+img.naturalHeight+" dark="+dark+" of "+luma.length+" pixel_sample="+sample+" decoder="+String(e?.message||e));}};\n'
 +'let qr=0,bar=0;const actual:string[]=[];for(let i=0;i<labels.length;i++){const el=labels[i];const id=rows[i].waybill_no;if(!el.textContent?.includes(id))throw Error("Printed ID missing");for(const scale of [203/96,300/96,4]){const q=decode(el.querySelector("img.qr")!,BarcodeFormat.QR_CODE,scale);if(q!==id||normalizeWarehouseScan(q)!==id)throw Error("QR mismatch "+id);if(label==="4x3"){const c=decode(el.querySelector("img.barcode")!,BarcodeFormat.CODE_128,scale);if(c!==id||normalizeWarehouseScan(c)!==id)throw Error("Code128 mismatch "+id);}}qr++;if(label==="4x3")bar++;actual.push(id);}\n'
 +'let bad=0;for(const x of ["https://example.invalid/path","javascript:alert(1)","A B"]){try{normalizeWarehouseScan(x);}catch{bad++;}}if(bad!==3)throw Error("Malformed scans were not rejected");\n'
 +'(window as any).__WAYID_PRINT_TEST={ok:true,qr,bar,labels:labels.length,actual,pages:document.querySelectorAll(".sheet").length,bad};}\n'
 +'run(new URLSearchParams(location.search).get("layout")==="compact"?"4x3":"4x6",new URLSearchParams(location.search).get("layout")||"full").catch(e=>{(window as any).__WAYID_PRINT_TEST={ok:false,error:String(e?.message||e)};});';
 await fs.writeFile(path.join(dir,"fixture.tsx"),harness);
 await fs.writeFile(path.join(dir,"index.html"),'<!doctype html><meta charset="utf-8"><title>Synthetic Way ID print acceptance</title><body><script type="module" src="./fixture.tsx"></script></body>');
 let executable=process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
 let launchArgs=["--no-sandbox","--disable-dev-shm-usage"];
 if(!executable){try{await fs.access("/usr/bin/chromium");executable="/usr/bin/chromium";}catch{}}
 if(!executable){
  const chromeDir=path.join(dir,"browser-dependency");await fs.mkdir(chromeDir,{recursive:true});
  await fs.writeFile(path.join(chromeDir,"package.json"),'{"private":true}');
  execFileSync("npm",["install","--prefix",chromeDir,"--no-save","--ignore-scripts","--no-audit","--no-fund","@sparticuz/chromium"],{stdio:"inherit",timeout:240000});
  const req=createRequire(path.join(chromeDir,"package.json"));
  const {default:c}=await import(pathToFileURL(req.resolve("@sparticuz/chromium")).href);
  executable=await c.executablePath();launchArgs=[...c.args,...launchArgs];
 }
 const out=path.join(dir,"dist");
 await build({root:dir,configFile:false,base:"./",logLevel:"error",build:{outDir:out,emptyOutDir:true}});
 server=http.createServer(async (req,res)=>{
  try{const url=new URL(req.url||"/","http://127.0.0.1:43931");const target=path.resolve(out,"."+ (url.pathname==="/"?"/index.html":url.pathname));if(!target.startsWith(out+path.sep)){res.writeHead(404).end();return;}const body=await fs.readFile(target);res.setHeader("Content-Type",target.endsWith(".js")?"text/javascript":target.endsWith(".css")?"text/css":"text/html");res.end(body);}catch{res.writeHead(404).end();}
 });
 await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(43931,"127.0.0.1",resolve);});
 browser=await chromium.launch({executablePath:executable,args:launchArgs,headless:true});
 const ctx=await browser.newContext({viewport:{width:1200,height:900},deviceScaleFactor:2});
 await ctx.route("**/*",route=>{const u=new URL(route.request().url());return u.origin==="http://127.0.0.1:43931"||u.protocol==="data:"?route.continue():route.abort();});
 for(const [layout,qr,bar,sheets] of [["full",26,0,26],["compact",8,8,4],["rp",1,0,1]]){
  const p=await ctx.newPage();
  p.on("pageerror",e=>console.error("Fixture error: "+String(e.message).slice(0,300)));await p.goto("http://127.0.0.1:43931/index.html?layout="+layout);
  await p.waitForFunction(()=>Boolean(window.__WAYID_PRINT_TEST),undefined,{timeout:35000});
  const result=await p.evaluate(()=>window.__WAYID_PRINT_TEST);
  assert.equal(result.ok,true,result.error);
  assert.equal(result.qr,qr);assert.equal(result.bar,bar);assert.equal(result.pages,sheets);assert.equal(result.bad,3);
  assert.equal(new Set(result.actual).size,qr);
  const pdf=await p.pdf({preferCSSPageSize:true,printBackground:true});
  assert.ok(pdf.subarray(0,4).toString()==="%PDF"&&pdf.length>10000);
  const pageCount=(pdf.toString("latin1").match(/\/Type\s*\/Page\b/g)||[]).length;
  assert.equal(pageCount,sheets,"Actual PDF sheet count mismatch");
  console.log("PASS actual "+layout+" print template: "+qr+" QR / "+bar+" Code128 decoded, "+pageCount+" PDF sheets, 203/300dpi and high-resolution raster decodes, malformed scan inputs rejected");
  await p.close();
 }
 console.log("WAYID_PRINT_RENDERER_ACCEPTANCE_PASS (synthetic, virtual PDF, no physical hardware)");
}catch(e){console.error("WAYID_PRINT_RENDERER_ACCEPTANCE_FAIL: "+String(e?.message??e).slice(0,1800));process.exitCode=1;}
finally{await browser?.close().catch(()=>{});if(server)await new Promise(resolve=>server.close(resolve));await fs.rm(dir,{force:true,recursive:true});}
