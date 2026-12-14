import { Link, NavLink, type LinkProps, type NavLinkProps } from "react-router-dom";
import { useLanguage } from "./language";
import { SITE_ORIGIN } from "./public-site";

function useLocalizedDestination(to: LinkProps["to"]) {
  const { language } = useLanguage();
  if (typeof to !== "string" || !to.startsWith("/") || language !== "my") return to;
  const url = new URL(to, SITE_ORIGIN);
  url.searchParams.set("lang", "my");
  return url.pathname + url.search + url.hash;
}

export function PublicLink({ to, ...props }: LinkProps) {
  return <Link {...props} to={useLocalizedDestination(to)} />;
}

export function PublicNavLink({ to, ...props }: NavLinkProps) {
  return <NavLink {...props} to={useLocalizedDestination(to)} />;
}
