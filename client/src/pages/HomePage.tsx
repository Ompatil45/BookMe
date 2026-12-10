import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Icon } from "../components/Icon";
import { ProductPreview } from "../components/ProductPreview";
import { Brand, SiteHeader } from "../components/SiteHeader";
import { exampleQuotes, features, questions, setupSteps } from "../data/landing";

const navigation = [
  ["Features", "#features"], ["How it works", "#how-it-works"], ["Pricing", "#pricing"], ["FAQ", "#faq"],
];

export function HomePage() {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);

  return (
    <>
      <a className="button skip-link" href="#main-content">Skip to content</a>
      <SiteHeader className="landing-header">
        <Brand />
        <button type="button" ref={menuButton} className="icon-action landing-menu-button" aria-label={menuOpen ? "Close menu" : "Open menu"}
          aria-controls="landing-navigation" aria-expanded={menuOpen} onClick={() => setMenuOpen((open) => !open)}>
          <Icon name={menuOpen ? "close" : "menu"} />
        </button>
        <nav className={`landing-nav ${menuOpen ? "is-open" : ""}`} id="landing-navigation" aria-label="Main navigation"
          onKeyDown={(event) => { if (event.key === "Escape" && menuOpen) { setMenuOpen(false); menuButton.current?.focus(); } }}>
          {navigation.map(([label, href]) => <a key={href} href={href} onClick={() => setMenuOpen(false)}>{label}</a>)}
          <div className="landing-nav-actions"><Link to="/login">Log in</Link><Link className="button compact" to="/signup">Get Started</Link></div>
        </nav>
      </SiteHeader>
      <main id="main-content" className="home" tabIndex={-1}>
        <section className="hero" aria-labelledby="hero-title">
          <div className="hero-copy">
            <h1 id="hero-title">Your hours. <em>Their next appointment.</em></h1>
            <p>Set the hours you work, publish the times you want to offer, and give guests one link to book.</p>
            <div className="hero-actions">
              <Link className="button" to="/signup">Get Started <Icon name="arrow" /></Link>
              <Link className="button outline" to="/book">Book a time</Link>
            </div>
            <p className="hero-note icon-line"><Icon name="check" /> Guests can book without an account.</p>
          </div>
          <div className="hero-visual"><ProductPreview mode="guest" /></div>
        </section>
        <dl className="proof-strip" aria-label="BookMe at a glance">
          <div><dt>4 lengths</dt><dd>From 15 to 60 minutes</dd></div>
          <div><dt>14 days</dt><dd>Per publishing window</dd></div>
          <div><dt>1 link</dt><dd>For guests to book</dd></div>
        </dl>
        <section className="landing-section" aria-labelledby="features">
          <div className="section-intro"><h2 id="features" tabIndex={-1}>Make room for the work itself</h2><p>Keep control of your week while giving guests a straightforward way to find a time.</p></div>
          <div className="features-grid">{features.map(({ icon, title, description }) => (
            <article className="card landing-card" key={title}><span className="icon-tile"><Icon name={icon} /></span><h3>{title}</h3><p>{description}</p></article>
          ))}</div>
        </section>
        <section className="landing-section landing-tint" aria-labelledby="how-it-works">
          <div className="section-intro"><h2 id="how-it-works" tabIndex={-1}>From a weekly schedule to a booking link</h2></div>
          <ol className="steps-grid">{setupSteps.map(({ title, description }, index) => (
            <li key={title}><span aria-hidden="true">{String(index + 1).padStart(2, "0")}</span><h3>{title}</h3><p>{description}</p></li>
          ))}</ol>
        </section>
        <section className="landing-section" id="showcase">
          <div className="section-intro"><h2>See both sides of the booking</h2></div>
          <div className="showcase-grid">
            <article><ProductPreview mode="owner" /><h3>Owner workspace</h3><p>Save a weekly schedule and publish your next set of appointments.</p></article>
            <article><ProductPreview mode="guest" /><h3>Guest booking page</h3><p>Find an open date, pick a time, and confirm in three steps.</p></article>
          </div>
        </section>
        <section className="landing-section landing-rule">
          <div className="section-intro"><h2>What would you make time for?</h2><p>Illustrative examples of how people might use BookMe.</p></div>
          <div className="quotes-grid">{exampleQuotes.map(({ name, role, initials, quote }) => (
            <figure className="card landing-card quote-card" key={name}>
              <blockquote>“{quote}”</blockquote>
              <figcaption><span className="person-avatar" aria-hidden="true">{initials}</span><div><strong>{name}</strong><small>{role}</small></div></figcaption>
            </figure>
          ))}</div>
        </section>
        <section className="landing-section landing-tint pricing-section" aria-labelledby="pricing">
          <div className="section-intro"><h2 id="pricing" tabIndex={-1}>Pricing and payments</h2><p>BookMe’s current release handles scheduling. Guests can reserve a time without entering payment details.</p></div>
          <Link className="button outline" to="/book">See the booking page <Icon name="arrow" /></Link>
        </section>
        <section className="landing-section faq-section" aria-labelledby="faq">
          <div className="section-intro"><h2 id="faq" tabIndex={-1}>Common questions</h2><p>What to expect when you set up a page or book a time.</p></div>
          <div className="faq-list">{questions.map(({ question, answer }) => (
            <details key={question}><summary>{question}</summary><p>{answer}</p></details>
          ))}</div>
        </section>
        <section className="landing-cta">
          <div><h2>Open your first appointment times</h2><p>Start with the days you already work. Share your link when you’re ready.</p></div>
          <Link className="button" to="/signup">Get Started <Icon name="arrow" /></Link>
        </section>
      </main>
      <footer className="landing-footer">
        <div className="container">
          <div className="footer-grid">
            <div><Brand /><p>Appointment scheduling for small businesses.</p></div>
            <div><h2>Product</h2><a href="#features">Features</a><Link to="/book">Book a time</Link></div>
            <div><h2>For owners</h2><Link to="/signup">Get Started</Link><Link to="/login">Log in</Link></div>
            <div><h2>Resources</h2><a href="#how-it-works">How it works</a><a href="#faq">FAQ</a><a href="#booking-data">Booking data</a></div>
          </div>
          <details className="footer-privacy" id="booking-data"><summary>What booking data does BookMe collect?</summary><p>Booking a time records your name, email, and selected appointment with the business.</p></details>
          <p className="footer-copyright">© {new Date().getFullYear()} BookMe</p>
        </div>
      </footer>
    </>
  );
}
