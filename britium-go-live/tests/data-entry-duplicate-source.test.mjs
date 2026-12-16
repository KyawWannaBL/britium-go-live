import {test} from "node:test";
import assert from "node:assert/strict";
import { findRegisteredImportMatch } from "../src/lib/dataEntryImportDuplicate.ts";

const saved = [{parcel_sequence: 1,delivery_way_id:"D-001",source_file_name:"Order.xlsx",source_row_number:7,recipient_name:"Test Receiver",contact_no_1:"09123456789"}];
const incoming={sourceRowNumber:7,recipientName:"test  receiver",recipientPhone:"09 123 456 789"};
test("a re-import identifies the existing Way ID before allocating a new sequence",()=>{
  assert.equal(findRegisteredImportMatch("order.xlsx",[incoming],saved)?.existing.delivery_way_id,"D-001");
});
test("independent physical parcel rows for the same recipient remain eligible",()=>{
  assert.equal(findRegisteredImportMatch("order.xlsx",[{...incoming,sourceRowNumber:8}],saved),undefined);
});
test("a reused filename with a different recipient is not assumed to be a duplicate",()=>{
  assert.equal(findRegisteredImportMatch("order.xlsx",[{...incoming,recipientName:"Another Receiver",recipientPhone:"09987654321"}],saved),undefined);
});
test("a document with a different filename is not treated as the same source row",()=>{
  assert.equal(findRegisteredImportMatch("new.xlsx",[incoming],saved),undefined);
});
test("missing source identity does not erroneously suppress a new row",()=>{
  assert.equal(findRegisteredImportMatch("order.xlsx",[{...incoming,recipientPhone:""}],saved),undefined);
});
