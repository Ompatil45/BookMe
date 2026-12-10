import { useEffect } from "react";
import { Link, Outlet, Route, Routes, useLocation } from "react-router-dom";
import { OwnerSession } from "./auth/OwnerSession";
import { Brand, SiteHeader } from "./components/SiteHeader";
import { AuthPage } from "./pages/AuthPage";
import { BookPage } from "./pages/BookPage";
import { DashboardPage } from "./pages/DashboardPage";
import { HomePage } from "./pages/HomePage";

function OwnerLayout() {
  const { pathname } = useLocation();
  return <OwnerSession restoreOnLoad={/^\/dashboard\/?$/i.test(pathname)}><Outlet /></OwnerSession>;
}

export default function App() {
  const { pathname } = useLocation();

  useEffect(() => {
    window.scrollTo(0, 0);
    const titles: Record<string, string> = {
      "/": "Scheduling made simple",
      "/book": "Book a time",
      "/login": "Owner sign in",
      "/signup": "Create owner account",
      "/dashboard": "Availability",
    };
    const route = pathname.toLowerCase().replace(/\/+$/, "") || "/";
    document.title = `${titles[route] ?? "Page not found"} | BookMe`;
  }, [pathname]);

  return (
    <Routes>
      <Route path="/" element={<HomePage />} />
      <Route path="/book" element={<BookPage />} />
      <Route element={<OwnerLayout />}>
        <Route path="/login" element={<AuthPage key="login" mode="login" />} />
        <Route path="/signup" element={<AuthPage key="signup" mode="signup" />} />
        <Route path="/dashboard" element={<DashboardPage />} />
      </Route>
      <Route path="*" element={
        <>
          <SiteHeader><Brand /></SiteHeader>
          <main className="narrow page-space">
            <h1>Page not found</h1>
            <Link className="button" to="/">Back to BookMe</Link>
          </main>
        </>
      } />
    </Routes>
  );
}
