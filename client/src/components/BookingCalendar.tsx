import { formatDate, shiftDate } from "../dates";
import { Icon } from "./Icon";

const monthLabel = new Intl.DateTimeFormat(undefined, { timeZone: "UTC", month: "long", year: "numeric" });
const weekdayLabels = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function shiftMonth(month: string, offset: number) {
  const date = new Date(`${month}-01T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + offset);
  return date.toISOString().slice(0, 7);
}

export function BookingCalendar({ dates, selected, onSelect }: { dates: string[]; selected: string; onSelect: (date: string) => void }) {
  const month = selected.slice(0, 7);
  const first = `${month}-01`;
  const start = new Date(`${first}T00:00:00Z`);
  const before = (start.getUTCDay() + 6) % 7;
  const nextMonth = shiftMonth(month, 1);
  const last = Number(shiftDate(`${nextMonth}-01`, -1).slice(-2));
  const available = new Set(dates);
  const previousAvailable = dates.findLast((date) => date.slice(0, 7) < month);
  const nextAvailable = dates.find((date) => date.slice(0, 7) > month);

  return (
    <section className="booking-calendar" aria-label="Appointment calendar">
      <div className="calendar-heading">
        <button className="icon-action" type="button" aria-label="Previous month with availability" disabled={!previousAvailable} onClick={() => previousAvailable && onSelect(previousAvailable)}><Icon name="previous" /></button>
        <strong aria-live="polite">{monthLabel.format(start)}</strong>
        <button className="icon-action" type="button" aria-label="Next month with availability" disabled={!nextAvailable} onClick={() => nextAvailable && onSelect(nextAvailable)}><Icon name="next" /></button>
      </div>
      <div className="calendar-grid">
        {weekdayLabels.map((day) => <span className="calendar-weekday" key={day}>{day}</span>)}
        {Array.from({ length: before }, (_, index) => <span key={`blank-${index}`} aria-hidden="true" />)}
        {Array.from({ length: last }, (_, index) => {
          const day = shiftDate(first, index);
          const open = available.has(day);
          return <button className="calendar-day" aria-label={open ? formatDate(day) : `${formatDate(day)}, unavailable`}
            aria-pressed={open ? selected === day : undefined} key={day} disabled={!open} type="button" onClick={() => onSelect(day)}>{index + 1}</button>;
        })}
      </div>
      <p className="calendar-legend hint"><span /> Dates with open times</p>
    </section>
  );
}
