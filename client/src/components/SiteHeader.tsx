import type { ReactNode } from "react";
import { Link } from "react-router-dom";

export function Brand() {
  return <Link className="brand" to="/"><span className="brand-mark" aria-hidden="true"><span /></span>BookMe</Link>;
}

export function SiteHeader({ children }: { children: ReactNode }) {
  return <header className="site-header"><div className="header-inner">{children}</div></header>;
}
