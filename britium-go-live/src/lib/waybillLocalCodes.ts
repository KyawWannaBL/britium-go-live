import JsBarcode from "jsbarcode";
import { BarcodeFormat, QRCodeWriter } from "@zxing/library";

// Embedded SVGs have no network dependency and remain sharp in PDF and on paper.
const cache = new Map<string, string>();
function memo(key: string, create: () => string) {
  const found=cache.get(key);
  if(found) return found;
  const result=create();
  if(cache.size>=1200) cache.delete(cache.keys().next().value!);
  cache.set(key,result);
  return result;
}
function data(svg: string) { return "data:image/svg+xml;charset=utf-8,"+encodeURIComponent(svg); }
export function localBarcodeUrl(value: string) {
  return memo("bar:"+value,()=>{
    const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");
    JsBarcode(svg,value,{format:"CODE128",displayValue:false,width:2,height:70,margin:20,background:"#ffffff",lineColor:"#000000"});
    svg.removeAttribute("xmlns");
    return data(new XMLSerializer().serializeToString(svg));
  });
}
export function localQrUrl(value: string) {
  return memo("qr:"+value,()=>{
    // Render one vector unit per QR module, including the encoder quiet zone.
    // Never tile a pre-scaled pixel matrix: fractional label scaling can open
    // antialiased seams inside finder patterns and defeat warehouse scanners.
    const matrix=new QRCodeWriter().encode(value,BarcodeFormat.QR_CODE,0,0,new Map());
    const width=matrix.getWidth(),height=matrix.getHeight();
    let path="";
    for(let y=0;y<height;y++){
      let x=0;
      while(x<width){
        if(!matrix.get(x,y)){x++;continue;}
        const start=x;
        while(x<width&&matrix.get(x,y))x++;
        const run=x-start;
        path+="M"+start+" "+y+"h"+run+"v1h-"+run+"z";
      }
    }
    return data('<svg xmlns="http://www.w3.org/2000/svg" width="132" height="132" viewBox="0 0 '+width+' '+height+'" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="white"/><path d="'+path+'" fill="black"/></svg>');
  });
}
export async function prepareWaybillCodes(ids: string[]) {
  for(let i=0;i<ids.length;i++){
    localBarcodeUrl(ids[i]); localQrUrl(ids[i]);
    if(i%10===9) await new Promise<void>(resolve=>setTimeout(resolve,0));
  }
}
