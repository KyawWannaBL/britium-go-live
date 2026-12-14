import { renderToString } from "react-dom/server";
import { StaticRouter } from "react-router-dom/server.js";
import Website from "./App";

export { publicRoutes, SITE_ORIGIN } from "./public-site";

export function renderWebsite(pathname: string) {
  return renderToString(<StaticRouter location={pathname}><Website /></StaticRouter>);
}
