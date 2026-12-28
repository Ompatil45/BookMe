import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { Link, Navigate } from "react-router-dom";
import { connectionMessage, statusOf, type Availability, type DateRange, type Owner, type SlotMinutes } from "../api";
import { useOwnerSession } from "../auth/OwnerSession";
import { Brand } from "../components/SiteHeader";
import { Icon, type IconName } from "../components/Icon";
import AvailabilityOverview from "../components/AvailabilityOverview";
import { dateKey, shiftDate } from "../dates";

const weekdays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const durations: SlotMinutes[] = [15, 30, 45, 60];
const zoneOptions = ["UTC", ...(Intl.supportedValuesOf?.("timeZone") ?? [])];
const workspaceLinks: { id: string; label: string; icon: IconName }[] = [
  { id: "weekly-hours", label: "Availability", icon: "sliders" },
  { id: "published-times", label: "Published times", icon: "calendar" },
  { id: "overview", label: "Overview", icon: "overview" },
];

function dismissMenu(event: KeyboardEvent<HTMLDetailsElement>) {
  if (event.key !== "Escape") return;
  event.currentTarget.open = false;
  event.currentTarget.querySelector("summary")?.focus();
}
type Day = { weekday: number; open: boolean; start: string; end: string };

function timeValue(minute: number) {
  return `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
}

function readTime(value: string) {
  if (value.trim() === "24:00") return 1440;
  if (!/^([01]?\d|2[0-3]):[0-5]\d$/.test(value.trim())) return NaN;
  const [hour, minute] = value.trim().split(":").map(Number);
  return hour * 60 + minute;
}

function makeDays(availability: Availability): Day[] {
  return weekdays.map((_, weekday) => {
    const rule = availability.rules.find((item) => item.weekday === weekday);
    return { weekday, open: Boolean(rule), start: timeValue(rule?.startMin ?? 540), end: timeValue(rule?.endMin ?? 1020) };
  });
}

function nextWeek(timezone: string): DateRange {
  const from = dateKey(new Date(), timezone);
  return { from, to: shiftDate(from, 6) };
}

function validZone(timezone: string) {
  if (!timezone || /^[+-]/.test(timezone)) return false;
  try {
    new Intl.DateTimeFormat(undefined, { timeZone: timezone });
    return true;
  } catch {
    return false;
  }
}

function DashboardForms({ initial, sessionReady, onSaved, onGenerated }: {
  initial: Availability;
  sessionReady: boolean;
  onSaved: (value: Availability) => void;
  onGenerated: (count: number) => void;
}) {
  const { saveAvailability, generateSlots } = useOwnerSession();
  const [saved, setSaved] = useState(initial);
  const [timezone, setTimezone] = useState(initial.timezone);
  const [slotMinutes, setSlotMinutes] = useState(initial.slotMinutes);
  const [days, setDays] = useState(() => makeDays(initial));
  const [range, setRange] = useState(() => nextWeek(initial.timezone));
  const [busy, setBusy] = useState<"saving" | "generating" | null>(null);
  const [saveError, setSaveError] = useState("");
  const [showErrors, setShowErrors] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const [generateError, setGenerateError] = useState("");
  const [created, setCreated] = useState<number | null>(null);
  const generationHeading = useRef<HTMLHeadingElement>(null);

  const rules = days.filter((day) => day.open).map((day) => ({
    weekday: day.weekday, startMin: readTime(day.start), endMin: readTime(day.end),
  }));
  const cleanedZone = timezone.trim();
  const zoneError = validZone(cleanedZone) ? "" : "Enter a valid timezone, such as Asia/Kolkata.";
  const dayErrors = new Map<number, string>();
  for (const { weekday, startMin, endMin } of rules) {
    if (!Number.isFinite(startMin) || startMin === 1440 || !Number.isFinite(endMin)) {
      dayErrors.set(weekday, "Enter times in HH:MM format.");
    } else if (endMin <= startMin) {
      dayErrors.set(weekday, "End time must be after start time.");
    }
  }
  const changed = cleanedZone !== saved.timezone || slotMinutes !== saved.slotMinutes ||
    JSON.stringify(rules) !== JSON.stringify(saved.rules);
  const today = dateKey(new Date(), saved.timezone);

  function editDay(weekday: number, changes: Partial<Day>) {
    setDays((current) => current.map((day) => day.weekday === weekday ? { ...day, ...changes } : day));
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !changed || !sessionReady) return;
    setShowErrors(true);
    setSaveError("");
    if (zoneError || dayErrors.size) {
      setSaveError("Check the highlighted fields and try again.");
      return;
    }
    setBusy("saving");
    try {
      const document = await saveAvailability({ timezone: cleanedZone, slotMinutes, rules });
      if (document.timezone !== saved.timezone) setRange(nextWeek(document.timezone));
      setSaved(document);
      setTimezone(document.timezone);
      setSlotMinutes(document.slotMinutes);
      setDays(makeDays(document));
      setJustSaved(true);
      setCreated(null);
      setGenerateError("");
      setShowErrors(false);
      onSaved(document);
    } catch (error) {
      setSaveError(connectionMessage(error) ?? "Could not save changes. Try again.");
    } finally {
      setBusy(null);
    }
  }

  function editRange(changes: Partial<DateRange>) {
    setRange((current) => {
      const next = { ...current, ...changes };
      if (changes.from && (next.to < changes.from || next.to > shiftDate(changes.from, 13))) {
        next.to = shiftDate(changes.from, 6);
      }
      return next;
    });
    setGenerateError("");
    setCreated(null);
  }

  async function generate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || changed || !saved.rules.length || !sessionReady) return;
    setGenerateError("");
    setCreated(null);
    if (!range.from || !range.to || range.from < today || range.to < range.from || range.to > shiftDate(range.from, 13)) {
      setGenerateError("Choose a range of 1 to 14 days starting today or later.");
      return;
    }
    setBusy("generating");
    try {
      const result = await generateSlots(range);
      setCreated(result.created);
      onGenerated(result.created);
    } catch (error) {
      setGenerateError(connectionMessage(error) ?? (statusOf(error) === 400
        ? "Choose a range of 1 to 14 days."
        : "Could not create bookable times. Try again."));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="dashboard-grid">
      <section className="card dashboard-card">
        <div className="section-heading"><h3>Weekly hours</h3><span className={changed ? "status-pill pending" : "status-pill"}>{changed ? "Unsaved changes" : "All changes saved"}</span></div>
        <form onSubmit={save} noValidate>
          <fieldset className="form-stack" disabled={Boolean(busy) || !sessionReady}>
            <div className="settings-grid">
              <div>
                <label htmlFor="business-timezone">Business timezone</label>
                <input id="business-timezone" list="timezones" value={timezone} onChange={(event) => setTimezone(event.target.value)}
                  aria-invalid={showErrors && Boolean(zoneError)} aria-describedby={showErrors && zoneError ? "zone-error" : undefined} />
                <datalist id="timezones">{[...new Set([initial.timezone, ...zoneOptions])].map((zone) => <option key={zone} value={zone} />)}</datalist>
                {showErrors && zoneError && <p className="field-error" id="zone-error">{zoneError}</p>}
              </div>
              <fieldset className="durations">
                <legend>Appointment length</legend>
                <div className="segments">{durations.map((minutes) => <label key={minutes}>
                  <input type="radio" name="duration" checked={slotMinutes === minutes} onChange={() => setSlotMinutes(minutes)} />
                  <span>{minutes} min</span>
                </label>)}</div>
              </fieldset>
            </div>
            <p className="hint">Use 24-hour time, such as 09:00 or 17:30. Use 24:00 for the end of the day.</p>
            <div className="week-table">
              <div className="week-head" aria-hidden="true"><span>Day</span><span>Open</span><span>From</span><span>To</span></div>
              {[1, 2, 3, 4, 5, 6, 0].map((weekday) => {
                const day = days[weekday];
                const label = weekdays[weekday];
                const error = showErrors ? dayErrors.get(weekday) : undefined;
                return <div className="week-row" key={weekday}>
                  <span className="weekday"><span>{label}</span><span aria-hidden="true">{label.slice(0, 3)}</span></span>
                  <label className="switch">
                    <input type="checkbox" role="switch" aria-label={`${label} open`} checked={day.open} onChange={(event) => editDay(weekday, { open: event.target.checked })} />
                    <span aria-hidden="true" />
                  </label>
                  {day.open ? <>
                    <input aria-label={`${label} start time`} value={day.start} onChange={(event) => editDay(weekday, { start: event.target.value })}
                      aria-invalid={Boolean(error)} aria-describedby={error ? `hours-error-${weekday}` : undefined} />
                    <input aria-label={`${label} end time`} value={day.end} onChange={(event) => editDay(weekday, { end: event.target.value })}
                      aria-invalid={Boolean(error)} aria-describedby={error ? `hours-error-${weekday}` : undefined} />
                  </> : <span className="closed">Closed</span>}
                  {error && <p className="field-error row-error" id={`hours-error-${weekday}`}>{error}</p>}
                </div>;
              })}
            </div>
            {saveError && <div className="notice error" role="alert">{saveError}</div>}
            <div className="save-footer">
              <button className={changed ? "button" : "button outline"} type="submit" disabled={!changed}>{busy === "saving" ? "Saving…" : "Save changes"}</button>
            </div>
          </fieldset>
        </form>
        {justSaved && !changed && <div className="notice success save-result" role="status">
          <strong>Weekly hours saved.</strong>
          {saved.rules.length > 0 && <button className="text-button" type="button" onClick={() => generationHeading.current?.focus()}>Go to create bookable times ↓</button>}
        </div>}
      </section>
      <section className="card dashboard-card generate-card" aria-labelledby="generate-heading">
        <h3 id="generate-heading" ref={generationHeading} tabIndex={-1}>Create bookable times</h3>
        <p className="muted">Publish times from your saved weekly hours in <strong>{saved.timezone}</strong>.</p>
        <form onSubmit={generate} noValidate>
          <fieldset className="form-stack" disabled={Boolean(busy) || !sessionReady}>
            <div className="date-grid">
              <label>From<input type="date" value={range.from} min={today} onChange={(event) => editRange({ from: event.target.value })} /></label>
              <label>To<input type="date" value={range.to} min={range.from || today} max={range.from ? shiftDate(range.from, 13) : undefined} onChange={(event) => editRange({ to: event.target.value })} /></label>
            </div>
            <div className="section-heading"><button className="button outline compact" type="button" onClick={() => editRange(nextWeek(saved.timezone))}>Next 7 days</button><span className="hint">Up to 14 days</span></div>
            {changed && <p className="hint">Save your changes to continue.</p>}
            {!changed && !saved.rules.length && <p className="hint">Open and save at least one day to continue.</p>}
            {generateError && <div className="notice error" role="alert">{generateError}</div>}
            <button className="button" type="submit" disabled={changed || !saved.rules.length}>{busy === "generating" ? "Creating times…" : "Create bookable times"}</button>
          </fieldset>
        </form>
        {created !== null && !changed && <div className="notice success generation-result" role="status">
          <strong>{created === 0 ? "No new times created" : `${created} new ${created === 1 ? "time" : "times"} created`}</strong>
          <p>{created === 0 ? "These dates may already have times, or the saved hours may contain no future openings. Try another range." : "Guests can now book these times."}</p>
          <Link to="/book">View booking page →</Link>
        </div>}
      </section>
    </div>
  );
}

export function DashboardPage() {
  const { state, retry, getOwner, getAvailability, signOut } = useOwnerSession();
  const [data, setData] = useState<{ owner: Owner; availability: Availability } | null>(null);
  const [loadError, setLoadError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState(false);
  const [compact, setCompact] = useState(false);
  const [mobileNav, setMobileNav] = useState(false);
  const [active, setActive] = useState("weekly-hours");
  const [slotRevision, setSlotRevision] = useState(0);
  const [activity, setActivity] = useState<string[]>([]);
  const [shareStatus, setShareStatus] = useState("");
  const bookingLink = new URL("/book", window.location.origin).href;

  useEffect(() => {
    if (state !== "signed-in" || data) return;
    const controller = new AbortController();
    getOwner(controller.signal).then(async (owner) => {
      const availability = await getAvailability(controller.signal);
      if (!controller.signal.aborted) setData({ owner, availability });
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) setLoadError(connectionMessage(error) ?? "Could not load availability.");
    });
    return () => controller.abort();
  }, [state, data, attempt, getOwner, getAvailability]);

  async function logout() {
    setLoggingOut(true);
    setLogoutError(false);
    try {
      await signOut();
    } catch {
      setLogoutError(true);
    } finally {
      setLoggingOut(false);
    }
  }

  function goTo(section: string) {
    const destination = section === "schedule-search" ? "published-times" : section;
    setActive(destination);
    setMobileNav(false);
    document.getElementById(section)?.focus({ preventScroll: true });
    document.getElementById(destination)?.scrollIntoView({ block: "start" });
  }

  function recordActivity(message: string) {
    setActivity((previous) => [message, ...previous].slice(0, 3));
  }

  async function shareBookingPage() {
    try {
      await navigator.clipboard.writeText(bookingLink);
      setShareStatus("Booking link copied.");
    } catch {
      setShareStatus("Copy the booking link from the field below.");
    }
  }

  if (state === "signed-out") return <Navigate to="/login" replace />;

  return (
    <div className={`workspace ${compact ? "workspace-compact" : ""}`}>
      <a className="button skip-link" href="#main-content">Skip to content</a>
      <aside className={`workspace-sidebar ${mobileNav ? "sidebar-visible" : ""}`} id="workspace-sidebar">
        <div className="sidebar-brand"><Brand /><button className="icon-action collapse-sidebar" aria-controls="workspace-sidebar" aria-label={compact ? "Expand sidebar" : "Collapse sidebar"} aria-expanded={!compact} type="button" onClick={() => setCompact(!compact)}><Icon name="panel" /></button></div>
        {data && <nav aria-label="Workspace" className="workspace-links">
          <p>Workspace</p>
          {workspaceLinks.map(({ id, label, icon }) => <a key={id} href={`#${id}`} aria-label={label} title={label} aria-current={active === id ? "location" : undefined}
            onClick={(event) => { event.preventDefault(); goTo(id); }}><Icon name={icon} /><span>{label}</span></a>)}
          <p>Guest page</p>
          <Link to="/book" aria-label="View booking page" title="View booking page"><Icon name="link" /><span>View booking page</span></Link>
        </nav>}
      </aside>
      <div className="workspace-body">
        <header className="workspace-top">
          <div className="workspace-top-inner">
            <button type="button" className="icon-action mobile-sidebar-button" aria-label={mobileNav ? "Close workspace navigation" : "Open workspace navigation"} aria-expanded={mobileNav}
              aria-controls="workspace-sidebar" onClick={() => setMobileNav((open) => !open)}><Icon name={mobileNav ? "close" : "menu"} /></button>
            <nav className="workspace-breadcrumb" aria-label="Breadcrumb"><span>Workspace</span><Icon name="next" /><strong aria-current="page">Availability</strong></nav>
            {data && <button type="button" className="button outline compact workspace-search" aria-label="Search schedule" onClick={() => goTo("schedule-search")}><Icon name="search" /><span>Search schedule</span></button>}
            {state === "signed-in" && <>
              <details className="workspace-menu" name="workspace-popover" onKeyDown={dismissMenu}>
                <summary className="icon-action" aria-label="Workspace activity" title="Workspace activity"><Icon name="bell" /></summary>
                <div className="card workspace-dropdown"><strong>Session activity</strong>
                  {activity.length ? <ul>{activity.map((item, i) => <li key={`${i}-${item}`}>{item}</li>)}</ul> : <p className="muted">Updates appear here after you save or publish.</p>}
                </div>
              </details>
              <details className="workspace-menu" name="workspace-popover" onKeyDown={dismissMenu}>
                <summary className="person-avatar" aria-label="Owner account" title="Owner account">{data?.owner.email.slice(0, 2).toUpperCase() ?? "OW"}</summary>
                <div className="card workspace-dropdown">
                  <strong>Owner account</strong>{data && <p className="owner-email">{data.owner.email}</p>}
                  <button className="button outline compact" type="button" disabled={loggingOut} onClick={() => void logout()}>{loggingOut ? "Signing out…" : "Sign out"}</button>
                </div>
              </details>
            </>}
          </div>
        </header>
        <main className="dashboard page-space" id="main-content" tabIndex={-1}>
          <div className="dashboard-heading">
            <div><h1>Availability workspace</h1><p className="muted">Manage your schedule and see what guests can book.</p></div>
            {data && <button className="button" type="button" onClick={() => goTo("weekly-hours")}>Edit weekly hours <Icon name="arrow" /></button>}
          </div>
          {logoutError && <div className="notice error" role="alert">Could not sign out. Try again.</div>}
          {state === "unavailable" && <div className="notice error" role="alert">Could not restore your session. <button className="text-button" type="button" onClick={() => void retry()}>Try again</button> or <Link to="/login">sign in again</Link>.</div>}
          {data ? <div className="workspace-content">
            <section id="weekly-hours" className="workspace-section" tabIndex={-1} aria-labelledby="hours-title">
              <div className="workspace-section-heading"><div><h2 id="hours-title">Availability settings</h2><p className="muted">Set your working hours, then publish a date range.</p></div></div>
              <DashboardForms initial={data.availability} sessionReady={state === "signed-in" && !loggingOut}
                onSaved={(availability) => {
                  setData((previous) => previous && { ...previous, availability });
                  recordActivity("Weekly hours saved.");
                }}
                onGenerated={(count) => {
                  setSlotRevision((value) => value + 1);
                  recordActivity(count ? `${count} ${count === 1 ? "time" : "times"} published.` : "Publishing complete. No new times added.");
                }} />
            </section>
            <AvailabilityOverview availability={data.availability} revision={slotRevision}>
              <section className="card workspace-share">
                <div><h2>Share your booking page</h2><p className="muted">Send this link to guests so they can choose an open time.</p></div>
                <div className="booking-actions"><button type="button" className="button outline" onClick={() => void shareBookingPage()}><Icon name="link" /> Copy booking link</button><Link to="/book">Open booking page</Link></div>
                {shareStatus && <p className="hint" role="status">{shareStatus}</p>}
                {shareStatus.startsWith("Copy the") && <input aria-label="Public booking link" value={bookingLink} readOnly onFocus={(event) => event.target.select()} />}
              </section>
            </AvailabilityOverview>
          </div> : state === "unavailable" ? null
            : loadError ? <div className="notice error" role="alert">{loadError} <button className="text-button" type="button" onClick={() => { setLoadError(""); setAttempt((value) => value + 1); }}>Try again</button></div>
            : <div className="card overview-panel skeleton" role="status"><p>{state === "loading" ? "Restoring your session…" : "Loading availability…"}</p><span aria-hidden="true" /><span aria-hidden="true" /><span aria-hidden="true" /></div>}
        </main>
      </div>
    </div>
  );
}
