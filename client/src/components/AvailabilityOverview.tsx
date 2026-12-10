import { useEffect, useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { api, type Availability, type Slot } from "../api";
import { appointmentMinutes, dateKey, formatDate, shiftDate, timeRange } from "../dates";
import { Icon, type IconName } from "./Icon";

const pageSize = 8;
const shortDate = new Intl.DateTimeFormat(undefined, { timeZone: "UTC", month: "short", day: "numeric" });

function Metric({ icon, label, value, detail }: { icon: IconName; label: string; value: string | number; detail: string }) {
  return <article className="card metric-card"><span className="icon-tile"><Icon name={icon} /></span><h3>{label}</h3><strong>{value}</strong><p>{detail}</p></article>;
}

export default function AvailabilityOverview({ availability, revision }: { availability: Availability; revision: number }) {
  const [slots, setSlots] = useState<Slot[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [range, setRange] = useState(7);
  const [period, setPeriod] = useState("all");
  const [search, setSearch] = useState("");
  const [ascending, setAscending] = useState(true);
  const [page, setPage] = useState(0);
  const { rules, slotMinutes, timezone } = availability;
  const today = dateKey(new Date(), timezone);

  useEffect(() => {
    const controller = new AbortController();
    api.get<Slot[]>("/slots", { signal: controller.signal }).then(({ data }) => {
      if (!controller.signal.aborted) {
        setSlots(data);
        setFailed(false);
      }
    }).catch(() => {
      if (!controller.signal.aborted) setFailed(true);
    });
    return () => controller.abort();
  }, [revision, attempt]);

  const open = useMemo(() => (slots ?? []).map((slot) => {
    const day = dateKey(new Date(slot.startsAt), timezone);
    return { ...slot, day, label: formatDate(day), time: timeRange(slot.startsAt, slot.endsAt, timezone) };
  }), [slots, timezone]);
  const scheduledToday = open.filter((slot) => slot.day === today);
  const daily = Array.from({ length: range }, (_, i) => {
    const day = shiftDate(today, i);
    return { label: shortDate.format(new Date(`${day}T00:00:00Z`)), times: 0, day };
  });
  const counts = new Map(daily.map((entry) => [entry.day, entry]));
  for (const slot of open) {
    const entry = counts.get(slot.day);
    if (entry) entry.times += 1;
  }
  const totalInRange = daily.reduce((total, entry) => total + entry.times, 0);
  const openDays = rules.length;
  const closedDays = 7 - openDays;
  const weeklyMinutes = rules.reduce((total, rule) => total + rule.endMin - rule.startMin, 0);
  const weeklyHours = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }).format(weeklyMinutes / 60);
  const distribution = [
    { name: "Open", value: openDays, fill: "var(--accent)" },
    { name: "Closed", value: closedDays, fill: "#b7ccbd" },
  ].filter(({ value }) => value > 0);
  const limit = period === "today" ? today : shiftDate(today, 6);
  const term = search.trim().toLowerCase();
  const matches = open.filter(({ day, label, time }) => (period === "all" || (day >= today && day <= limit)) &&
    `${day} ${label} ${time}`.toLowerCase().includes(term));
  if (!ascending) matches.reverse();
  const pages = Math.max(1, Math.ceil(matches.length / pageSize));
  const currentPage = Math.min(page, pages - 1);
  const visible = matches.slice(currentPage * pageSize, (currentPage + 1) * pageSize);

  return (
    <>
      <section className="workspace-section" id="overview" tabIndex={-1} aria-labelledby="overview-title">
        <div className="workspace-section-heading"><div><h2 id="overview-title">Schedule overview</h2><p className="muted">Saved weekly hours and the times guests can book.</p></div></div>
        <div className="metric-grid">
          <Metric icon="calendar" label="Open times" value={failed ? "—" : slots ? open.length : "…"} detail="Published and available" />
          <Metric icon="check" label="Open days" value={`${openDays} / 7`} detail="Based on saved hours" />
          <Metric icon="sliders" label="Weekly hours" value={weeklyHours} detail="Across all open days" />
          <Metric icon="clock" label="Appointment length" value={`${slotMinutes} min`} detail="For newly published times" />
        </div>
        <div className="overview-visuals">
          <article className="card overview-panel">
            <div className="section-heading"><h3>Open times by day</h3><label className="chart-range"><span className="visually-hidden">Chart date range</span><select value={range} onChange={(event) => setRange(Number(event.target.value))}><option value={7}>Next 7 days</option><option value={14}>Next 14 days</option></select></label></div>
            {failed ? <p className="hint">Availability could not be loaded.</p> : slots === null ? <p className="hint" role="status">Loading published times…</p> : <>
              <p className="hint">{totalInRange} open {totalInRange === 1 ? "time" : "times"} over the next {range} days</p>
              {totalInRange === 0 ? <div className="empty-state chart-empty"><Icon name="calendar" /><p>Publish times to see how they’re spread across the week.</p></div> :
                <div className="chart-area" aria-label="Bar chart of open times by day" role="img">
                  <ResponsiveContainer width="100%" height={210} minWidth={0}>
                    <BarChart data={daily} margin={{ top: 8, right: 8, bottom: 0, left: -18 }} accessibilityLayer={false}>
                      <CartesianGrid vertical={false} stroke="var(--line)" />
                      <XAxis dataKey="label" tick={{ fill: "var(--muted)", fontSize: 11 }} axisLine={false} tickLine={false} minTickGap={16} />
                      <YAxis allowDecimals={false} tick={{ fill: "var(--muted)", fontSize: 11 }} axisLine={false} tickLine={false} />
                      <Tooltip cursor={{ fill: "var(--wash)" }} />
                      <Bar dataKey="times" name="Open times" fill="var(--accent)" radius={[4, 4, 0, 0]} maxBarSize={34} isAnimationActive={false} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>}
              {totalInRange > 0 && <details className="chart-values"><summary>View daily counts</summary><ul>{daily.map(({ day, label, times }) => <li key={day}>{label}<strong>{times}</strong></li>)}</ul></details>}
            </>}
          </article>
          <article className="card overview-panel distribution-panel">
            <h3>Week at a glance</h3>
            <div className="donut-area" aria-hidden="true">
              <ResponsiveContainer width="100%" height={145} minWidth={0}>
                <PieChart accessibilityLayer={false}><Pie data={distribution} dataKey="value" innerRadius={46} outerRadius={62} stroke="none" isAnimationActive={false} /></PieChart>
              </ResponsiveContainer>
              <strong>{openDays}/7</strong>
            </div>
            <dl className="donut-legend"><div><dt><span />Open days</dt><dd>{openDays}</dd></div><div><dt><span />Closed days</dt><dd>{closedDays}</dd></div></dl>
          </article>
        </div>
      </section>
      <section className="workspace-section" id="published-times" tabIndex={-1} aria-labelledby="published-title">
        <div className="workspace-section-heading"><div><h2 id="published-title">Published times</h2><p className="muted">Open appointments shown in {timezone.replaceAll("_", " ")}.</p></div></div>
        <div className="published-layout">
          <article className="card overview-panel">
            <div className="published-controls">
              <label htmlFor="schedule-search">Find a date or time<input id="schedule-search" type="search" value={search} placeholder="e.g. Tuesday or 9:30" onChange={(event) => { setSearch(event.target.value); setPage(0); }} /></label>
              <label>Show<select value={period} onChange={(event) => { setPeriod(event.target.value); setPage(0); }}><option value="all">Upcoming</option><option value="today">Today</option><option value="week">Next 7 days</option></select></label>
            </div>
            {failed ? <div className="notice error" role="alert">Could not load published times. <button className="text-button" type="button" onClick={() => { setFailed(false); setSlots(null); setAttempt((value) => value + 1); }}>Try again</button></div>
              : slots === null ? <div className="skeleton" role="status"><span className="visually-hidden">Loading published times…</span><span aria-hidden="true" /><span aria-hidden="true" /><span aria-hidden="true" /></div>
              : visible.length > 0 ? <>
                <table className="published-table">
                  <thead><tr><th scope="col" aria-sort={ascending ? "ascending" : "descending"}><button className="text-button" type="button" onClick={() => { setAscending(!ascending); setPage(0); }}>Date {ascending ? "↑" : "↓"}</button></th><th scope="col">Time</th><th scope="col">Length</th><th scope="col">Status</th></tr></thead>
                  <tbody>{visible.map((slot) => <tr key={slot.id}><td>{slot.label}</td><td>{slot.time}</td><td>{appointmentMinutes(slot.startsAt, slot.endsAt)} min</td><td><span className="status-pill">Open</span></td></tr>)}</tbody>
                </table>
                <div className="table-pages">
                  <p className="hint" role="status">{currentPage * pageSize + 1}–{Math.min((currentPage + 1) * pageSize, matches.length)} of {matches.length}</p>
                  <div><button className="icon-action" type="button" aria-label="Previous page" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}><Icon name="previous" /></button><button className="icon-action" type="button" aria-label="Next page" disabled={currentPage >= pages - 1} onClick={() => setPage(currentPage + 1)}><Icon name="next" /></button></div>
                </div>
              </> : <div className="empty-state"><span className="icon-tile"><Icon name="calendar" /></span><strong>{open.length ? "No times match these filters" : "No published times yet"}</strong><p>{open.length ? "Clear the search or choose a different date range." : "Save your weekly hours and publish the dates you want guests to book."}</p>
                {open.length ? <button className="button outline compact" type="button" onClick={() => { setSearch(""); setPeriod("all"); setPage(0); }}>Clear filters</button> : <a className="button outline compact" href="#weekly-hours">Set weekly hours</a>}</div>}
          </article>
          <article className="card overview-panel today-panel">
            <h3>Open today</h3><p className="hint">{formatDate(today)}</p>
            {failed || slots === null ? <p className="muted">{failed ? "Times unavailable." : "Loading today’s times…"}</p> : !scheduledToday.length ? <p className="muted">No open times left today.</p> :
              <ul>{scheduledToday.slice(0, 4).map((slot) => <li key={slot.id}><Icon name="clock" />{slot.time}</li>)}</ul>}
            {scheduledToday.length > 4 && <button className="text-button" type="button" onClick={() => { setSearch(""); setPeriod("today"); setPage(0); document.getElementById("schedule-search")?.focus(); }}>View all {scheduledToday.length} times</button>}
          </article>
        </div>
      </section>
    </>
  );
}
