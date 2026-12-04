import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { createServer } from "vite";
import xlsx from "xlsx";

const server = await createServer({ server: { middlewareMode: true, watch: null }, appType: "custom" });
try {
  const { registrationCsv, registrationXlsx, registrationMatrix, REGISTRATION_SHEET } =
    await server.ssrLoadModule("/src/lib/dataEntryRegistrationSpreadsheet.ts");
  const { parseUploadMatrix, buildOsImportPlan, enrichImportRecipients } =
    await server.ssrLoadModule("/src/components/workflow/DataEntryOsBulkImport.tsx");

  const { lookupRegistrationRecipient, normalizeRegistrationPhone } =
    await server.ssrLoadModule("/src/lib/dataEntryRecipientHistory.ts");
  const {filterLocationChoices,regionChoices,townshipChoices,wardsForTownship,findLocationChoice} =
    await server.ssrLoadModule("/src/lib/dataEntryLocationChoices.ts");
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
  const workbook = await registrationXlsx([fixture], { pickupIds:["P1201-BBB"], merchantCodes:["GRS"] });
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
  assert.match(sheet, /<dataValidations count="17">/);
  assert.match(sheet, /sqref="E2:E501"><formula1>RegistrationRegions/);
  assert.match(sheet, /sqref="F2:F501"><formula1>INDIRECT\(IFERROR\("RegistrationRegion"/);
  assert.match(sheet, /sqref="G2:G501"><formula1>INDIRECT\(IFERROR\("RegistrationWard"/);
  assert.match(sheet, /sqref="A2:A501"><formula1>RegistrationPickups/);
  assert.match(sheet, /sqref="K2:K501"><formula1>RegistrationServices/);
  assert.match(sheet, /sqref="L2:L501"><formula1>RegistrationPaymentTypes/);
  assert.match(sheet, /sqref="O2:O501"><formula1>RegistrationTiers/);
  assert.match(sheet, /r="H3"[^>]*><f>IFERROR\(VLOOKUP/);
  assert.match(sheet, /r="U3"[^>]*><f>IF\(/);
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
  console.log("PASS XLSX and CSV round-trip, workbook dropdowns, legacy headers, zero COD, routing safeguards, automatic charges, customer autofill, and 500-row limit");
} finally {
  await server.close();
}
