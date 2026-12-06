import { Link } from "react-router-dom";
import { Brand, SiteHeader } from "../components/SiteHeader";

export function HomePage() {
  return (
    <>
      <SiteHeader>
        <Brand />
        <nav className="header-nav" aria-label="Main navigation">
          <Link to="/book">Book a time</Link>
          <Link className="button outline compact" to="/login">Owner sign in</Link>
        </nav>
      </SiteHeader>
      <main className="home">
        <section className="hero" aria-labelledby="hero-title">
          <div className="hero-copy">
            <h1 id="hero-title">Make time for <em>what matters.</em></h1>
            <p>BookMe lets businesses share their availability and guests book an appointment in a few taps.</p>
            <div className="hero-actions">
              <Link className="button" to="/book">Book a time <span aria-hidden="true">→</span></Link>
              <Link className="button outline" to="/login">Manage availability</Link>
            </div>
            <p className="hero-note">Guests can book without an account.</p>
          </div>
          <div className="hero-visual" aria-hidden="true">
            <div className="preview card">
              <div className="preview-header"><span className="brand-mark"><span /></span><div><strong>Demo Studio</strong><small>Appointment booking</small></div></div>
              <div className="preview-content">
                <h2>Choose a time</h2>
                <div className="preview-week">
                  {[[ "Mon", "12" ], [ "Tue", "13" ], [ "Wed", "14" ], [ "Thu", "15" ], [ "Fri", "16" ]].map(([day, date]) => (
                    <div key={day} className={date === "14" ? "preview-active" : ""}><small>{day}</small><strong>{date}</strong></div>
                  ))}
                </div>
                <div className="preview-time"><span>9:00 AM</span><span>9:30 AM</span><strong>10:00 AM</strong></div>
              </div>
            </div>
            <div className="preview-confirm"><span className="checkmark">✓</span><div><strong>You’re booked</strong><small>Wednesday at 10:00 AM</small></div></div>
          </div>
        </section>
        <section className="home-paths" aria-label="How BookMe works">
          <div><h2>For guests</h2><p>Pick an open time, enter your name and email, and confirm.</p></div>
          <div><h2>For business owners</h2><p>Set your weekly hours and create times guests can book.</p></div>
        </section>
      </main>
    </>
  );
}
