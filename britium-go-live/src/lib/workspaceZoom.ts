export const WORKSPACE_ZOOM_MIN = 70;
export const WORKSPACE_ZOOM_MAX = 150;
export const WORKSPACE_ZOOM_DEFAULT = 100;
export const WORKSPACE_ZOOM_STEP = 10;

export function clampWorkspaceZoom(percent: number): number {
  return Math.max(WORKSPACE_ZOOM_MIN, Math.min(WORKSPACE_ZOOM_MAX, percent));
}

export function fitWorkspaceZoom(percent: number, viewportWidth: number, scrollWidth: number): number {
  if (viewportWidth <= 0 || scrollWidth <= viewportWidth + 1) {
    return Math.min(percent, WORKSPACE_ZOOM_DEFAULT);
  }
  return clampWorkspaceZoom(Math.min(WORKSPACE_ZOOM_DEFAULT, Math.floor(percent * viewportWidth / scrollWidth)));
}

export function workspaceLayoutScale(element: Element): number {
  return element.currentCSSZoom || (Number(element.closest("[data-be-workspace-zoom]")?.getAttribute("data-be-workspace-zoom")) || 100) / 100;
}
