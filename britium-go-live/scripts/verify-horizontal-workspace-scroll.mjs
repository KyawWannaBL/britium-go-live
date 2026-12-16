import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chooseHorizontalArea, getHorizontalMetrics } from "../src/lib/horizontalWorkspaceScroll.ts";
import { clampWorkspaceZoom, fitWorkspaceZoom } from "../src/lib/workspaceZoom.ts";

assert.equal(clampWorkspaceZoom(60), 70);
assert.equal(clampWorkspaceZoom(160), 150);
assert.equal(fitWorkspaceZoom(100, 950, 1100), 86);
assert.equal(fitWorkspaceZoom(100, 400, 1800), 70);
assert.equal(fitWorkspaceZoom(80, 700, 700), 80);
assert.equal(fitWorkspaceZoom(110, 700, 700), 100);


assert.deepEqual(getHorizontalMetrics(1800, 960, 420), { maximum: 840, position: 420, thumbPercent: 100 * 960 / 1800 });
assert.equal(getHorizontalMetrics(1200, 1200, 0).maximum, 0);
assert.equal(getHorizontalMetrics(1200, 600, 700).position, 600);
assert.equal(getHorizontalMetrics(1200, 600, -200, true).position, 200);
const page = {target:"page", pixels:80000,kind:"page",maximum:500};
const table = {target:"table",pixels:30000,kind:"table",maximum:900};
const second = {target:"second",pixels:5000,kind:"table",maximum:2000};
assert.equal(chooseHorizontalArea([page,table,second],null),"table");
assert.equal(chooseHorizontalArea([page,table,second],"second"),"second");
assert.equal(chooseHorizontalArea([page,{...table,pixels:0}],"table"),"page");
assert.equal(chooseHorizontalArea([{...page,maximum:0}],null),null);
assert.equal(chooseHorizontalArea([{...page,pixels:0}],null),null);
assert.equal(chooseHorizontalArea([page],null),"page");

const source = readFileSync(new URL("../src/horizontalWorkspaceScroll.ts",import.meta.url),"utf8");
const shell = readFileSync(new URL("../src/App.tsx",import.meta.url),"utf8");
const workspace = readFileSync(new URL("../src/scrollingWorkspace.ts",import.meta.url),"utf8");
const css = readFileSync(new URL("../src/styles/horizontalWorkspaceScroll.css",import.meta.url),"utf8");
const merchant = readFileSync(new URL("../src/pages/merchantPortal.css",import.meta.url),"utf8");
assert.ok(shell.includes("data-be-horizontal-dock-slot data-be-horizontal-dock-lang={lang}"));
assert.ok(workspace.includes('import "./horizontalWorkspaceScroll"'));
assert.ok(source.includes('window.addEventListener("scroll"') && source.includes('range.addEventListener("input"') && source.includes("target.scrollLeft ="));
assert.ok(source.includes('main:has([data-rider-sticky-header])') && source.includes("[data-merchant-workspace]"));
assert.ok(source.includes("new ResizeObserver") && source.includes("new MutationObserver"));
assert.ok(css.includes("@media print") && css.includes(".be-horizontal-scroll-dock[hidden]"));
assert.ok(merchant.includes(":not([data-be-main]):not([data-be-horizontal-dock-slot])"));
console.log("PASS shared horizontal scroll: range, viewport clamping, nested-table priority, manual target retention, fit/hidden states, enterprise/merchant/rider integration and print suppression");
