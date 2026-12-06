import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api, statusOf, type Booking, type Slot } from "../api";
import { Brand, SiteHeader } from "../components/SiteHeader";
import { dateKey, formatDate, localZoneLabel, timeRange } from "../dates";

function BookingSummary({ slot }: { slot: Pick<Slot, "startsAt" | "endsAt"> }) {
  return <div className="booking-summary">
    <strong>{formatDate(dateKey(new Date(slot.startsAt)))}</strong>
    <span>{timeRange(slot.startsAt, slot.endsAt)}</span>
    <span>{localZoneLabel(new Date(slot.startsAt))}</span>
  </div>;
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
  const dayIndex = dates.indexOf(activeDate);
  const daySlots = days.get(activeDate) ?? [];

  async function book(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || busy) return;
    if (!name.trim()) {
      setError("Enter your name.");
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
      <main className="narrow page-space">
        <div className="booking-heading"><h1>{business || "Book a time"}</h1>{business && <p className="muted">Book an appointment</p>}</div>
        <section className="card booking-card">
          {confirmation ? (
            <>
              <div className="confirmation-heading"><span className="checkmark" aria-hidden="true">✓</span><h2 ref={heading} tabIndex={-1}>You’re booked</h2></div>
              <BookingSummary slot={confirmation} />
              <p className="booking-guest"><strong>{name.trim()}</strong><br />{email.trim()}</p>
              <button className="text-button" type="button" onClick={() => {
                moveFocus.current = true;
                setConfirmation(null);
                setName("");
                setEmail("");
                void loadSlots();
              }}>Book another time</button>
            </>
          ) : selected ? (
            <>
              <h2 ref={heading} tabIndex={-1}>Your details</h2>
              <BookingSummary slot={selected} />
              <form onSubmit={book}>
                <fieldset className="form-stack" disabled={busy}>
                  <label>Name<input autoComplete="name" name="guestName" required value={name} onChange={(event) => setName(event.target.value)} /></label>
                  <label>Email<input autoComplete="email" name="guestEmail" type="email" required value={email} onChange={(event) => setEmail(event.target.value)} /></label>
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
              {loading ? <p role="status">Loading times…</p> : loadError ? (
                <div className="notice error" role="alert">Could not load available times. <button className="text-button" type="button" onClick={() => void loadSlots()}>Try again</button></div>
              ) : !activeDate ? <p className="notice" role="status">No open times right now.</p> : (
                <>
                  <div className="date-controls">
                    <button type="button" className="icon-button" aria-label="Previous available day" disabled={dayIndex <= 0} onClick={() => setSelectedDate(dates[dayIndex - 1])}>‹</button>
                    <select aria-label="Available date" value={activeDate} onChange={(event) => setSelectedDate(event.target.value)}>
                      {dates.map((date) => <option key={date} value={date}>{formatDate(date)}</option>)}
                    </select>
                    <button type="button" className="icon-button" aria-label="Next available day" disabled={dayIndex >= dates.length - 1} onClick={() => setSelectedDate(dates[dayIndex + 1])}>›</button>
                  </div>
                  <ul className="slot-list">
                    {daySlots.map((slot) => <li key={slot.id}>
                      <button type="button" className="slot-button" onClick={() => {
                        moveFocus.current = true;
                        setSelectedDate(activeDate);
                        setSelected(slot);
                        setError("");
                      }}>
                        <strong>{timeRange(slot.startsAt, slot.endsAt)}</strong><span>Choose <span aria-hidden="true">→</span></span>
                      </button>
                    </li>)}
                  </ul>
                </>
              )}
            </>
          )}
        </section>
        {!confirmation && <p className="booking-note">No account needed</p>}
      </main>
    </>
  );
}
