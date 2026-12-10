import { useEffect, useState, type FormEvent } from "react";
import { Link, Navigate } from "react-router-dom";
import { api, connectionMessage, statusOf } from "../api";
import { useOwnerSession } from "../auth/OwnerSession";
import { Brand, SiteHeader } from "../components/SiteHeader";
import { ProductPreview } from "../components/ProductPreview";
import { Icon } from "../components/Icon";

export function AuthPage({ mode }: { mode: "signup" | "login" }) {
  const { state, authenticate } = useOwnerSession();
  const signup = mode === "signup";
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [ownerExists, setOwnerExists] = useState(false);
  const [checkingSetup, setCheckingSetup] = useState(signup);
  const [fields, setFields] = useState({ name: "", email: "", password: "" });
  const [invalid, setInvalid] = useState<Partial<Record<keyof typeof fields, string>>>({});

  useEffect(() => {
    if (!signup || state === "signed-in") return;
    const controller = new AbortController();
    const showForm = window.setTimeout(() => setCheckingSetup(false), 3_000);
    api.get<{ signupAvailable: boolean }>("/auth/setup", { signal: controller.signal })
      .then(({ data }) => {
        if (!controller.signal.aborted && data.signupAvailable === false) setOwnerExists(true);
      })
      .catch(() => {
        // Signup still checks the database if the setup request is unavailable.
      })
      .finally(() => {
        window.clearTimeout(showForm);
        if (!controller.signal.aborted) setCheckingSetup(false);
      });
    return () => {
      window.clearTimeout(showForm);
      controller.abort();
    };
  }, [signup, state]);

  function edit(field: keyof typeof fields, value: string) {
    setFields((current) => ({ ...current, [field]: value }));
    setInvalid((current) => ({ ...current, [field]: undefined }));
    setError("");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || ownerExists) return;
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
      else if (status === 409 && signup) {
        setOwnerExists(true);
        setFields({ name: "", email: "", password: "" });
      }
      else if (status === 400) setError("Check your details and try again.");
      else setError(connectionMessage(failure) ?? (signup ? "Could not create your account. Try again." : "Could not sign in. Try again."));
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
          <h1>{ownerExists ? "Owner setup complete" : signup ? "Create owner account" : "Owner sign in"}</h1>
          {checkingSetup ? (
            <div className="notice" role="status">
              Checking owner setup… <Link to="/login">Already the owner? Sign in</Link>
            </div>
          ) : ownerExists ? (
            <>
              <div className="notice warning" role="status">
                This workspace already has its one owner account. Use the email and password chosen during the original setup.
              </div>
              <div className="auth-switch"><Link to="/login" className="button">Go to owner sign in</Link></div>
            </>
          ) : (
            <>
              <p className="muted">{signup ? "Create the first and only owner account for this workspace." : "Use the email and password chosen when your owner account was created."}</p>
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
                  {error && <div className="notice error" role="alert">{error}</div>}
                  <button className="button" type="submit">
                    {busy ? (signup ? "Creating account…" : "Signing in…") : (signup ? "Create account" : "Sign in")}
                  </button>
                </fieldset>
              </form>
              <p className="auth-switch">{signup ? "Already the owner?" : "First-time setup?"}{" "}
                <Link to={signup ? "/login" : "/signup"}>{signup ? "Sign in" : "Check owner setup"}</Link>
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
