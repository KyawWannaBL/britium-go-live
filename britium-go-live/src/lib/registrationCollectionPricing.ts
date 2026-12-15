import { calculateParcelVolume } from "../pages/merchantRateCalculator";

export const REGISTRATION_VOLUMETRIC_DIVISOR = 5000;

export type RegistrationCollectionInputs = {
  lengthCm?: number|"";
  widthCm?: number|"";
  heightCm?: number|"";
  packageCount?: number|"";
  cbmRateMmk?: number|"";
  usePublishedBase?: boolean;
  royalItemOnly?: boolean;
  collectionOverride?: number|"";
};

export function hasRegistrationCollectionInputs(inputs:RegistrationCollectionInputs) {
  return inputs.royalItemOnly === true || inputs.usePublishedBase === true || Object.values({
    length:inputs.lengthCm, width:inputs.widthCm, height:inputs.heightCm,
    count:inputs.packageCount, rate:inputs.cbmRateMmk, override:inputs.collectionOverride,
  }).some(value=>value!==undefined&&value!=="");
}

export function registrationCollectionPricing(input:RegistrationCollectionInputs) {
  const override=input.collectionOverride;
  if(override!==""&&override!==undefined&&(!Number.isSafeInteger(override)||override<0)) {
    throw new Error("Final amount to collect must be a non-negative whole MMK amount.");
  }
  const dimensions=[input.lengthCm,input.widthCm,input.heightCm];
  const hasDimensions=dimensions.some(value=>value!==undefined&&value!=="");
  const rate=input.cbmRateMmk;
  const quantity=input.packageCount===""||input.packageCount===undefined?1:input.packageCount;
  if(!Number.isSafeInteger(quantity)||quantity<1) throw new Error("Package count must be a positive whole number.");
  const volume=hasDimensions?calculateParcelVolume(...dimensions.map(Number) as [number,number,number],quantity):null;
  if((hasDimensions || quantity !== 1)&&!volume) throw new Error("Enter positive length, width and height in cm, and a whole package count.");
  if(rate!==""&&rate!==undefined&&(!Number.isSafeInteger(rate)||rate<=0||!volume)) {
    throw new Error("CBM pricing needs all dimensions and an approved positive whole-MMK rate per m³.");
  }
  const manual=override===""||override===undefined?null:override;
  const cbmDelivery=rate&&volume?Math.round(rate*volume.total):null;
  if(cbmDelivery!==null&&!Number.isSafeInteger(cbmDelivery)) throw new Error("CBM delivery charge exceeds the supported MMK range.");
  const volumetricWeight=volume ? volume.total*1000000/REGISTRATION_VOLUMETRIC_DIVISOR : null;
  return {manual,cbmDelivery,volume:volume?.total??null,volumetricWeight};
}

export function additionalCbmCharge(approvedCbmDelivery:number,weightDelivery:number) {
  if(!Number.isSafeInteger(weightDelivery)||weightDelivery<0) throw new Error("The tariff quote is missing a valid actual-weight delivery charge.");
  return Math.max(0,approvedCbmDelivery-weightDelivery);
}

const marker=/\n?\[\[BRITIUM_COLLECTION_V1:([^\]]+)\]\]$/;

export function readRegistrationPricingAudit(remarks:string) {
  const match=remarks.match(marker);
  if(!match) return null;
  try {
    const original=JSON.parse(decodeURIComponent(match[1]));
    if(!original||typeof original!=="object"||!original.inputs||typeof original.inputs!=="object") return null;
    return {original,remarks:remarks.slice(0,match.index)};
  }catch{return null;}
}

export function writeRegistrationPricingAudit(remarks:string,metadata:Record<string,unknown>) {
  return [remarks.replace(marker,""),"[[BRITIUM_COLLECTION_V1:"+encodeURIComponent(JSON.stringify(metadata))+"]]"].filter(Boolean).join("\n");
}
