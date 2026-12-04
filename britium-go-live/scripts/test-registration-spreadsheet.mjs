import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { createServer } from "vite";
import xlsx from "xlsx";

const server = await createServer({ server: { middlewareMode: true, watch: null }, appType: "custom" });
try {
  const { registrationCsv, registrationXlsx, registrationMatrix, registrationMasterDataWorkbook, REGISTRATION_SHEET } =
    await server.ssrLoadModule("/src/lib/dataEntryRegistrationSpreadsheet.ts");
  const { parseUploadMatrix, buildOsImportPlan, enrichImportRecipients, validateRegistrationIdentities } =
    await server.ssrLoadModule("/src/components/workflow/DataEntryOsBulkImport.tsx");

  const { lookupRegistrationRecipient, normalizeRegistrationPhone } =
    await server.ssrLoadModule("/src/lib/dataEntryRecipientHistory.ts");
  const {filterLocationChoices,regionChoices,townshipChoices,wardsForTownship,findLocationChoice} =
    await server.ssrLoadModule("/src/lib/dataEntryLocationChoices.ts");
  const { masterDataWorkbook } = await server.ssrLoadModule("/src/lib/masterDataWorkbook.ts");
  const reference = registrationMasterDataWorkbook(xlsx, [{ code: "GSK", name: "=Named Merchant" }]);
  const referenceFile = xlsx.read(xlsx.write(reference, { bookType: "xlsx", type: "buffer" }));
  const merchant = referenceFile.Sheets.Merchants.B2;
  assert.equal(merchant.v, "=Named Merchant");
  assert.equal(merchant.f, undefined);
  const wardRows = xlsx.utils.sheet_to_json(referenceFile.Sheets["Wards and Postal Codes"], { header: 1 });
  assert.equal(wardRows.length - 1, townshipChoices.reduce((count, town) => count + wardsForTownship(town.id).length, 0));
  assert.ok(wardRows.slice(1).every(row => typeof row[6] === "string"));
  assert.equal(xlsx.utils.sheet_to_json(referenceFile.Sheets.Townships).length, townshipChoices.length);
  assert.equal(xlsx.utils.sheet_to_json(referenceFile.Sheets["Regions and States"]).length, regionChoices.length);
  assert.deepEqual(referenceFile.SheetNames.slice(4),
    ["Dropdown Options", "Highway Handoff Stations", "Registration Columns", "ID Rules"]);

  const center = masterDataWorkbook(xlsx, {
    tabs: [{ dataset_key: "a", display_name_en: "Master/Records" }, { dataset_key: "b", display_name_en: "master:records" }],
    records_by_dataset: { a: [{ record_key: "001", payload: { name: "အင်းစိန်" } }], b: [] },
    options: { service: ["STANDARD", "EXPRESS"] },
  });
  assert.deepEqual(center.SheetNames, ["Master Records", "master records 2", "Dropdown Options"]);
  assert.equal(center.Sheets["Master Records"].A2.v, "001");
  assert.deepEqual(xlsx.utils.sheet_to_json(center.Sheets["Dropdown Options"]), [
    { List: "service", Value: "STANDARD" }, { List: "service", Value: "EXPRESS" },
  ]);
  const legacyRows = [
    { entity_type: "TOWNSHIP", entity_code: "001", data: { postcode: "0012345" } },
    { entity_type: "MERCHANT", entity_code: "GSK", data: { name: "GSK Store" } },
  ];
  const legacyCenter = masterDataWorkbook(xlsx, {
    tabs: [{ dataset_key: "entity_1" }, { dataset_key: "entity_2" }],
    records_by_dataset: { entity_1: legacyRows },
    rows: legacyRows,
  });
  assert.deepEqual(legacyCenter.SheetNames, ["TOWNSHIP", "MERCHANT"]);
  assert.equal(legacyCenter.Sheets.TOWNSHIP.C2.v, "0012345");

  const [yangon]=filterLocationChoices(regionChoices,"Yan");
  assert.equal(yangon.english,"Yangon Region");
  assert.equal(filterLocationChoices(regionChoices,"ရန်")[0].id,yangon.id);
  const yangonTowns=townshipChoices.filter(town=>town.regionId===yangon.id);
  const [insein]=filterLocationChoices(yangonTowns,"Ins");
  assert.equal(insein.english,"Insein Township");
  assert.equal(filterLocationChoices(yangonTowns,"အင်းစိန်")[0].id,insein.id);
  assert.equal(findLocationChoice(yangonTowns,insein.myanmar).id,insein.id);
  assert.equal(filterLocationChoices(yangonTowns,"Amarapura").length,0);
  const wards=wardsForTownship(insein.id);
  assert.ok(wards.length>0);
  assert.equal(filterLocationChoices(wards,wards[0].postalCode)[0].postalCode,wards[0].postalCode);
  assert.equal(filterLocationChoices(wards,"ZZZ-no-location").length,0);
  const {default:Combobox}=await server.ssrLoadModule("/src/components/workflow/RegistrationLocationCombobox.tsx");
  const previousDocument=globalThis.document;
  globalThis.document={getElementById:()=>null};
  try{
    let picked;
    let view;
    const props={label:"Region",placeholder:"Search",inputClass:"",options:regionChoices,onSelect:choice=>{picked=choice;}};
    act(()=>{view=TestRenderer.create(React.createElement(Combobox,props));});
    const input=()=>view.root.findByProps({role:"combobox"});
    act(()=>input().props.onFocus({target:{value:"",select(){}}}));
    act(()=>input().props.onChange({target:{value:"ရန်"}}));
    const dropdown=view.root.findByProps({role:"listbox"});
    assert.equal(dropdown.findAllByProps({role:"option"}).length,1);
    act(()=>dropdown.findByProps({role:"option"}).props.onClick());
    assert.equal(picked.id,yangon.id);
    assert.equal(input().props["aria-expanded"],false);
    act(()=>input().props.onFocus({target:{value:"",select(){}}}));
    act(()=>input().props.onChange({target:{value:"Yan"}}));
    act(()=>input().props.onKeyDown({key:"ArrowDown",preventDefault(){}}));
    act(()=>input().props.onKeyDown({key:"Enter",preventDefault(){}}));
    assert.equal(picked.id,yangon.id);
    act(()=>view.unmount());
  }finally{
    globalThis.document=previousDocument;
  }
  const fixture = {
    wayId: "P1201-BBB-001",
    sourceWayId: "D1201-GRS-108",
    merchantName: "GRS",
    recipientName: "မောင်မောင်",
    recipientPhone: "+959123456789",
    city: "Yangon Region",
    townshipProvider: "Insein Township",
    actualWeight: 1.25,
    deliveryAddress: 'အင်းစိန်, "အိမ်"\nလမ်း ၁',
    serviceType: "NEXT_DAY",
    paymentType: "EXACT_COLLECTION_AMOUNT",
    exactCollection: 0,
    merchantTier: "COMMITMENT",
    cbmSurcharge: 123,
    otherSurcharge: 45,
    serviceProvider: "BRITIUM",
    remarks: "=review",
  };
  const readMatrix = (input, csv) => {
    const workbook = xlsx.read(input, { type: "array", raw: csv, codepage: 65001 });
    return xlsx.utils.sheet_to_json(workbook.Sheets[REGISTRATION_SHEET] ?? workbook.Sheets[workbook.SheetNames[0]], {
      header: 1, raw: false, defval: "",
    });
  };
  const workbook = await registrationXlsx([fixture], {
    pickups:[{id:"P1201-GRS-001",code:"GRS",name:"GRS Express",date:"2026-12-01",floor:3}],
  });
  const csv = registrationCsv([fixture]);
  assert.equal(csv.includes("'=review"), true);
  for (const [matrix, isCsv] of [
    [readMatrix(workbook, false), false],
    [readMatrix(new TextEncoder().encode(csv), true), true],
  ]) {
    const { rows: [row], missingHeaders, missingBulkRoutingHeaders } = parseUploadMatrix(matrix, isCsv);
    assert.deepEqual(missingHeaders, []);
    assert.deepEqual(missingBulkRoutingHeaders, []);
    for (const key of Object.keys(fixture)) assert.equal(row[key], fixture[key], key);
  }

  const archive = xlsx.CFB.read(new Uint8Array(workbook), { type: "array" });
  const sheet = new TextDecoder().decode(xlsx.CFB.find(archive, "/xl/worksheets/sheet1.xml").content);
  assert.match(sheet, /<dataValidations count="20">/);
  const stored = xlsx.read(workbook,{type:"array",cellFormula:true});
  const upload=stored.Sheets[REGISTRATION_SHEET];
  assert.match(upload.D3.f,/VLOOKUP\(C3/);
  assert.match(upload.E3.f,/VLOOKUP\(B3&"\|"&D3/);
  assert.equal(upload.F3?.f,undefined);
  assert.match(upload.AB3.f,/COUNTIF\(\$E\$2:E3,E3\)/);
  assert.match(upload.M3.f,/COUNTIF.*VLOOKUP/);
  assert.match(sheet,/sqref="M2:M501"><formula1>IFERROR\(OFFSET/);
  assert.match(upload.Q3.f,/VLOOKUP/);
  assert.equal(stored.Sheets["Pickup & Merchants"].H2.v,3);
  assert.match(sheet,/sqref="B2:B501"><formula1>RegistrationDates/);
  assert.match(sheet,/sqref="C2:C501"><formula1>INDIRECT/);
  assert.match(sheet,/sqref="D2:D501"><formula1>RegistrationMerchantIds/);
  assert.match(sheet,/sqref="E2:E501"><formula1>INDIRECT/);
  assert.match(sheet,/sqref="J2:J501"><formula1>RegistrationRegions/);
  assert.match(sheet,/sqref="R2:R501"><formula1>RegistrationServices/);
  assert.match(sheet,/sqref="S2:S501"><formula1>RegistrationTiers/);
  assert.match(sheet,/sqref="T2:T501"><formula1>RegistrationPaymentTypes/);
  assert.throws(() => parseUploadMatrix(readMatrix(new TextEncoder().encode(registrationCsv([])), true), true), /template is empty/);
  assert.equal(parseUploadMatrix(registrationMatrix(Array(500).fill(fixture))).rows.length, 500);
  assert.throws(() => parseUploadMatrix(registrationMatrix(Array(501).fill(fixture))), /no more than 500/);
  assert.throws(() => parseUploadMatrix(registrationMatrix([{ ...fixture, exactCollection: "bad" }])), /whole MMK/);

  const legacyHeaders = [
    "Way ID / Pickup ID", "Merchant Name / Merchant ID", "Receiver Name", "Receiver Phone", "City / Region",
    "Township / Service Provider", "Actual Weight", "Receiver Address", "Service Type",
    "Payment Type", "Item Price", "OS Set Price", "Merchant Tier",
  ];
  const legacy = parseUploadMatrix([legacyHeaders, [
    "P1201-BBB-001", "GRS", "Example", "09123456789", "Yangon Region", "Insein Township", 2,
    "Example address", "STANDARD", "EXACT_COLLECTION_AMOUNT", 0, 0, "STANDARD",
  ]]);
  assert.equal(legacy.rows[0].recipientPhone, "09123456789");
  assert.equal(legacy.rows[0].itemPrice, 0);
  assert.deepEqual(legacy.missingHeaders, []);

  const pickup = { pickup_id: "P1201-BBB", merchant_id: "BBB", expected_parcels: 4 };
  const plan = buildOsImportPlan(legacy.rows, [pickup]);
  assert.equal(plan.batches[0].rows[0].targetSequence, 1);
  assert.match(buildOsImportPlan(legacy.rows, [pickup], { "P1201-BBB": 1 }).issues[0], /earlier upload/);
  assert.match(buildOsImportPlan([{ ...legacy.rows[0], wayId: "P1201-BBB-99999999999" }], [pickup]).issues[0], /outside the authorized/);
  assert.equal(normalizeRegistrationPhone("+၉၅ ၉ ၁၂၃၄၅၆၇၈၉"), "09123456789");
  const calls=[];
  const matches=await lookupRegistrationRecipient(async(name,args)=>{
    assert.equal(name,"be_data_entry_phone_history_v81");
    calls.push(args.p_phone);
    return {error:null,data:args.p_phone==="959123456789"?[{
      recipient_name:"Saved recipient",recipient_address:"Insein Township, Yangon",township:"Insein Township",
    }]:[]};
  },"+95 9 123456789");
  assert.deepEqual(calls,["09123456789","959123456789"]);
  const phoneOnly=parseUploadMatrix(registrationMatrix([
    {...fixture,recipientName:"",deliveryAddress:"",townshipProvider:"",city:""},
    {...fixture,recipientPhone:"09123456789",recipientName:"Operator name",deliveryAddress:""},
  ])).rows;
  let lookups=0;
  const found=await enrichImportRecipients(phoneOnly,async()=>{lookups++;return matches;});
  assert.equal(lookups,1);
  assert.equal(found.rows[0].recipientName,"Saved recipient");
  assert.equal(found.rows[0].deliveryAddress,"Insein Township, Yangon");
  assert.equal(found.rows[1].recipientName,"Operator name");
  const failed=await enrichImportRecipients(phoneOnly,async()=>{throw new Error("network");});
  assert.equal(failed.failures,2);
  assert.equal(failed.rows[0].recipientName,"");
  const { dataEntryHandoffStationCharge } = await server.ssrLoadModule("/src/lib/dataEntryServiceProviderRouting.ts");
  const screen=ts.createSourceFile("DataEntryFinancialV2Page.tsx",readFileSync(
    new URL("../src/pages/DataEntryFinancialV2Page.tsx",import.meta.url),"utf8"),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
  const rateFunction=screen.statements.find(node=>ts.isFunctionDeclaration(node)&&node.name?.text==="automaticDeliveryCharge");
  const rateSource=ts.transpileModule(rateFunction.getText(screen),{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
  const rateFor=route=>Function("routeForRow","dataEntryHandoffStationCharge","isExact","tariffRate",
    rateSource+";return automaticDeliveryCharge;")(()=>route,dataEntryHandoffStationCharge,type=>type==="EXACT_COLLECTION_AMOUNT",
      (option,tier)=>tier==="STANDARD"?option.standard:option.special);
  const providerRate=rateFor({providerCode:"DK DELIVERY",option:{standard:6000,special:5500}});
  const chargeRow={amount_entry_type:"ITEM_PRICE_PLUS_DECLARED_DELIVERY",delivery_charges:"",customer_tier:"ROYAL"};
  assert.equal(providerRate(chargeRow,[]),5500);
  assert.equal(providerRate({...chargeRow,delivery_charges:0},[]),null);
  assert.equal(providerRate({...chargeRow,amount_entry_type:"EXACT_COLLECTION_AMOUNT"},[]),null);
  const stationRate=rateFor({stationRequired:true});
  assert.equal(stationRate({...chargeRow,handoffStationCode:"AUNG_MINGALAR"},[]),3000);
  assert.equal(stationRate({...chargeRow,handoffStationCode:"DAGON_AYAR_THIRI"},[]),4000);
  assert.equal(stationRate({...chargeRow,handoffStationCode:"OTHER",amount_entry_type:"EXACT_COLLECTION_AMOUNT"},[]),4000);
  assert.equal(stationRate({...chargeRow,handoffStationCode:"OTHER",delivery_charges:4500},[]),null);
  const datedPickup = {pickup_id:"P1201-GRS-001",merchant_id:"GRS",merchant_name:"GRS Express",pickup_date:"2026-12-01",expected_parcels:8};
  const pending=parseUploadMatrix(registrationMatrix([{...fixture,wayId:"",pickupDate:"2026-12-01",merchantName:"GRS Express",merchantId:"GRS"}])).rows;
  assert.equal(buildOsImportPlan(pending,[datedPickup],{"P1201-GRS-001":3}).batches[0].rows[0].targetSequence,4);
  assert.match(buildOsImportPlan(pending,[datedPickup,{...datedPickup,pickup_id:"P1201-GRS-002"}]).issues[0],/More than one/);
  assert.match(buildOsImportPlan([{...pending[0],pickupDate:"2026-12-02",requestedPickupId:datedPickup.pickup_id}],[datedPickup]).issues[0],/Pickup date does not match/);
  assert.match(buildOsImportPlan([{...pending[0],wayId:datedPickup.pickup_id+"-004",requestedPickupId:"other"}],[datedPickup]).issues[0],/different pickups/);
  assert.equal(parseUploadMatrix(registrationMatrix([fixture,{serial:2}])).rows.length,1);
  const master=[{code:"GRS",name:"GRS Express"},{code:"PRE",name:"Premier"}];
  const verified=validateRegistrationIdentities([{...pending[0],sourceWayId:"D1201-GRS-0004"}],master);
  assert.equal(verified[0].merchantName,"GRS Express");
  assert.equal(verified[0].merchantId,"GRS");
  assert.throws(()=>validateRegistrationIdentities([{...pending[0],merchantName:"GRS-Express"}],master),/do not match/);
  assert.throws(()=>validateRegistrationIdentities([{...pending[0],merchantName:"BBB",merchantId:"BBB"}],master),/approved master/);
  assert.throws(()=>validateRegistrationIdentities([{...pending[0],requestedPickupId:"P1399-GRS-001"}],master),/Pickup ID must/);
  assert.throws(()=>validateRegistrationIdentities([{...pending[0],officialWayId:"P1201-GRS-001-004"}],master),/Delivery Way ID must/);
  assert.throws(()=>validateRegistrationIdentities([{...pending[0],sourceWayId:"D1201-PRE-004"}],master),/original merchant/);
  assert.throws(()=>parseUploadMatrix(registrationMatrix([{...fixture,pickupDate:"2026-12-01",city:"Yangon Region",townshipProvider:"Nyawm Broken Town"}])),/approved region/);
  assert.throws(()=>parseUploadMatrix(registrationMatrix([{...fixture,city:"Unlisted Region"}])),/approved location master/);
  assert.throws(()=>parseUploadMatrix(registrationMatrix([{...fixture,ward:"Unknown Ward",postalCode:"9999999"}])),/Ward and Postal Code/);
  console.log("PASS XLSX and CSV round-trip, workbook dropdowns, legacy headers, zero COD, routing safeguards, automatic charges, customer autofill, and 500-row limit");
} finally {
  await server.close();
}
