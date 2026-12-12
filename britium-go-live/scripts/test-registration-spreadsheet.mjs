import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { createServer } from "vite";
import xlsx from "xlsx";

const server = await createServer({ server: { middlewareMode: true, watch: null }, appType: "custom" });
try {
  const { alignedRegistrationSheet, writeAlignedRegistrationXlsx, registrationCsv, registrationXlsx,
    registrationMatrix, registrationMasterDataWorkbook, REGISTRATION_SHEET } =
    await server.ssrLoadModule("/src/lib/dataEntryRegistrationSpreadsheet.ts");
  const { parseUploadMatrix, buildOsImportPlan, enrichImportRecipients, validateRegistrationIdentities, selectRegistrationUploadSheet } =
    await server.ssrLoadModule("/src/components/workflow/DataEntryOsBulkImport.tsx");

  const { lookupRegistrationRecipient, normalizeRegistrationPhone, parseRegistrationPhones, primaryRegistrationPhone } =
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
  const { POSTAL_CODE_TOWNSHIPS, POSTAL_CODE_ROWS } = await server.ssrLoadModule("/src/lib/postalCodeData.ts");
  const { resolvePostalCode, searchMasterLocations } = await server.ssrLoadModule("/src/lib/postalCodeResolver.ts");
  const hlaingOptions = filterLocationChoices(yangonTowns, "Hlaing Thar Yar");
  assert.deepEqual(hlaingOptions.map(town => town.english), ["Hlaing Thar Yar"]);
  const hlaing = hlaingOptions[0];
  const legacyTownships = POSTAL_CODE_TOWNSHIPS.flatMap(([name], id) => /^Hlaingtharya/i.test(name) ? [id] : []);
  assert.equal(legacyTownships.length, 2);
  for (const legacyId of legacyTownships) {
    const [oldName] = POSTAL_CODE_TOWNSHIPS[legacyId];
    const [,ward,postcode] = POSTAL_CODE_ROWS.find(([id,english,code]) => id === legacyId && english !== "-" && code);
    assert.equal(findLocationChoice(yangonTowns, oldName).id, hlaing.id);
    assert.ok(wardsForTownship(hlaing.id).some(choice => choice.postalCode === postcode));
    assert.equal(resolvePostalCode("", hlaing.english, {ward, postalCode:postcode}).township, hlaing.english);
    assert.equal(searchMasterLocations(oldName)[0].township, hlaing.english);
  }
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
  const handoffOptions={
    providers:[{code:"ROYAL EXPRESS",label:"Royal Express"}],
    sites:[{code:"SITE_1",label:"Verified Site"}],
    branches:[{code:"MDY",label:"Mandalay"}],
  };
  const workbook = await registrationXlsx([fixture], {
    weightTariffs:[{township:"Insein",zone:"Yangon",tier:"STANDARD",base:4000,included:3,extra:500}],
    previewTariffHolds:[{region:"Yangon Region",township:"Insein Township",provider:"BRITIUM",tier:"COMMITMENT"}],
    defaultPickupDate:"2026-12-05",
    allocatedWays:[{pickupId:"P1201-GRS-001",sequence:4,wayId:"D1201-GRS-0004"}],
    merchants:[{code:"GRS",name:"GRS"},{code:"ABC",name:"Another shop"}],
    streets:[{region:"Yangon Region",township:"Insein Township",ward:wards[0].english||wards[0].myanmar,name:"Test Street"}],
    handoffOptions,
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

  const contacts={...fixture,recipientPhone:"09 123 456 789 / +95 9 876 543 210"};
  const contactsXlsx=await registrationXlsx([contacts]);
  for(const [matrix,csv] of [[readMatrix(contactsXlsx,false),false],[readMatrix(new TextEncoder().encode(registrationCsv([contacts])),true),true]]){
    assert.equal(parseUploadMatrix(matrix,csv).rows[0].recipientPhone,"09123456789, +959876543210");
  }
  assert.equal(primaryRegistrationPhone(contacts.recipientPhone),"09123456789");
  assert.deepEqual(parseRegistrationPhones("၀၉၁၂၃၄၅၆၇၈၉၊ +၉၅၉၁၂၃၄၅၆၇၈၉").numbers,["09123456789"]);
  assert.throws(()=>parseUploadMatrix(registrationMatrix([{...fixture,recipientPhone:"09123456789, 09876543210, 09212345678"}])),/up to two/);
  assert.throws(()=>parseUploadMatrix(registrationMatrix([{...fixture,recipientPhone:"09123456789, unknown"}])),/complete number/);

  const archive = xlsx.CFB.read(new Uint8Array(workbook), { type: "array" });
  const sheet = new TextDecoder().decode(xlsx.CFB.find(archive, "/xl/worksheets/sheet1.xml").content);
  assert.match(sheet, /<dataValidations count="30">/);
  const stored = xlsx.read(workbook,{type:"array",cellFormula:true});
  const upload=stored.Sheets[REGISTRATION_SHEET];
  const templateRows=xlsx.utils.sheet_to_json(upload,{header:1,defval:""});
  assert.equal(templateRows[0].length,59);
  assert.equal(templateRows[0][47],"Registration Saved Time");
  assert.equal(templateRows[0][58],"Finance Status");
  assert.equal(parseUploadMatrix(templateRows).rows.length,1);
  const windowsTemplate = [templateRows[0].map(value=>String(value).replaceAll("\n","\r\n")),...templateRows.slice(1)];
  assert.equal(parseUploadMatrix(windowsTemplate).rows.length,1);
  const townshipIndex = windowsTemplate[0].findIndex(value=>value.includes("(Township / Service Provider)"));
  const invalidWindowsTemplate = [windowsTemplate[0], [...windowsTemplate[1]]];
  invalidWindowsTemplate[1][townshipIndex] = "Royal Express";
  assert.throws(()=>parseUploadMatrix(invalidWindowsTemplate),/Township does not match/);

  const reviewedRows=registrationMatrix([fixture]);
  const saved=xlsx.utils.book_new();
  xlsx.utils.book_append_sheet(saved,alignedRegistrationSheet(xlsx,reviewedRows,[[null,1]]),"Aligned Registration");
  const savedFile=writeAlignedRegistrationXlsx(xlsx,saved);
  const savedSheet=xlsx.read(savedFile,{type:"array"}).Sheets["Aligned Registration"];
  const savedMatrix=xlsx.utils.sheet_to_json(savedSheet,{header:1,defval:""});
  assert.deepEqual(savedMatrix[0],templateRows[0]);
  assert.throws(()=>parseUploadMatrix(savedMatrix),/saved registration report/);
  const covered = xlsx.utils.book_new();
  xlsx.utils.book_append_sheet(covered,xlsx.utils.aoa_to_sheet([["Workbook instructions"]]),"Read Me");
  xlsx.utils.book_append_sheet(covered,savedSheet,"Aligned Registration");
  assert.equal(selectRegistrationUploadSheet(covered,xlsx),"Aligned Registration");
  const mixedMatrix = [savedMatrix[0],savedMatrix[1],
    [...reviewedRows[1],...Array(12).fill("")]];
  const mixed = parseUploadMatrix(mixedMatrix);
  assert.deepEqual(mixed.skippedSavedReportRows,[2]);
  assert.deepEqual(mixed.rows.map(row=>row.sourceRowNumber),[3]);
  assert.throws(()=>parseUploadMatrix([savedMatrix[0],savedMatrix[1],[]]),/saved registration report/);

  const importerSource=readFileSync("src/components/workflow/DataEntryOsBulkImport.tsx","utf8");
  const downloadSource=importerSource.slice(importerSource.indexOf("  async function downloadXlsxTemplate("),importerSource.indexOf("  async function recoverPickupDrafts("));
  const downloadTemplate=(downloadRegistrationXlsxTemplate,state)=>new Function("setFileBusy","setMessage","setSavedReportRejected","downloadRegistrationXlsxTemplate",
    "loadMerchants","eligiblePickups","sequenceFloorByPickup","defaultPickupDate","tariffs",ts.transpile(downloadSource)+";return downloadXlsxTemplate;")(
    value=>{state.busy=value;},value=>{state.message=value;},value=>{state.reportRejected=value;},downloadRegistrationXlsxTemplate,
    ()=>[],[],{},"",[],);
  const recovered={reportRejected:true};
  await downloadTemplate(async()=>"Type the street name manually.",recovered)();
  assert.equal(recovered.reportRejected,false);
  assert.equal(recovered.busy,false);
  assert.match(recovered.message,/Template download started.*Choose Excel File.*Type the street name manually/);
  const failedDownload={reportRejected:true};
  await downloadTemplate(async()=>{throw new Error("Download failed");},failedDownload)();
  assert.equal(failedDownload.reportRejected,true);
  assert.equal(failedDownload.message,"Download failed");

  const saves=xlsx.CFB.read(new Uint8Array(savedFile),{type:"array"});
  const layout=(archive)=>new TextDecoder().decode(xlsx.CFB.find(archive,"/xl/worksheets/sheet1.xml").content);
  assert.equal(layout(saves).match(/<cols>[\s\S]*?<\/cols>/)[0],sheet.match(/<cols>[\s\S]*?<\/cols>/)[0]);
  for (const xml of [sheet,layout(saves)]) {
    assert.match(xml,/<pane ySplit="1" topLeftCell="A2"/);
    assert.match(xml,/<row r="1" ht="40" customHeight="1">/);
    assert.equal(xml.match(/<row r="1"[^>]*>(.*?)<\/row>/s)[1].match(/<c\b[^>]* s="\d+"/g).length,59);
  }
  const formulaColumns="A B C D E G H I P T U W AF AG AH AJ AK AM AO AT AU".split(" ");
  for(let row=3;row<=501;row++) {
    for(const col of formulaColumns) assert.ok(upload[col+row]?.f,col+row+" must calculate");
    for(const col of ["F","K","L","AA","AV","BG"]) assert.equal(upload[col+row]?.f,undefined);
  }
  assert.match(upload.G3.f,/VLOOKUP\(F3/);
  assert.match(upload.H3.f,/VLOOKUP\(TEXT\(E3,"yyyy-mm-dd"\)&"\|"&G3/);
  assert.match(upload.I3.f,/VLOOKUP\(AU3&"\|"&G3/);
  assert.match(upload.H3.f,/No authorized pickup/);
  assert.match(upload.I3.f,/Assigned on save/);
  assert.match(upload.AM3.f,/PROGRESSIVE.*AH3/);
  assert.ok(Object.values(stored.Sheets.Locations).some(cell=>cell?.v==="CONFLICT"));
  assert.match(upload.AK3.f,/CONFLICT/);
  assert.match(upload.AO1.v,/အမှန်တစ်ကယ်ကျသင့်ငွေ/);
  assert.match(upload.AO3.f,/AK3.*AM3/);
  assert.ok(Object.values(stored.Sheets.Locations).some(cell=>cell?.v===4000));
  const {isRegistrationCollectionPreviewFormula}=await server.ssrLoadModule("/src/lib/dataEntryRegistrationSpreadsheet.ts");
  assert.equal(isRegistrationCollectionPreviewFormula(upload.AO3.f),true);
  assert.equal(isRegistrationCollectionPreviewFormula("A1+B1"),true);
  assert.equal(parseUploadMatrix(registrationMatrix([{...fixture,pickupId:"No authorized pickup",officialWayId:"Assigned on save"}])).rows[0].requestedPickupId,undefined);
  assert.equal(stored.Sheets["Pickup & Merchants"].Q2.v,"D1201-GRS-0004");
  assert.match(upload.AU3.f,/COUNTIF\(\$H\$2:H3,H3\)/);
  assert.match(upload.P3.f,/COUNTIF.*VLOOKUP/);
  assert.match(sheet,/sqref="P2:P501"><formula1>IFERROR\(OFFSET/);
  assert.match(upload.W3.f,/VLOOKUP/);
  assert.equal(stored.Sheets["Pickup & Merchants"].H2.v,3);
  assert.match(upload.B3.f,/Batch Setup.*YEAR/);
  assert.equal(xlsx.SSF.format("yyyy-mm-dd",stored.Sheets["Batch Setup"].B2.v),"2026-12-05");
  assert.match(upload.T3.f,/Remarks-/);
  assert.match(upload.U3.f,/VLOOKUP.*Locations/);
  assert.match(upload.AJ3.f,/U3="H.TERMINAL DROP-OFF"/);
  assert.match(upload.W3.f,/RegistrationHighwayRegions/);
  assert.match(sheet,/sqref="Q2:Q501"><formula1>INDIRECT/);
  assert.match(upload.Q1.v,/Street Name/);
  assert.match(upload.R1.v,/House \/ Apartment No/);
  assert.match(upload.T3.f,/VLOOKUP.*Locations!\$Q\$1/);
  const streetRange=stored.Workbook.Names.find(({Name})=>Name==="RegistrationStreet1");
  assert.ok(streetRange);
  assert.ok(stored.Workbook.Names.some(({Name})=>Name==="RegistrationMerchants"));
  assert.ok(Object.values(stored.Sheets.Locations).some(cell=>cell?.v==="Another shop"));
  const {registrationAddress,showRegistrationHighwayOptions,isRegistrationDate}=await server.ssrLoadModule("/src/lib/registrationAddress.ts");
  assert.equal(registrationAddress({houseNumber:"001",streetName:"Test Street",addressRemarks:"Market"},{ward:"Ward 1",township:"Insein",region:"Yangon",postal:"1234567"}),"001, Test Street, Ward 1, Insein, Yangon, 1234567, Remarks- Market");
  assert.equal(registrationAddress({houseNumber:"၁၂",streetName:"လမ်း"},{ward:"No.3 Quarter/အမှတ် (၃) ရပ်ကွက်",township:"South Okkalapa Township / တောင်ဥက္ကလာပမြို့နယ်",region:"Yangon Region / ရန်ကုန်တိုင်းဒေသကြီး",postal:"1109001"}),"၁၂, လမ်း, အမှတ် (၃) ရပ်ကွက်, တောင်ဥက္ကလာပမြို့နယ်, ရန်ကုန်တိုင်းဒေသကြီး, 1109001");
  assert.equal(registrationAddress({},{},"No.3 Quarter/အမှတ် (၃) ရပ်ကွက်, 1109001"),"အမှတ် (၃) ရပ်ကွက်, 1109001");
  assert.equal(registrationAddress({addressRemarks:"New landmark"},{},"Existing address, Remarks- Old"),"Existing address, Remarks- New landmark");
  for(const region of ["Mandalay Region","Naypyitaw Union Territory","Ayeyarwady Region"]) assert.equal(showRegistrationHighwayOptions(region),true);
  assert.equal(showRegistrationHighwayOptions("Yangon"),false);
  assert.equal(isRegistrationDate("2026-02-30"),false);
  assert.match(upload.AF3.f,/VALUE.*1000000/);
  assert.match(upload.AH3.f,/ROUNDUP\(MAX.*AG3/);
  assert.match(sheet,/sqref="AO2:AO501"><formula1>IFERROR/);
  assert.match(sheet,/allowBlank="1"[^>]+sqref="AQ2:AQ501"><formula1>RegistrationHandoffProviders/);
  assert.match(sheet,/sqref="AR2:AR501"><formula1>RegistrationReceivingSites/);
  assert.match(sheet,/sqref="AS2:AS501"><formula1>RegistrationOriginBranches/);
  const {resolveRegistrationHandoff}=await server.ssrLoadModule("/src/lib/registrationHandoff.ts");
  const handoffWorkbook=await registrationXlsx([{...fixture,handoffProvider:"ROYAL EXPRESS",receivingSite:"SITE_1",originBranch:"MDY"}],{handoffOptions});
  const handoffRow=parseUploadMatrix(readMatrix(handoffWorkbook,false)).rows[0];
  assert.deepEqual(handoffRow.registrationHandoff,{provider:"Royal Express (ROYAL EXPRESS)",site:"Verified Site (SITE_1)",branch:"Mandalay (MDY)"});
  assert.deepEqual(resolveRegistrationHandoff(handoffRow.registrationHandoff,handoffOptions),{provider:"ROYAL EXPRESS",site:"SITE_1",branch:"MDY"});
  assert.deepEqual(resolveRegistrationHandoff({site:"SITE_1"},handoffOptions),{site:"SITE_1"});
  assert.deepEqual(resolveRegistrationHandoff({provider:"",site:"",branch:""},handoffOptions),{});
  assert.throws(()=>resolveRegistrationHandoff({provider:"UNKNOWN"},handoffOptions),/active master list/);
  const setupSheet = new TextDecoder().decode(xlsx.CFB.find(archive, "/xl/worksheets/sheet3.xml").content);
  assert.match(setupSheet,/sqref="B2"><formula1>DATE/);

  const pricingRows=registrationMatrix([
    {...fixture,lengthCm:100,widthCm:50,heightCm:40,packageCount:2,cbmRateMmk:20000,collectionOverride:0},
    {...fixture,pickupDate:"2026-12-02",exactCollection:""},
    {pickupDate:"2026-12-01"},
  ]);
  const parsedPricing=parseUploadMatrix(pricingRows,false,"2026-12-01").rows;
  assert.equal(parsedPricing.length,2);
  assert.equal(parsedPricing[0].pickupDate,"2026-12-01");
  assert.equal(parsedPricing[1].pickupDate,"2026-12-02");
  assert.equal(parsedPricing[1].collectionPricing.collectionOverride,"");
  const {registrationCollectionPricing,additionalCbmCharge,readRegistrationPricingAudit,writeRegistrationPricingAudit}=
    await server.ssrLoadModule("/src/lib/registrationCollectionPricing.ts");
  assert.deepEqual(registrationCollectionPricing(parsedPricing[0].collectionPricing),{volume:0.4,cbmDelivery:null,manual:0,volumetricWeight:80});
  assert.equal(additionalCbmCharge(8000,4500),3500);
  assert.equal(additionalCbmCharge(3000,4500),0);
  assert.equal(registrationCollectionPricing({}).manual,null);
  assert.throws(()=>registrationCollectionPricing({cbmRateMmk:10000}),/needs all dimensions/);
  assert.throws(()=>registrationCollectionPricing({packageCount:0}),/positive whole number/);
  assert.throws(()=>registrationCollectionPricing({collectionOverride:-1}),/non-negative/);
  assert.equal(readRegistrationPricingAudit(writeRegistrationPricingAudit("Test",{inputs:{collectionOverride:0}})).original.inputs.collectionOverride,0);
  const {hasRegistrationCollectionInputs}=await server.ssrLoadModule("/src/lib/registrationCollectionPricing.ts");
  const financeSource=readFileSync("src/pages/DataEntryFinancialV2Page.tsx","utf8");
  const prepareCode=financeSource.slice(financeSource.indexOf("function rowWithAutomaticCharge("),financeSource.indexOf("function readyForAutomaticQuote("));
  const prepareQuote=new Function("automaticDeliveryCharge","routeForRow",ts.transpile(prepareCode)+";return rowWithAutomaticCharge;")(
    ()=>null,()=>({stationRequired:false}),
  );
  const blankCharge={delivery_charges:"",amount_entry_type:"DELIVERY_CHARGE_ONLY",service_provider_code:"ROYAL EXPRESS"};
  assert.deepEqual(prepareQuote(blankCharge,[]).collectionPricing,{usePublishedBase:true});
  assert.equal(prepareQuote({...blankCharge,delivery_charges:0},[]).delivery_charges,0);
  assert.equal(prepareQuote({...blankCharge,amount_entry_type:"EXACT_COLLECTION_AMOUNT"},[]).collectionPricing,undefined);

  const quoteCode=financeSource.slice(financeSource.indexOf("  async function resolveRegistrationQuote("),financeSource.indexOf("  async function registrationSavePayload("));
  const rpc={
    async rpc(_name,{p_payload:input}){
      const delivery=12500+input.cbm_surcharge;
      return {data:{ok:true,data:{
        effective_declared_delivery_charge:delivery,registration_volumetric_weight_kg:80,registration_billable_weight_kg:80,
        cod_amount:input.amount_entry_type==="EXACT_COLLECTION_AMOUNT"?input.merchant_stated_total_amount:10000+delivery,
      }}};
    },
  };
  const resolveQuote=new Function(
    "payload","calculateWithTimeoutRetry","supabase","envelope","hasRegistrationCollectionInputs","registrationCollectionPricing","additionalCbmCharge","isExact",
    ts.transpile(quoteCode)+"\nreturn resolveRegistrationQuote;",
  )(row=>row,request=>request(),rpc,response=>response,hasRegistrationCollectionInputs,registrationCollectionPricing,additionalCbmCharge,type=>type==="EXACT_COLLECTION_AMOUNT");
  const priced={weight_kg:20,amount_entry_type:"ITEM_PRICE_PLUS_DECLARED_DELIVERY",cbm_surcharge:123,other_surcharge:0};
  const pricedInputs={...parsedPricing[0].collectionPricing,collectionOverride:""};
  const quote=inputs=>resolveQuote({...priced,collectionPricing:inputs},{});
  assert.equal((await quote(pricedInputs)).result.data.cod_amount,22500);
  assert.equal((await quote({...pricedInputs,cbmRateMmk:5000})).result.data.cod_amount,22500);
  assert.equal((await quote({...pricedInputs,collectionOverride:0})).result.data.cod_amount,0);
  assert.equal((await quote({...pricedInputs,cbmRateMmk:"",collectionOverride:4200})).result.data.cod_amount,4200);
  assert.equal((await quote({...pricedInputs,cbmRateMmk:""})).details.billableWeight,80);
  assert.equal((await quote(pricedInputs)).input.weight_kg,20);
  const savedQuoteCode=financeSource.slice(financeSource.indexOf("  async function registrationSavePayload("),financeSource.indexOf("  async function requestRegistrationQuote("));
  const sent=[];
  const tariffQuote=new Function(
    "payload","calculateWithTimeoutRetry","supabase","envelope","hasRegistrationCollectionInputs","registrationCollectionPricing","isExact",
    ts.transpile(quoteCode)+";return resolveRegistrationQuote;",
  )(row=>({...row,delivery_charges:row.delivery_charges===""?null:row.delivery_charges}),
    request=>request(),{rpc:async(_name,{p_payload:input})=>{
      sent.push(input);
      return {data:{ok:true,data:{registration_published_base_mmk:6000,cod_amount:6500,backend_calculated_delivery_surcharges:500}}};
    }},response=>response,hasRegistrationCollectionInputs,registrationCollectionPricing,type=>type==="EXACT_COLLECTION_AMOUNT");
  const saveQuote=new Function(
    "rowWithAutomaticCharge","tariffOptions","hasRegistrationCollectionInputs","resolveRegistrationQuote","receiverQuoteMismatch","writeRegistrationPricingAudit","isExact",
    ts.transpile(savedQuoteCode)+";return registrationSavePayload;",
  )(prepareQuote,[],hasRegistrationCollectionInputs,tariffQuote,(row,quote)=>{
    assert.equal(row.delivery_charges,6000);
    assert.equal(quote.cod_amount,6500);
    return null;
  },writeRegistrationPricingAudit,type=>type==="EXACT_COLLECTION_AMOUNT");
  const savedAutoCharge=await saveQuote({...blankCharge,remarks:"",weight_kg:4},{});
  assert.equal(sent[0].delivery_charges,null);
  assert.equal(sent[0].collectionPricing.usePublishedBase,true);
  assert.equal(savedAutoCharge.delivery_charges,6000);
  assert.equal(readRegistrationPricingAudit(savedAutoCharge.remarks).original.delivery,"");
  const reviewedQuote = {cod_amount:"6500", delivery_charges:6000, weight_surcharge:500, other:"ignored"};
  const savedReviewed = await saveQuote({...blankCharge,remarks:"",weight_kg:4,
    registrationExists:true,registrationVersion:"2026-12-12T00:00:00Z",calculation:reviewedQuote},{});
  assert.deepEqual(savedReviewed.expected_registration_quote,{cod_amount:6500,delivery_charges:6000,weight_surcharge:500});
  assert.equal(savedReviewed.expected_registration_updated_at,"2026-12-12T00:00:00Z");
  const automaticChargeCode=financeSource.slice(financeSource.indexOf("function automaticDeliveryCharge("),financeSource.indexOf("function rowWithAutomaticCharge("));
  const charge=new Function("routeForRow","isExact","tariffRate",ts.transpile(automaticChargeCode)+";return automaticDeliveryCharge;")(
    ()=>({reason:"EXPLICIT_ROYAL_DAGON",option:{}}),()=>false,()=>5000);
  assert.equal(charge({delivery_charges:6200},[]),null,"calculation preserves the entered delivery charge");
  assert.equal(charge({delivery_charges:""},[]),5000,"a blank amount still uses the tariff");




  assert.match(sheet,/sqref="B2:B501"><formula1>RegistrationPickupYears/);
  assert.match(sheet,/sqref="C2:C501"><formula1>RegistrationPickupMonths/);
  assert.match(sheet,/sqref="D2:D501"><formula1>INDIRECT/);
  assert.match(upload.E3.f,/DAY\(DATE\(B3,C3\+1,0\)\)/);
  assert.equal(parseUploadMatrix(registrationMatrix([{...fixture,pickupDate:"2026-12-01",pickupYear:2028,pickupMonth:2,pickupDay:29}])).rows[0].pickupDate,"2028-02-29");
  assert.throws(()=>parseUploadMatrix(registrationMatrix([{...fixture,pickupYear:2026,pickupMonth:2,pickupDay:29}])),/Pickup Date/);
  assert.throws(()=>parseUploadMatrix(registrationMatrix([{...fixture,pickupYear:2026,pickupMonth:2}])),/year, month and day/);
  assert.match(sheet,/sqref="F2:F501"><formula1>RegistrationMerchants/);
  assert.match(sheet,/sqref="G2:G501"><formula1>RegistrationMerchantIds/);
  assert.match(sheet,/sqref="H2:H501"><formula1>INDIRECT/);
  assert.match(sheet,/sqref="M2:M501"><formula1>RegistrationRegions/);
  assert.match(sheet,/sqref="X2:X501"><formula1>RegistrationServices/);
  assert.match(sheet,/sqref="Y2:Y501"><formula1>RegistrationTiers/);
  assert.match(sheet,/sqref="Z2:Z501"><formula1>RegistrationPaymentTypes/);
  assert.throws(() => parseUploadMatrix(readMatrix(new TextEncoder().encode(registrationCsv([])), true), true), /template is empty/);
  assert.equal(parseUploadMatrix(registrationMatrix(Array(500).fill(fixture))).rows.length, 500);
  assert.throws(() => parseUploadMatrix(registrationMatrix(Array(501).fill(fixture))), /no more than 500/);
  const unusedSlot = {
    pickupDate:"2026-12-01",merchantId:"GRS",merchantName:"GRS Express",pickupId:"No authorized pickup",
    officialWayId:"Assigned on save",handoffStationName:"Select highway bus stop if needed",
    serviceProvider:"BRITIUM",merchantTier:"STANDARD",standardDeliveryCharge:4000,
  };
  const partiallyFilled = parseUploadMatrix(registrationMatrix([
    unusedSlot,fixture,{...unusedSlot,recipientPhone:"09123456789"},
    {...unusedSlot,paymentType:"EXACT_COLLECTION_AMOUNT",collectionOverride:0},...Array(496).fill(unusedSlot),
  ]));
  assert.deepEqual(partiallyFilled.rows.map(row=>row.sourceRowNumber),[3,4,5]);
  assert.equal(partiallyFilled.rows[1].completionStatus,"PARTIAL");
  assert.equal(partiallyFilled.rows[2].exactCollection,0);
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
  let stalledSignal;
  let timeout;
  try {
    const boundedLookup = await Promise.race([
      enrichImportRecipients(phoneOnly, (_phone, signal) => {
        stalledSignal = signal;
        return new Promise(() => {});
      }, 20),
      new Promise((_, reject) => {
        timeout = setTimeout(() => reject(new Error("A stalled optional history lookup blocked the Excel preview")), 1000);
      }),
    ]);
    assert.equal(stalledSignal.aborted, true);
    assert.equal(boundedLookup.failures, 2);
    assert.deepEqual(boundedLookup.rows, phoneOnly);
  } finally {
    clearTimeout(timeout);
  }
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
  const otherPickup = {pickup_id:"P1205-EXA-126",merchant_code:"EXA",pickup_date:"2026-12-05",expected_parcels:122};
  const matchingPickup = {pickup_id:"P1205-EXB-016",merchant_code:"EXB",created_at:"2026-12-04T18:00:00Z",expected_parcels:11};
  const merchantRow = {...pending[0],wayId:"",sourceWayId:"",officialWayId:"",requestedPickupId:"",pickupDate:"2026-12-05",merchantName:"Example Cosmetics",merchantId:"EXB"};
  const wrongTarget = buildOsImportPlan([merchantRow],[otherPickup,matchingPickup],{},otherPickup.pickup_id);
  assert.deepEqual(wrongTarget.batches,[]);
  assert.equal(wrongTarget.previewRows[0].matchedPickupId,"");
  assert.match(wrongTarget.issues[0],/Example Cosmetics does not belong to pickup P1205-EXA-126.*Select P1205-EXB-016/);
  assert.match(buildOsImportPlan([merchantRow],[otherPickup]).issues[0],/No eligible pickup matches Example Cosmetics on 2026-12-05/);
  assert.equal(buildOsImportPlan([merchantRow],[otherPickup,matchingPickup]).previewRows[0].matchedPickupId,matchingPickup.pickup_id);
  const unmatchedRow = {...merchantRow,sourceRowNumber:merchantRow.sourceRowNumber+1,merchantName:"GRS Express",merchantId:"GRS"};
  const mixedResults = buildOsImportPlan([merchantRow,unmatchedRow],[otherPickup,matchingPickup]);
  assert.deepEqual(mixedResults.batches.flatMap(batch=>batch.rows.map(row=>row.sourceRowNumber)),[merchantRow.sourceRowNumber]);
  assert.match(mixedResults.issues[0],/No eligible pickup matches GRS Express on 2026-12-05/);
  const chosenPickup = buildOsImportPlan([{...merchantRow,pickupDate:""}],[otherPickup,matchingPickup],{[matchingPickup.pickup_id]:3},matchingPickup.pickup_id);
  assert.equal(chosenPickup.batches[0].rows[0].targetSequence,4);
  assert.match(buildOsImportPlan([{...merchantRow,wayId:matchingPickup.pickup_id+"-003"}],[matchingPickup],{[matchingPickup.pickup_id]:3},matchingPickup.pickup_id).issues[0],/earlier upload/);
  const returnDraft={...merchantRow,wayId:matchingPickup.pickup_id+"-003"};
  assert.equal(buildOsImportPlan([returnDraft],[matchingPickup],{[matchingPickup.pickup_id]:3},matchingPickup.pickup_id,new Map([[3,"EDITABLE"]])).batches[0].rows[0].targetSequence,3);
  assert.match(buildOsImportPlan([returnDraft],[matchingPickup],{[matchingPickup.pickup_id]:3},"",new Map([[3,"EDITABLE"]])).issues[0],/earlier upload/);
  const alreadySaved = {...returnDraft,wayId:matchingPickup.pickup_id+"-011"};
  assert.match(buildOsImportPlan([alreadySaved],[matchingPickup],{[matchingPickup.pickup_id]:3},matchingPickup.pickup_id,new Map([[11,"REGISTERED"]])).issues[0],/already registered/);


  const withDeliveryReference = {...merchantRow,wayId:"D1205-EXB-014"};
  assert.equal(buildOsImportPlan([withDeliveryReference],[otherPickup,matchingPickup]).previewRows[0].matchedPickupId,matchingPickup.pickup_id);
  assert.match(buildOsImportPlan([{...withDeliveryReference,wayId:"D1204-EXB-014"}],[matchingPickup]).issues[0],/Delivery Way ID date/);
  const duplicate = buildOsImportPlan([withDeliveryReference,{...withDeliveryReference,sourceRowNumber:withDeliveryReference.sourceRowNumber+1}],[matchingPickup],{},matchingPickup.pickup_id);
  assert.match(duplicate.issues[0],/Duplicate parcel reference D1205-EXB-014/);
  assert.equal(duplicate.previewRows[1].matchedPickupId,"");
  const consolidatedPickup = {pickup_id:"P1205-BBB-017",merchant_code:"BBB",pickup_date:"2026-12-05",expected_parcels:11};
  const legacyConsolidated = buildOsImportPlan([{...withDeliveryReference,pickupDate:""}],[consolidatedPickup],{[consolidatedPickup.pickup_id]:3});
  assert.equal(legacyConsolidated.previewRows[0].matchedPickupId,consolidatedPickup.pickup_id);
  assert.equal(legacyConsolidated.batches[0].rows[0].targetSequence,4);
  const partial = {...pending[0],recipientName:"",deliveryAddress:"",ward:"",postalCode:"",actualWeight:"",requireWardPostal:true};
  const afterHistory = await enrichImportRecipients([partial],async()=>matches);
  assert.match(afterHistory.rows[0].issues.join(";"),/Ward \/ Village Tract is required/);
  assert.match(afterHistory.rows[0].issues.join(";"),/Actual weight must be greater than zero/);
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
