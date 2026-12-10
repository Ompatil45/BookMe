import { Icon } from "./Icon";

const exampleDays = ["Mon", "Tue", "Wed", "Thu", "Fri"];
const exampleTimes = ["9:00 AM", "9:30 AM", "10:00 AM"];

export function ProductPreview({ mode }: { mode: "owner" | "guest" }) {
  const owner = mode === "owner";
  return (
    <figure className={`product-preview ${owner ? "product-preview-owner" : ""}`}>
      <div className="preview-browser" aria-hidden="true">
        <span className="preview-dots"><i /><i /><i /></span>
        <span>{owner ? "bookme / dashboard" : "bookme / book"}</span>
        <span>Preview</span>
      </div>
      <div className="product-preview-body" aria-hidden="true">
        <div className="preview-profile"><span className="icon-tile"><Icon name={owner ? "sliders" : "calendar"} /></span><div><strong>{owner ? "Availability" : "Demo Studio"}</strong><small>{owner ? "Weekly hours · 30 minute appointments" : "Book an appointment"}</small></div></div>
        {owner ? (
          <div className="preview-hours">
            <div><strong>Monday</strong><span>09:00–17:00</span><small>Open</small></div>
            <div><strong>Tuesday</strong><span>09:00–17:00</span><small>Open</small></div>
            <div><strong>Wednesday</strong><span>10:00–16:00</span><small>Open</small></div>
          </div>
        ) : (
          <>
            <div className="preview-week">{exampleDays.map((day, i) => <div className={i === 2 ? "preview-active" : ""} key={day}><small>{day}</small><strong>{14 + i}</strong></div>)}</div>
            <div className="preview-time">{exampleTimes.map((time, i) => i === 1 ? <strong key={time}>{time}</strong> : <span key={time}>{time}</span>)}</div>
          </>
        )}
        <div className="preview-result"><Icon name="check" /> {owner ? "Weekly hours saved" : "Wednesday at 9:30 AM"}</div>
      </div>
      <figcaption className="visually-hidden">{owner ? "Example owner screen with weekly hours and appointment length." : "Example guest screen with a date and open appointment times."}</figcaption>
    </figure>
  );
}
