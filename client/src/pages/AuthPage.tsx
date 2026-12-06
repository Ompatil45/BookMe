import { useState, type FormEvent } from "react";
import { Link, Navigate } from "react-router-dom";
import { statusOf } from "../api";
import { useOwnerSession } from "../auth/OwnerSession";
import { Brand, SiteHeader } from "../components/SiteHeader";

export function AuthPage({ mode }: { mode: "signup" | "login" }) {
  const { state, authenticate, retry } = useOwnerSession();
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const signup = mode === "signup";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const fields = new FormData(event.currentTarget);
    const email = String(fields.get("email")).trim();
    const password = String(fields.get("password"));
    const name = String(fields.get("name") ?? "").trim();
    if (signup && !name) {
      setError("Enter your name.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await authenticate(mode, signup ? { name, email, password } : { email, password });
    } catch (failure) {
      const status = statusOf(failure);
      if (status === 401) setError("Invalid email or password.");
      else if (status === 409 && signup) setError("An owner account already exists.");
      else if (status === 400) setError("Check your details and try again.");
      else setError(signup ? "Could not create your account. Try again." : "Could not sign in. Try again.");
    } finally {
      setBusy(false);
    }
  }

  if (state === "signed-in") return <Navigate to="/dashboard" replace />;

  return (
    <>
      <SiteHeader><Brand /><Link to="/book">Go to booking</Link></SiteHeader>
      <main className="narrow page-space">
        <section className="card auth-card">
          <h1>{signup ? "Create owner account" : "Owner sign in"}</h1>
          <p className="muted">{signup ? "Set up your account to manage availability." : "Sign in to manage your availability."}</p>
          {state === "loading" ? <p role="status">Restoring your session…</p> : (
            <>
              {state === "unavailable" && (
                <div className="notice warning" role="alert">Could not restore your session. <button className="text-button" type="button" onClick={() => void retry()}>Try again</button></div>
              )}
              <form onSubmit={submit}>
                <fieldset disabled={busy} className="form-stack">
                  {signup && <label>Name<input name="name" autoComplete="name" required /></label>}
                  <label>Email<input name="email" type="email" autoComplete="username" required /></label>
                  <div>
                    <label htmlFor="owner-password">Password</label>
                    <div className="password-field">
                      <input id="owner-password" name="password" type={showPassword ? "text" : "password"}
                        autoComplete={signup ? "new-password" : "current-password"} required
                        minLength={signup ? 8 : undefined} aria-describedby={signup ? "password-hint" : undefined} />
                      <button className="text-button" type="button" onClick={() => setShowPassword(!showPassword)}
                        aria-label={showPassword ? "Hide password" : "Show password"}>
                        {showPassword ? "Hide" : "Show"}
                      </button>
                    </div>
                    {signup && <p className="hint" id="password-hint">At least 8 characters</p>}
                  </div>
                  {error && <div className="notice error" role="alert">{error}{error === "An owner account already exists." && <> <Link to="/login">Sign in instead</Link></>}</div>}
                  <button className="button" type="submit">
                    {busy ? (signup ? "Creating account…" : "Signing in…") : (signup ? "Create account" : "Sign in")}
                  </button>
                </fieldset>
              </form>
              <p className="auth-switch">{signup ? "Already have an account?" : "Setting up BookMe?"}{" "}
                <Link to={signup ? "/login" : "/signup"}>{signup ? "Sign in" : "Create owner account"}</Link>
              </p>
            </>
          )}
        </section>
      </main>
    </>
  );
}
