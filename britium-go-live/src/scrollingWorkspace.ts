import "./styles/scrollingWorkspace.css";
import "./horizontalWorkspaceScroll";
import { workspaceLayoutScale } from "./lib/workspaceZoom";

const root = document.getElementById("root");
const verticalClip = /^(auto|scroll|hidden|clip|overlay)$/;
const scrollable = /^(auto|scroll|overlay)$/;
const eligibleTable = "table:not([data-scroll-freeze='off']) > thead";
let frame = 0;
let needsScan = true;
let main: HTMLElement | null = null;
let content: HTMLElement | null = null;
let title: HTMLElement | null = null;
let rail: HTMLElement | null = null;
let chrome: HTMLElement[] = [];

interface TableHeader {
  head: HTMLTableSectionElement;
  table: HTMLTableElement;
  clips: HTMLElement[];
  offset: number;
}

const headers = new Map<HTMLTableElement, TableHeader>();
const nearby = new Set<HTMLTableElement>();
const namedScrollAreas = new Set<HTMLElement>();
const observedSizes = new Set<HTMLElement>();
let selectedWorkflow: HTMLElement | null = null;

function schedule() {
  if (!frame) frame = requestAnimationFrame(update);
}

const visibility = new IntersectionObserver(entries => {
  for (const { target, isIntersecting } of entries) {
    const table = target as HTMLTableElement;
    if (isIntersecting && headers.has(table)) nearby.add(table);
    else nearby.delete(table);
  }
  schedule();
}, { rootMargin: "160px" });

const sizes = new ResizeObserver(() => {
  needsScan = true;
  schedule();
});

function forgetScrollArea(area: HTMLElement) {
  if (area.getAttribute("tabindex") === "0") area.removeAttribute("tabindex");
  if (area.getAttribute("role") === "region") area.removeAttribute("role");
  area.removeAttribute("aria-label");
  area.removeAttribute("data-scroll-table-region");
  namedScrollAreas.delete(area);
}

function scan() {
  if (!root) return;
  main = root.querySelector("[data-be-main]");
  content = main?.querySelector("[data-be-content]") ?? null;
  rail = main?.querySelector("[data-scroll-screen-title]") ?? null;
  chrome = Array.from(root.querySelectorAll<HTMLElement>(".merchant-top, [data-rider-sticky-header], [data-rider-route-header], [data-scroll-screen-chrome]"));
  const heading = content?.querySelector<HTMLElement>("h1, [data-screen-heading]")
    ?? content?.querySelector<HTMLElement>("h2") ?? null;
  title = heading?.closest("[role='dialog'], [aria-modal='true'], [data-merchant-workspace], [data-scroll-screen-chrome], [data-scroll-title-managed], .print-only") ? null : heading;

  const sizeTargets = new Set<HTMLElement>([root, ...chrome]);
  if (main) sizeTargets.add(main);

  const seen = new Set<HTMLTableElement>();
  const horizontalAreas = new Set<HTMLElement>();
  for (const head of root.querySelectorAll<HTMLTableSectionElement>(eligibleTable)) {
    const table = head.parentElement as HTMLTableElement;
    if (!table.tBodies.length || table.closest(".be-table-scroll, [data-scroll-freeze='off'], [aria-hidden='true'], .print-only, .print\\:block")) continue;
    const clips: HTMLElement[] = [];
    let horizontal: HTMLElement | undefined;
    for (let element = table.parentElement; element && element !== document.body; element = element.parentElement) {
      const style = getComputedStyle(element);
      if (verticalClip.test(style.overflowY)) clips.push(element);
      if (!horizontal && element !== main && scrollable.test(style.overflowX)) horizontal = element;
    }
    seen.add(table);
    if (!headers.has(table)) {
      visibility.observe(table);
      // Measure initially even if the observer callback has not arrived yet.
      nearby.add(table);
    }
    const existing = headers.get(table);
    if (existing && existing.head !== head) {
      existing.head.removeAttribute("data-scroll-table-head");
      existing.head.style.removeProperty("--be-table-offset");
    }
    if (!head.hasAttribute("data-scroll-table-head")) head.setAttribute("data-scroll-table-head", "");
    headers.set(table, { head, table, clips, offset: existing?.head === head ? existing.offset : 0 });
    if (horizontal) {
      horizontalAreas.add(horizontal);
      sizeTargets.add(horizontal);
    }
  }

  for (const [table, { head }] of headers) {
    if (seen.has(table)) continue;
    visibility.unobserve(table);
    nearby.delete(table);
    headers.delete(table);
    head.removeAttribute("data-scroll-table-head");
    head.style.removeProperty("--be-table-offset");
  }
  for (const element of observedSizes) {
    if (sizeTargets.has(element)) continue;
    sizes.unobserve(element);
    observedSizes.delete(element);
  }
  for (const element of sizeTargets) {
    if (observedSizes.has(element)) continue;
    sizes.observe(element);
    observedSizes.add(element);
  }

  for (const area of namedScrollAreas) {
    if (!horizontalAreas.has(area) || area.scrollWidth <= area.clientWidth + 1) forgetScrollArea(area);
  }
  for (const area of horizontalAreas) {
    if (area.scrollWidth <= area.clientWidth + 1 || area.hasAttribute("tabindex") ||
        area.matches("[role], [aria-label], [aria-labelledby]")) continue;
    const label = area.querySelector("caption")?.textContent?.trim()
      || area.closest("section")?.querySelector("h2, h3")?.textContent?.trim()
      || (area.closest("[lang='my']") ? "အလျားလိုက် ရွှေ့နိုင်သော ဇယား" : "Scrollable table");
    area.tabIndex = 0;
    area.setAttribute("role", "region");
    area.setAttribute("aria-label", label);
    area.setAttribute("data-scroll-table-region", "");
    namedScrollAreas.add(area);
  }
}

function update() {
  frame = 0;
  if (needsScan) {
    needsScan = false;
    scan();
  }

  const mainTop = Math.max(0, main?.getBoundingClientRect().top ?? 0);
  const mainWidth = main?.clientWidth ?? 0;
  const activeWorkflow = root?.querySelector<HTMLElement>(".merchant-nav [aria-current='page'], [data-rider-workflows] [aria-current='page']") ?? null;
  const workflowBar = activeWorkflow?.parentElement;
  const workflow = activeWorkflow?.getBoundingClientRect();
  const workflowViewport = workflowBar?.getBoundingClientRect();
  let workflowOffset = 0;
  if (workflow && workflowViewport && activeWorkflow !== selectedWorkflow) {
    workflowOffset = workflow.left < workflowViewport.left
      ? workflow.left - workflowViewport.left - 4
      : Math.max(0, workflow.right - workflowViewport.right + 4);
  }
  selectedWorkflow = activeWorkflow;
  const showTitle = Boolean(title && rail && title.getClientRects().length && title.getBoundingClientRect().bottom <= mainTop);
  const titleHeight = showTitle ? (rail?.firstElementChild?.getBoundingClientRect().height || 36) : 0;
  const pinnedBars = chrome.map(bar => ({ bar, rect: bar.getBoundingClientRect() }));
  const updates: [TableHeader, number][] = [];

  for (const table of nearby) {
    const record = headers.get(table);
    if (!record) continue;
    const { head, clips } = record;
    const tableRect = table.getBoundingClientRect();
    const headRect = head.getBoundingClientRect();
    if (!headRect.height || tableRect.bottom < 0 || tableRect.top > window.innerHeight) continue;
    let top = 0;
    let bottom = window.innerHeight;
    for (const clip of clips) {
      const rect = clip.getBoundingClientRect();
      const scale = workspaceLayoutScale(clip);
      const innerTop = rect.top + clip.clientTop * scale;
      top = Math.max(top, innerTop);
      bottom = Math.min(bottom, innerTop + clip.clientHeight * scale);
    }
    if (showTitle && main?.contains(table)) top = Math.max(top, mainTop + titleHeight);
    for (const { bar, rect } of pinnedBars) {
      if (bar.parentElement?.contains(table) && !bar.contains(table)) top = Math.max(top, rect.bottom);
    }
    const scale = workspaceLayoutScale(head);
    const normalTop = headRect.top - record.offset * scale;
    const lastTop = Math.min(tableRect.bottom, bottom) - headRect.height;
    const offset = Math.max(0, Math.round((Math.min(top, lastTop) - normalTop) / scale));
    updates.push([record, offset]);
  }

  if (rail) {
    const display = rail.firstElementChild;
    const label = title?.textContent?.trim().replace(/\s+/g, " ") ?? "";
    if (display && display.textContent !== label) display.textContent = label;
    rail.toggleAttribute("data-visible", showTitle);
  }
  const mainCover = pinnedBars.find(({bar}) => main?.contains(bar))?.rect.height ?? titleHeight;
  const pageCover = pinnedBars.find(({bar}) => !main?.contains(bar))?.rect.bottom ?? 0;
  if (workflowOffset) workflowBar?.scrollBy({ left: workflowOffset });
  main?.style.setProperty("--be-main-viewport-width", `${mainWidth}px`);
  main?.style.setProperty("--be-scroll-cover", `${mainCover}px`);
  document.documentElement.style.setProperty("--be-scroll-cover", `${Math.max(0, pageCover)}px`);
  for (const [record, offset] of updates) {
    if (record.offset !== offset) record.head.style.setProperty("--be-table-offset", `${offset}px`);
    record.offset = offset;
  }
}

function rescan() {
  needsScan = true;
  schedule();
}

if (root) {
  const layoutElements = "table, thead, h1, h2, [data-screen-heading], [data-be-main], .merchant-top, [data-rider-sticky-header], [data-rider-route-header], [data-scroll-screen-chrome]";
  new MutationObserver(records => {
    for (const { type, target, addedNodes, removedNodes } of records) {
      if (rail?.contains(target)) continue;
      if (type === "attributes") {
        schedule();
        continue;
      }
      const element = target instanceof Element ? target : target.parentElement;
      if (element?.closest("table, h1, h2, [data-screen-heading]") ||
          [...addedNodes, ...removedNodes].some(node => node instanceof Element &&
            (node.matches(layoutElements) || node.querySelector(layoutElements)))) {
        rescan();
        break;
      }
    }
  }).observe(root, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["aria-current", "data-be-workspace-zoom"] });
  window.addEventListener("scroll", schedule, { passive: true, capture: true });
  window.addEventListener("resize", rescan, { passive: true });
  document.fonts?.ready.then(rescan);
  schedule();
}
