import type { ReactNode } from "react";
import { Link } from "react-router-dom";

export function Brand() {
  return <Link className="brand" to="/"><span className="brand-mark" aria-hidden="true"><span /></span>BookMe</Link>;
}

export function SiteHeader({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <header className={`site-header ${className}`}><div className="header-inner">{children}</div></header>;
}
