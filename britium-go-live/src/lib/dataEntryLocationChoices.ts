import { POSTAL_CODE_REGIONS, POSTAL_CODE_ROWS, POSTAL_CODE_TOWNSHIPS } from "./postalCodeData";

export type LocationChoice = { id: number; english: string; myanmar: string; postalCode?: string };
export type TownshipChoice = LocationChoice & { regionId: number };

export const HLAING_THAR_YAR = {
  english: "Hlaing Thar Yar",
  myanmar: "လှိုင်သာယာ",
};

export function isHlaingTharYar(value: string) {
  const name = value.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{M}]+/gu, "");
  return /^hlaingthar?yar?(?:east|west)?(?:township)?$/.test(name)
    || /^လှိုင်သာယာ(?:အရှေ့|အနောက်)?(?:မြို့နယ်)?$/.test(name)
    || name === "hlaingtharyarလှိုင်သာယာ";
}

const hlaingTharYarIds = POSTAL_CODE_TOWNSHIPS.flatMap(([english], id) =>
  isHlaingTharYar(english) ? [id] : []);
const hlaingTharYarId = hlaingTharYarIds[0];

export function registrationTownshipId(id: number) {
  return hlaingTharYarIds.includes(id) ? hlaingTharYarId : id;
}

export const regionChoices: LocationChoice[] = POSTAL_CODE_REGIONS.map(([english,myanmar],id)=>({id,english,myanmar}));
export const townshipChoices: TownshipChoice[] = POSTAL_CODE_TOWNSHIPS.flatMap(([english,myanmar,regionId],id)=>
    english === "-" || registrationTownshipId(id) !== id ? [] :
    [{ id, regionId, ...(id === hlaingTharYarId ? HLAING_THAR_YAR : { english, myanmar }) }]);
const wardsByTownship = new Map<number, LocationChoice[]>();
const wardKeys=new Set<string>();
for (const [id,[townshipId,english,postalCode,myanmar]] of POSTAL_CODE_ROWS.entries()) {
  if (!postalCode || (!english && !myanmar) || english === "-") continue;
  const registrationId = registrationTownshipId(townshipId);
  const key=JSON.stringify([registrationId,english,myanmar,postalCode]);
  if(wardKeys.has(key)) continue;
  wardKeys.add(key);
  const choices = wardsByTownship.get(registrationId) || [];
  choices.push({id,english,myanmar,postalCode});
  wardsByTownship.set(registrationId,choices);
}

export function wardsForTownship(townshipId?: number) {
  return townshipId === undefined ? [] : wardsByTownship.get(registrationTownshipId(townshipId)) ?? [];
}

export function locationChoiceLabel(choice: LocationChoice) {
  return [choice.english,choice.myanmar].filter(Boolean).join(" / ");
}

function searchWords(value: string) {
  return value.normalize("NFC").toLowerCase().replace(/[\u1040-\u1049]/g,digit=>String(digit.charCodeAt(0)-0x1040))
    .replace(/[\u200b-\u200d\ufeff]/g,"").split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean);
}

export function filterLocationChoices<T extends LocationChoice>(choices: readonly T[], query: string) {
  const terms=searchWords(isHlaingTharYar(query) ? HLAING_THAR_YAR.english : query);
  if(!terms.length) return choices;
  const matches: T[]=[];
  const partialMatches: T[]=[];
  for(const choice of choices){
    const words=searchWords(locationChoiceLabel(choice)+" "+(choice.postalCode||""));
    if(terms.every(term=>words.some(word=>word.startsWith(term)))) matches.push(choice);
    else if(terms.every(term=>words.some(word=>word.includes(term)))) partialMatches.push(choice);
  }
  return [...matches,...partialMatches];
}

export function findLocationChoice<T extends LocationChoice>(choices: readonly T[], name: string, postalCode?: string): T | undefined {
  const key=searchWords(isHlaingTharYar(name) ? HLAING_THAR_YAR.english : name).join("");
  const matching=choices.filter(choice=>
    (!postalCode||choice.postalCode===postalCode)&&(!key||
      [choice.english,choice.myanmar,locationChoiceLabel(choice)].some(label=>searchWords(label).join("")===key)));
  return matching.length===1&&(key||postalCode)?matching[0]:undefined;
}
