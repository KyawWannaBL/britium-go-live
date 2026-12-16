import "./styles/horizontalWorkspaceScroll.css";
import { chooseHorizontalArea, getHorizontalMetrics, type VisibleHorizontalArea } from "./lib/horizontalWorkspaceScroll";

import { fitWorkspaceZoom, workspaceLayoutScale } from "./lib/workspaceZoom";

const root = document.getElementById("root");
let enterpriseFitArea: HTMLElement | null = null;

export function getEnterpriseFitZoom(main: HTMLElement, percent: number): number {
  const area = enterpriseFitArea && main.contains(enterpriseFitArea) && enterpriseFitArea.clientWidth > 0
    ? enterpriseFitArea : main;
  return fitWorkspaceZoom(percent, area.clientWidth, area.scrollWidth);
}

if (root) {
  type Kind = "table" | "page" | "other";
  const overflow = /^(auto|scroll|overlay)$/;
  const clipped = /^(hidden|clip)$/;
  const ignored = "[aria-hidden='true'], [hidden], .print-only, .print\\:block, [role='dialog'], [aria-modal='true'], [data-be-sidebar]";
  const known = ".be-table-scroll, .merchant-table-wrap, .table-wrap, .table-container, .overflow-x-auto, .overflow-auto, :is(div,section,article,main)[style*='overflow'], [data-scroll-table-region], .be-tab-strip, .be-wayplan-shortcuts";
  const dock = document.createElement("div");
  dock.className = "be-horizontal-scroll-dock";
  dock.dataset.beHorizontalScrollDock = "";
  dock.hidden = true;

  const label = document.createElement("label");
  const title = document.createElement("span");
  title.textContent = "Horizontal scroll";
  label.append(title);
  const areas = document.createElement("select");
  areas.className = "be-horizontal-scroll-areas";
  areas.setAttribute("aria-label", "Choose horizontal scrolling area");
  areas.hidden = true;
  const range = document.createElement("input");
  range.id = "be-workspace-horizontal-range";
  range.type = "range";
  range.min = "0";
  range.step = "1";
  range.max = "0";
  range.value = "0";
  label.htmlFor = range.id;
  range.className = "be-horizontal-scroll-range";
  dock.append(label, areas, range);

  let frame = 0;
  let scanNeeded = true;
  let scope: HTMLElement | null = null;
  let target: HTMLElement | null = null;
  let preferred: HTMLElement | null = null;
  let visible: VisibleHorizontalArea<HTMLElement>[] = [];
  let menuEntries: HTMLElement[] = [];
  let menuLabels: string[] = [];
  let candidates = new Map<HTMLElement, Kind>();
  let observed = new Set<HTMLElement>();
  let tableClips = new Set<HTMLElement>();
  let lastPosition = new WeakMap<HTMLElement, number>();
  let activeFallback: HTMLElement | null = null;
  let dragging = false;
  let currentLanguage = "";

  function schedule(scan = false) {
    if (scan) scanNeeded = true;
    if (!frame) frame = requestAnimationFrame(update);
  }

  const sizes = new ResizeObserver(() => schedule(true));

  function metrics(element: HTMLElement) {
    return getHorizontalMetrics(element.scrollWidth, element.clientWidth, element.scrollLeft, getComputedStyle(element).direction === "rtl");
  }
  function findScope() {
    return root!.querySelector<HTMLElement>("[data-be-main]")
      ?? root!.querySelector<HTMLElement>("[data-merchant-workspace]")
      ?? root!.querySelector<HTMLElement>("main:has([data-rider-sticky-header])");
  }
  function scan() {
    const nextScope = findScope();
    if (nextScope !== scope) {
      scope = nextScope;
      preferred = null;
      target = null;
      lastPosition = new WeakMap();
    }
    const next = new Map<HTMLElement, Kind>();
    const sizeTargets = new Set<HTMLElement>();
    const clips = new Set<HTMLElement>();

    function add(element: HTMLElement, kind: Kind) {
      if (element.closest(ignored) || dock.contains(element)) return;
      const style = getComputedStyle(element);
      if (!overflow.test(style.overflowX) && element !== document.scrollingElement) return;
      if (!next.has(element) || kind === "table" && next.get(element) === "other") next.set(element, kind);
      sizeTargets.add(element);
    }

    if (scope) {
      sizeTargets.add(scope);
      const content = scope.querySelector<HTMLElement>("[data-be-content]");
      if (content) sizeTargets.add(content);
      add(scope, "page");
      // Separate merchant and field apps can use an outer page scroller rather than the enterprise main.
      if (!scope.matches("[data-be-main]")) {
        for (let element: HTMLElement | null = scope.parentElement; element && element !== document.body; element = element.parentElement) add(element, "page");
        if (document.scrollingElement instanceof HTMLElement) add(document.scrollingElement, "page");
      }

      for (const table of scope.querySelectorAll<HTMLTableElement>("table")) {
        if (table.closest(ignored)) continue;
        sizeTargets.add(table);
        const tableWidth = table.getBoundingClientRect().width;
        let managedInnerScroll = false;
        for (let element = table.parentElement; element && element !== scope; element = element.parentElement) {
          const style = getComputedStyle(element);
          // Keep a wide table reachable when a flex panel or card clips it before the main scroller.
          if (!managedInnerScroll && element.clientWidth > 0
              && (tableClips.has(element) || clipped.test(style.overflowX))
              && tableWidth > (element.clientWidth + 1) * workspaceLayoutScale(element)) {
            if (!element.hasAttribute("data-be-horizontal-table-clip")) element.setAttribute("data-be-horizontal-table-clip", "");
            clips.add(element);
          }
          managedInnerScroll ||= clips.has(element) || overflow.test(style.overflowX) && !tableClips.has(element);
          add(element, "table");
        }
      }
      for (const element of scope.querySelectorAll<HTMLElement>(known)) add(element, "other");
    }

    for (const old of tableClips) if (!clips.has(old)) old.removeAttribute("data-be-horizontal-table-clip");
    tableClips = clips;
    candidates = next;
    if (preferred && !next.has(preferred)) preferred = null;
    for (const element of observed) if (!sizeTargets.has(element)) sizes.unobserve(element);
    for (const element of sizeTargets) if (!observed.has(element)) sizes.observe(element);
    observed = sizeTargets;
  }

  function visiblePixels(element: HTMLElement): number {
    if (!scope || !element.isConnected || !element.getClientRects().length || element.closest(ignored)) return 0;
    const viewport = scope.getBoundingClientRect();
    const rect = element === document.scrollingElement ? viewport : element.getBoundingClientRect();
    let top = Math.max(rect.top, viewport.top, 0);
    let bottom = Math.min(rect.bottom, viewport.bottom, window.innerHeight);
    let left = Math.max(rect.left, viewport.left, 0);
    let right = Math.min(rect.right, viewport.right, window.innerWidth);
    for (let parent = element.parentElement; parent && parent !== scope && parent !== document.body; parent = parent.parentElement) {
      const style = getComputedStyle(parent);
      const bounds = parent.getBoundingClientRect();
      const scale = workspaceLayoutScale(parent);
      if (clipped.test(style.overflowY) || overflow.test(style.overflowY)) {
        top = Math.max(top, bounds.top + parent.clientTop * scale);
        bottom = Math.min(bottom, bounds.top + parent.clientTop * scale + parent.clientHeight * scale);
      }
      if (clipped.test(style.overflowX) || overflow.test(style.overflowX)) {
        left = Math.max(left, bounds.left + parent.clientLeft * scale);
        right = Math.min(right, bounds.left + parent.clientLeft * scale + parent.clientWidth * scale);
      }
    }
    return Math.max(0, bottom - top) * Math.max(0, right - left);
  }

  function areaLabel(element: HTMLElement, index: number, my: boolean) {
    if (element === scope || candidates.get(element) === "page") return my ? "စာမျက်နှာ" : "Page";
    const name = element.getAttribute("aria-label")
      || element.querySelector("caption")?.textContent
      || element.closest("section")?.querySelector("h2, h3")?.textContent
      || "";
    const short = name.trim().replace(/\s+/g, " ").slice(0, 56);
    return short || (my ? "ဇယား / မြင်ကွင်း " : "Table / area ") + (index + 1);
  }

  function placeDock() {
    const slot = scope?.closest("[data-be-workspace]")?.querySelector<HTMLElement>("[data-be-horizontal-dock-slot]");
    const host = slot ?? document.body;
    if (dock.parentElement !== host) host.append(dock);
    dock.classList.toggle("be-horizontal-scroll-floating", !slot);
    if (activeFallback && (slot || !scope || !target || activeFallback !== scope)) {
      activeFallback.removeAttribute("data-be-horizontal-dock-active");
      activeFallback = null;
    }
    if (scope && target && !slot) {
      activeFallback = scope;
      scope.setAttribute("data-be-horizontal-dock-active", "");
      const rect = scope.getBoundingClientRect();
      const safeLeft = Math.max(0, rect.left);
      const safeRight = Math.max(0, window.innerWidth - Math.min(window.innerWidth, rect.right));
      const bottomBar = scope.querySelector<HTMLElement>(".be-bottom-nav");
      const bottomRect = bottomBar?.getBoundingClientRect();
      const navHeight = bottomRect && bottomRect.height > 0 && getComputedStyle(bottomBar!).position === "fixed" ? Math.max(0, window.innerHeight - bottomRect.top) : 0;
      dock.style.left = safeLeft + "px";
      dock.style.right = safeRight + "px";
      dock.style.bottom = navHeight + "px";
    } else {
      dock.style.removeProperty("left");
      dock.style.removeProperty("right");
      dock.style.removeProperty("bottom");
    }
  }

  function update() {
    frame = 0;
    if (scanNeeded) { scanNeeded = false; scan(); }
    visible = [];
    for (const [element, kind] of candidates) {
      if (!element.isConnected || element.clientWidth <= 0) continue;
      const info = metrics(element);
      lastPosition.set(element, info.position);
      if (info.maximum <= 1) continue;
      const pixels = visiblePixels(element);
      if (pixels > 1) visible.push({ target: element, pixels, kind, maximum: info.maximum });
    }
    // Do not switch destinations in the middle of a drag.
    const next = dragging && target && visible.some(item => item.target === target)
      ? target : chooseHorizontalArea(visible, preferred);
    target = next;
    enterpriseFitArea = scope?.matches("[data-be-main]")
      ? (target && candidates.get(target) !== "other"
        ? target : chooseHorizontalArea(visible.filter(area => area.kind !== "other"), null))
      : null;
    placeDock();
    dock.hidden = !target;
    if (!target) {
      range.disabled = true;
      return;
    }
    const lang = dock.parentElement?.getAttribute("data-be-horizontal-dock-lang")
      ?? scope?.closest("[lang]")?.getAttribute("lang") ?? document.documentElement.lang;
    const my = lang === "my";
    if (currentLanguage !== lang) {
      currentLanguage = lang;
      title.textContent = my ? "အလျားလိုက် ရွှေ့ရန်" : "Horizontal scroll";
      range.setAttribute("aria-label", title.textContent ?? "Horizontal scroll");
      areas.setAttribute("aria-label", my ? "ရွှေ့လိုသည့် ဇယား ရွေးပါ" : "Choose horizontal scrolling area");
    }

    const entries = visible.map(item => item.target);
    const names = entries.map((element, index) => areaLabel(element, index, my));
    const labels = names.map((name, index) => names.filter(other => other === name).length > 1 ? name + " (" + (index + 1) + ")" : name);
    if (entries.length !== menuEntries.length || entries.some((entry, i) => entry !== menuEntries[i] || labels[i] !== menuLabels[i])) {
      menuEntries = entries;
      menuLabels = labels;
      const options = labels.map((text, index) => {
        const option = document.createElement("option");
        option.value = String(index);
        option.textContent = text;
        return option;
      });
      areas.replaceChildren(...options);
    }
    areas.hidden = entries.length < 2;
    const selectedIndex = menuEntries.indexOf(target);
    if (selectedIndex >= 0) areas.value = String(selectedIndex);
    const info = metrics(target);
    range.disabled = false;
    range.max = String(info.maximum);
    if (Number(range.value) !== info.position) range.value = String(info.position);
    range.style.setProperty("--be-horizontal-thumb", info.thumbPercent + "%");
    range.setAttribute("aria-valuetext", (my ? "အလျားလိုက် " : "Horizontal ") + Math.round(info.position / info.maximum * 100) + "%");
  }

  function scrollTo(value: number) {
    if (!target) return;
    preferred = target;
    target.scrollLeft = getComputedStyle(target).direction === "rtl" ? -value : value;
    schedule();
  }
  range.addEventListener("input", () => scrollTo(Number(range.value)));
  range.addEventListener("pointerdown", () => { dragging = true; });
  const endDrag = () => { if (dragging) { dragging = false; schedule(); } };
  window.addEventListener("pointerup", endDrag, { passive: true });
  window.addEventListener("pointercancel", endDrag, { passive: true });
  range.addEventListener("keydown", event => {
    if (!target || !["ArrowLeft", "ArrowRight", "PageUp", "PageDown", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const info = metrics(target);
    const distance = event.key.startsWith("Page") ? Math.max(48, target.clientWidth * .85) : 64;
    const value = event.key === "Home" ? 0 : event.key === "End" ? info.maximum
      : info.position + (event.key === "ArrowLeft" || event.key === "PageUp" ? -distance : distance);
    scrollTo(Math.max(0, Math.min(info.maximum, value)));
  });
  areas.addEventListener("change", () => {
    preferred = menuEntries[Number(areas.value)] ?? null;
    schedule();
  });

  function selectFromInteraction(event: Event) {
    if (dragging || !(event.target instanceof Element) || dock.contains(event.target)) return;
    for (let element: Element | null = event.target; element; element = element.parentElement) {
      if (element instanceof HTMLElement && candidates.has(element) && metrics(element).maximum > 1 && visiblePixels(element) > 1) {
        preferred = element;
        schedule();
        break;
      }
    }
  }
  root.addEventListener("pointerdown", selectFromInteraction, true);
  root.addEventListener("focusin", selectFromInteraction, true);
  window.addEventListener("scroll", event => {
    const element = event.target === document ? document.scrollingElement : event.target;
    if (!dragging && element instanceof HTMLElement && candidates.has(element)) {
      const position = metrics(element).position;
      const previous = lastPosition.get(element);
      if (previous !== undefined && previous !== position) preferred = element;
      lastPosition.set(element, position);
    }
    schedule();
  }, { capture: true, passive: true });
  window.addEventListener("resize", () => schedule(true), { passive: true });
  window.addEventListener("hashchange", () => { preferred = null; schedule(true); });
  window.visualViewport?.addEventListener("resize", () => schedule(true), { passive: true });

  new MutationObserver(records => {
    for (const record of records) {
      if (dock.contains(record.target)) continue;
      if (record.type === "attributes") {
        const element = record.target;
        if (element instanceof HTMLElement && (candidates.has(element) || element.matches("[data-be-horizontal-dock-slot], [data-be-main], [data-be-content], [data-merchant-workspace], table, " + known))) { schedule(true); break; }
      } else {
        // Ignore mounting the dock itself; data/table updates and route changes remeasure overflow.
        const nodes = [...record.addedNodes, ...record.removedNodes];
        if (nodes.length && nodes.every(node => node === dock || dock.contains(node))) continue;
        schedule(true);
        break;
      }
    }
  }).observe(root, { subtree: true, childList: true, attributes: true, attributeFilter: ["class", "hidden", "aria-hidden", "lang", "data-be-horizontal-dock-lang", "data-be-workspace-zoom"] });

  document.fonts?.ready.then(() => schedule(true));
  schedule(true);
}
