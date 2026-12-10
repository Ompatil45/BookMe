import { useState, type FormEvent } from "react";
import { Link, Navigate } from "react-router-dom";
import { statusOf } from "../api";
import { useOwnerSession } from "../auth/OwnerSession";
import { Brand, SiteHeader } from "../components/SiteHeader";
import { ProductPreview } from "../components/ProductPreview";
import { Icon } from "../components/Icon";

export function AuthPage({ mode }: { mode: "signup" | "login" }) {
  const { state, authenticate, retry } = useOwnerSession();
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [fields, setFields] = useState({ name: "", email: "", password: "" });
  const [invalid, setInvalid] = useState<Partial<Record<keyof typeof fields, string>>>({});
  const signup = mode === "signup";

  function edit(field: keyof typeof fields, value: string) {
    setFields((current) => ({ ...current, [field]: value }));
    setInvalid((current) => ({ ...current, [field]: undefined }));
    setError("");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const submitted = new FormData(event.currentTarget);
    const name = String(submitted.get("name") ?? "").trim();
    const email = String(submitted.get("email") ?? "").trim();
    const password = String(submitted.get("password") ?? "");
    const messages: typeof invalid = {};
    if (signup && !name) messages.name = "Enter your name.";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) messages.email = "Enter a valid email address.";
    if (!password) messages.password = "Enter your password.";
    else if (signup && password.length < 8) messages.password = "Use at least 8 characters.";
    setInvalid(messages);
    const firstInvalid = Object.keys(messages)[0];
    if (firstInvalid) {
      event.currentTarget.querySelector<HTMLInputElement>(`[name="${firstInvalid}"]`)?.focus();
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
      <main className="container page-space auth-layout" id="main-content">
        <section className="card auth-card">
          <h1>{signup ? "Create owner account" : "Owner sign in"}</h1>
          <p className="muted">{signup ? "Set up your account to manage availability." : "Sign in to manage your availability."}</p>
          {state === "loading" ? <p role="status">Restoring your session…</p> : (
            <>
              {state === "unavailable" && (
                <div className="notice warning" role="alert">Could not restore your session. <button className="text-button" type="button" onClick={() => void retry()}>Try again</button></div>
              )}
              <form onSubmit={submit} noValidate>
                <fieldset disabled={busy} className="form-stack">
                  {signup && <div><label htmlFor="owner-name">Name</label><input id="owner-name" name="name" autoComplete="name" required value={fields.name} onChange={(event) => edit("name", event.target.value)} aria-invalid={Boolean(invalid.name)} aria-describedby={invalid.name ? "owner-name-error" : undefined} />
                    {invalid.name && <p id="owner-name-error" className="field-error" role="alert">{invalid.name}</p>}</div>}
                  <div><label htmlFor="owner-email">Email</label><input id="owner-email" name="email" type="email" autoComplete="username" required value={fields.email} onChange={(event) => edit("email", event.target.value)} aria-invalid={Boolean(invalid.email)} aria-describedby={invalid.email ? "owner-email-error" : undefined} />
                    {invalid.email && <p id="owner-email-error" className="field-error" role="alert">{invalid.email}</p>}</div>
                  <div>
                    <label htmlFor="owner-password">Password</label>
                    <div className="password-field">
                      <input id="owner-password" name="password" type={showPassword ? "text" : "password"}
                        autoComplete={signup ? "new-password" : "current-password"} required
                        minLength={signup ? 8 : undefined} value={fields.password} onChange={(event) => edit("password", event.target.value)}
                        aria-invalid={Boolean(invalid.password)} aria-describedby={invalid.password ? "owner-password-error" : signup ? "password-hint" : undefined} />
                      <button className="text-button" type="button" onClick={() => setShowPassword((current) => !current)}
                        aria-label={showPassword ? "Hide password" : "Show password"}>
                        {showPassword ? "Hide" : "Show"}
                      </button>
                    </div>
                    {signup && <div className="password-guide">
                      <meter min={0} max={16} low={8} high={12} optimum={16} value={Math.min(fields.password.length, 16)} aria-label="Password length" />
                      <p className="hint" id="password-hint">{fields.password.length >= 8 ? "Length requirement met. A longer passphrase is easier to remember." : "Use at least 8 characters."}</p>
                    </div>}
                    {invalid.password && <p id="owner-password-error" className="field-error" role="alert">{invalid.password}</p>}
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
        <aside className="auth-panel" aria-label="About the owner workspace">
          <div>
            <h2>Make your hours work for you.</h2>
            <ul className="benefit-list">
              <li><Icon name="check" /> Set your own weekly hours.</li>
              <li><Icon name="check" /> Publish the times you want to offer.</li>
              <li><Icon name="check" /> Give guests one link to book.</li>
            </ul>
          </div>
          <ProductPreview mode="owner" />
        </aside>
      </main>
    </>
  );
}
