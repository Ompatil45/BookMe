import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api, statusOf, type Booking, type Slot } from "../api";
import { Brand, SiteHeader } from "../components/SiteHeader";
import { Icon } from "../components/Icon";
import { BookingCalendar } from "../components/BookingCalendar";
import { appointmentMinutes, dateKey, formatDate, localZoneLabel, timeRange } from "../dates";

function BookingSummary({ slot }: { slot: Pick<Slot, "startsAt" | "endsAt"> }) {
  return <div className="booking-summary">
    <strong>{formatDate(dateKey(new Date(slot.startsAt)))}</strong>
    <span>{timeRange(slot.startsAt, slot.endsAt)}</span>
    <span>{localZoneLabel(new Date(slot.startsAt))}</span>
  </div>;
}

function downloadAppointment(booking: Booking, business: string) {
  const utc = (date: string) => new Date(date).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
  const title = (business ? `Appointment with ${business}` : "BookMe appointment")
    .replaceAll("\\", "\\\\").replace(/\r?\n/g, "\\n").replace(/([,;])/g, "\\$1");
  const contents = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//BookMe//Booking//EN", "BEGIN:VEVENT",
    `UID:${booking.id}@bookme`, `DTSTAMP:${utc(new Date().toISOString())}`,
    `DTSTART:${utc(booking.startsAt)}`, `DTEND:${utc(booking.endsAt)}`, `SUMMARY:${title}`,
    "END:VEVENT", "END:VCALENDAR", "",
  ].join("\r\n");
  const url = URL.createObjectURL(new Blob([contents], { type: "text/calendar;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "bookme-appointment.ics";
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function BookPage() {
  const [slots, setSlots] = useState<Slot[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [selectedDate, setSelectedDate] = useState("");
  const [selected, setSelected] = useState<Slot | null>(null);
  const [confirmation, setConfirmation] = useState<Booking | null>(null);
  const [business, setBusiness] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [invalid, setInvalid] = useState<{ name?: string; email?: string }>({});
  const heading = useRef<HTMLHeadingElement>(null);
  const moveFocus = useRef(false);

  const loadSlots = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setLoadError(false);
    try {
      const { data } = await api.get<Slot[]>("/slots", { signal });
      if (signal?.aborted) return;
      setSlots(data);
      if (data[0]) setBusiness(data[0].tenantName);
    } catch {
      if (!signal?.aborted) setLoadError(true);
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadSlots(controller.signal);
    return () => controller.abort();
  }, [loadSlots]);

  useEffect(() => {
    if (moveFocus.current) {
      heading.current?.focus();
      moveFocus.current = false;
    }
  }, [selected, confirmation]);

  const days = useMemo(() => {
    const groups = new Map<string, Slot[]>();
    for (const slot of slots) {
      const key = dateKey(new Date(slot.startsAt));
      const group = groups.get(key);
      if (group) group.push(slot);
      else groups.set(key, [slot]);
    }
    return groups;
  }, [slots]);

  const dates = [...days.keys()];
  const activeDate = days.has(selectedDate) ? selectedDate : (dates.find((date) => date >= selectedDate) ?? dates.at(-1) ?? "");
  const daySlots = days.get(activeDate) ?? [];
  const stage = confirmation ? 2 : selected ? 1 : 0;
  const appointment = confirmation ?? selected;

  async function book(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || busy) return;
    const messages: typeof invalid = {};
    if (!name.trim()) messages.name = "Enter your name.";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) messages.email = "Enter a valid email address.";
    setInvalid(messages);
    if (messages.name || messages.email) {
      event.currentTarget.querySelector<HTMLInputElement>(messages.name ? "#guest-name" : "#guest-email")?.focus();
      return;
    }
    setError("");
    setBusy(true);
    try {
      const { data } = await api.post<Booking>("/bookings", {
        slotId: selected.id, guestName: name.trim(), guestEmail: email.trim(),
      });
      moveFocus.current = true;
      setConfirmation(data);
      setSelected(null);
    } catch (failure) {
      const status = statusOf(failure);
      if (status === 409 || status === 404) {
        moveFocus.current = true;
        setSelected(null);
        setError("That time is no longer available. Your details are saved here. Choose another time.");
        await loadSlots();
      } else {
        setError(status === 400 ? "Check your name and email and try again." : "Could not confirm your booking. Try again.");
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <SiteHeader><Brand /><Link to="/login">Owner sign in</Link></SiteHeader>
      <main className="container page-space booking-layout" id="main-content">
        <header className="booking-cover">
          <span className="icon-tile"><Icon name="calendar" /></span>
          <div><h1>{business || "Book an appointment"}</h1><p>{business ? "Book an appointment" : "Choose an open time and confirm your details."}</p></div>
        </header>
        <ol className="booking-steps" aria-label="Booking progress">
          {["Date & time", "Your details", "Confirmed"].map((label, index) => <li key={label} aria-current={index === stage ? "step" : undefined}><span aria-hidden="true">{index < stage ? <Icon name="check" /> : index + 1}</span>{label}</li>)}
        </ol>
        <div className="booking-columns">
        <section className="card booking-card">
          {confirmation ? (
            <>
              <div className="confirmation-heading"><span className="checkmark" aria-hidden="true">✓</span><h2 ref={heading} tabIndex={-1}>You’re booked</h2></div>
              <p className="booking-guest">Your appointment for <strong>{name.trim()}</strong> is confirmed.</p>
              <div className="confirmed-time"><BookingSummary slot={confirmation} /><p className="hint booking-guest">{email.trim()}</p></div>
              <p className="hint">Need to change your appointment? Contact the business directly.</p>
              <div className="booking-actions">
                <button className="button" type="button" onClick={() => downloadAppointment(confirmation, business)}><Icon name="calendar" /> Add to calendar</button>
                <button className="text-button" type="button" onClick={() => {
                moveFocus.current = true;
                setConfirmation(null);
                setName("");
                setEmail("");
                void loadSlots();
                }}>Book another time</button>
              </div>
            </>
          ) : selected ? (
            <>
              <h2 ref={heading} tabIndex={-1}>Your details</h2>
              <p className="muted">Enter the name and email you want associated with this appointment.</p>
              <div className="confirmed-time"><BookingSummary slot={selected} /></div>
              <form className="guest-details" onSubmit={book} noValidate>
                <fieldset className="form-stack" disabled={busy}>
                  <div><label htmlFor="guest-name">Name</label><input id="guest-name" autoComplete="name" name="guestName" required value={name} aria-invalid={Boolean(invalid.name)} aria-describedby={invalid.name ? "guest-name-error" : undefined}
                    onChange={(event) => { setName(event.target.value); setInvalid((current) => ({ ...current, name: undefined })); }} />
                    {invalid.name && <p id="guest-name-error" className="field-error" role="alert">{invalid.name}</p>}</div>
                  <div><label htmlFor="guest-email">Email</label><input id="guest-email" autoComplete="email" name="guestEmail" type="email" required value={email} aria-invalid={Boolean(invalid.email)} aria-describedby={invalid.email ? "guest-email-error" : "guest-email-hint"}
                    onChange={(event) => { setEmail(event.target.value); setInvalid((current) => ({ ...current, email: undefined })); }} />
                    {invalid.email ? <p id="guest-email-error" className="field-error" role="alert">{invalid.email}</p> : <p className="hint field-hint" id="guest-email-hint">You’ll see your confirmation here after booking.</p>}</div>
                  {error && <div className="notice error" role="alert">{error}</div>}
                  <button className="button" type="submit">{busy ? "Confirming…" : "Confirm booking"}</button>
                  <button className="text-button" type="button" onClick={() => {
                    moveFocus.current = true;
                    setSelected(null);
                    setError("");
                  }}>Back to open times</button>
                </fieldset>
              </form>
            </>
          ) : (
            <>
              <h2 ref={heading} tabIndex={-1}>Choose a time</h2>
              <p className="muted">Times shown in {localZoneLabel(daySlots[0] ? new Date(daySlots[0].startsAt) : undefined)}.</p>
              {error && <div className="notice warning" role="alert">{error}</div>}
              {loading ? <div className="skeleton booking-loading" role="status"><span className="visually-hidden">Loading times…</span><span aria-hidden="true" /><span aria-hidden="true" /><span aria-hidden="true" /></div> : loadError ? (
                <div className="notice error" role="alert">Could not load available times. <button className="text-button" type="button" onClick={() => void loadSlots()}>Try again</button></div>
              ) : !activeDate ? <div className="empty-state booking-loading" role="status"><span className="icon-tile"><Icon name="calendar" /></span><strong>No open times right now.</strong><p>Check again when the business has published more appointments.</p><button className="button outline compact" type="button" onClick={() => void loadSlots()}>Check again</button></div> : (
                <div className="booking-picker">
                  <BookingCalendar dates={dates} selected={activeDate} onSelect={setSelectedDate} />
                  <div className="booking-times">
                  <h3 aria-live="polite">{formatDate(activeDate)}</h3>
                  <ul className="slot-list">
                    {daySlots.map((slot) => <li key={slot.id}>
                      <button type="button" className="slot-button" onClick={() => {
                        moveFocus.current = true;
                        setSelectedDate(activeDate);
                        setSelected(slot);
                        setError("");
                      }}>
                        <strong>{timeRange(slot.startsAt, slot.endsAt)}</strong><Icon name="arrow" />
                      </button>
                    </li>)}
                  </ul>
                  </div>
                </div>
              )}
            </>
          )}
        </section>
        <aside className="card booking-sidebar" aria-label="Appointment summary">
          <span className="icon-tile"><Icon name="clock" /></span>
          <h2>{confirmation ? "Appointment confirmed" : "Your appointment"}</h2>
          {appointment ? <>
            <BookingSummary slot={appointment} />
            <p className="hint">{appointmentMinutes(appointment.startsAt, appointment.endsAt)} minutes{confirmation && ` · ${email.trim()}`}</p>
          </> : <p className="muted">Choose a time to see it here before you confirm.</p>}
          <div className="booking-trust"><p className="icon-line"><Icon name="check" /> No account needed</p><p className="icon-line"><Icon name="shield" /> No payment details requested</p></div>
        </aside>
        </div>
        <section className="booking-help" aria-label="Booking questions">
          <details><summary>What timezone are the times in?</summary><p>The booking page uses your device’s timezone. It’s shown next to the available times and in your appointment summary.</p></details>
          <details><summary>How do I change my appointment?</summary><p>Contact the business directly to arrange a new time or cancel.</p></details>
        </section>
      </main>
    </>
  );
}
