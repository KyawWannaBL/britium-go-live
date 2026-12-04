import { originalMerchantReference } from "./consolidatedBulkV115";
import { normalizeDeliveryWayId } from "./wayId";

const pickupPattern = /^P(\d{4})-([A-Z][A-Z0-9]{1,4})-(\d{3})$/;
const slotPattern = /^(P\d{4}-[A-Z][A-Z0-9]{1,4}-\d{3})-(\d{3,4})$/;
const merchantPattern = /^[A-Z][A-Z0-9]{1,4}$/;

export function registrationMerchantCode(value: string) {
  const code=value.trim().toUpperCase();
  return merchantPattern.test(code)&&originalMerchantReference(code)?code:"";
}

export function registrationMerchantNameKey(value: string) {
  return value.trim().normalize("NFC").replace(/\s+/g," ").toLowerCase();
}

function validDateCode(value:string) {
  const month=Number(value.slice(0,2));
  const day=Number(value.slice(2));
  return month>=1&&month<=12&&day>=1&&day<=new Date(Date.UTC(2024,month,0)).getUTCDate();
}

export function registrationPickupId(value: string) {
  const match=value.match(pickupPattern);
  return match&&validDateCode(match[1])&&Number(match[3])>0?{id:match[0],day:match[1],code:match[2]}:null;
}

export function registrationParcelSlot(value: string) {
  const match=value.match(slotPattern);
  return match&&registrationPickupId(match[1])&&Number(match[2])>0
    ?{pickupId:match[1],sequence:Number(match[2])}:null;
}

export function registrationOfficialWayId(value: string) {
  const id=normalizeDeliveryWayId(value);
  if(id!==value) return null;
  const match=id.match(/^D(\d{4})-([A-Z][A-Z0-9]{1,4})-(\d{3,4})$/);
  return match&&validDateCode(match[1])&&Number(match[3])>0
    ?{id,day:match[1],code:match[2]}:null;
}
