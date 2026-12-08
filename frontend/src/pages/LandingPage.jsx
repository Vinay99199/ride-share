import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import Footer from "../components/Footer";
import ThemeSwitcher from "../components/ThemeSwitcher";
import { PhotoImage } from "../components/VisualAssets";

const RevealSection = ({ id, className = "", children }) => {
  const sectionRef = useRef(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (
      window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
      !("IntersectionObserver" in window)
    ) {
      setVisible(true);
      return undefined;
    }

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        setVisible(true);
        observer.unobserve(entry.target);
      },
      { threshold: 0.12, rootMargin: "0px 0px -36px 0px" }
    );
    if (sectionRef.current) observer.observe(sectionRef.current);
    return () => observer.disconnect();
  }, []);

  return (
    <section
      id={id}
      ref={sectionRef}
      className={`landing-reveal ${visible ? "is-visible" : ""} ${className}`.trim()}
    >
      {children}
    </section>
  );
};

const LandingPage = () => (
  <div className="landing-page">
    <header className="landing-header">
      <Link className="landing-brand" to="/" aria-label="AVONEX home">
        <span className="brand-mark">A</span>
        <span>AVONEX<small>SMART MOBILITY</small></span>
      </Link>
      <nav className="landing-nav-links" aria-label="Main navigation">
        <a href="#how-it-works">How it works</a>
        <a href="#communities">Communities</a>
        <a href="#features">Features</a>
        <a href="#trust">Trust & access</a>
      </nav>
      <div className="landing-header-actions">
        <ThemeSwitcher compact />
        <Link className="landing-sign-in" to="/login">Sign in</Link>
        <Link className="button button-primary landing-header-cta" to="/register">
          Get started
        </Link>
      </div>
    </header>

    <main>
      <section className="landing-hero" aria-labelledby="landing-hero-title">
        <PhotoImage
          kind="landingHero"
          className="landing-hero-image"
          priority
          alt="Friends sharing a convertible during a sunset road trip"
          sizes="100vw"
        />
        <div className="landing-hero-shade" aria-hidden="true" />
        <div className="landing-hero-content">
          <span className="landing-eyebrow">COMMUNITY CARPOOLING, MADE SIMPLE</span>
          <h1 id="landing-hero-title">
            Share the road.
            <br />
            <em>Move together.</em>
          </h1>
          <p>
            Find a seat, offer a spare one, or bring your organization into a
            more connected way to travel.
          </p>
          <div className="landing-hero-actions landing-role-actions">
            <Link className="button button-primary" to="/register?role=passenger">
              Continue as Passenger <span aria-hidden="true">→</span>
            </Link>
            <Link className="button landing-driver-cta" to="/register?role=driver">
              Join as Driver <span aria-hidden="true">→</span>
            </Link>
            <Link className="button landing-organization-cta" to="/organization-access">
              Organization access <span aria-hidden="true">→</span>
            </Link>
          </div>
          <Link className="landing-hero-secondary" to="/login">
            Already have an account? Sign in
          </Link>
          <div className="landing-hero-points" aria-label="AVONEX journeys">
            <span><b>01</b> Find a ride</span>
            <span><b>02</b> Request a seat</span>
            <span><b>03</b> Travel together</span>
          </div>
        </div>
        <a
          className="landing-photo-credit"
          href="https://www.pexels.com/photo/photo-of-women-sitting-on-car-3753039/"
          target="_blank"
          rel="noreferrer"
        >
          Illustrative photography · Pexels
        </a>
      </section>

      <div className="landing-content">
        <RevealSection id="how-it-works" className="landing-how-section">
          <div className="landing-section-heading">
            <span className="landing-section-eyebrow">A SIMPLE WAY TO SHARE THE ROAD</span>
            <h2>One good journey starts with a few clear steps.</h2>
            <p>
              AVONEX brings ride discovery, seat requests, and trip coordination
              into one community workspace.
            </p>
          </div>
          <div className="landing-how-grid">
            <div className="landing-steps">
              <article className="landing-step">
                <span>01</span>
                <div>
                  <h3>Choose your route</h3>
                  <p>Search available rides by place, date, and seats needed.</p>
                </div>
              </article>
              <article className="landing-step">
                <span>02</span>
                <div>
                  <h3>Request a seat</h3>
                  <p>Review the ride details and send a booking request.</p>
                </div>
              </article>
              <article className="landing-step">
                <span>03</span>
                <div>
                  <h3>Coordinate your trip</h3>
                  <p>Keep booking updates and ride information together.</p>
                </div>
              </article>
            </div>
            <figure className="landing-how-photo">
              <PhotoImage
                kind="passengerJourney"
                alt="Friends sharing a road trip in a car"
                sizes="(max-width: 760px) 100vw, 46vw"
              />
              <figcaption>Illustrative shared-journey photography</figcaption>
            </figure>
          </div>
        </RevealSection>

        <RevealSection id="communities" className="landing-community-section">
          <div className="landing-section-heading">
            <span className="landing-section-eyebrow">BUILT AROUND YOUR COMMUNITY</span>
            <h2>Made for the journeys that bring people together.</h2>
          </div>
          <div className="landing-audience-grid">
            <article className="landing-audience-card">
              <PhotoImage
                kind="campusLife"
                className="landing-audience-image"
                alt="Students walking together outside a university building"
                sizes="(max-width: 760px) 100vw, 33vw"
              />
              <div className="landing-audience-copy">
                <span>FOR STUDENTS</span>
                <h3>Make campus commutes easier to coordinate.</h3>
                <p>Discover shared rides and request an available seat for your journey.</p>
                <Link to="/register?role=passenger">Explore passenger access <span aria-hidden="true">→</span></Link>
              </div>
            </article>
            <article className="landing-audience-card">
              <PhotoImage
                kind="employeeCommute"
                className="landing-audience-image"
                alt="Colleagues travelling through a city together"
                sizes="(max-width: 760px) 100vw, 33vw"
              />
              <div className="landing-audience-copy">
                <span>FOR EMPLOYEES</span>
                <h3>Bring your everyday commute into the conversation.</h3>
                <p>Use your organization’s access when a workspace is available to you.</p>
                <Link to="/organization-access">Explore organization access <span aria-hidden="true">→</span></Link>
              </div>
            </article>
            <article className="landing-audience-card">
              <PhotoImage
                kind="officeBuilding"
                className="landing-audience-image"
                alt="Modern office buildings in a city center"
                sizes="(max-width: 760px) 100vw, 33vw"
              />
              <div className="landing-audience-copy">
                <span>FOR ORGANIZATIONS</span>
                <h3>Give your community a dedicated workspace.</h3>
                <p>Manage members and delegated access through organization workflows.</p>
                <Link to="/organization-access">Organization access <span aria-hidden="true">→</span></Link>
              </div>
            </article>
          </div>
          <div className="landing-driver-feature">
            <PhotoImage
              kind="driver"
              className="landing-driver-feature-image"
              alt="A driver preparing for a shared commute"
              sizes="(max-width: 760px) 100vw, 36vw"
            />
            <div className="landing-driver-feature-copy">
              <span className="landing-section-eyebrow">FOR DRIVERS</span>
              <h3>Share the route you already drive.</h3>
              <p>Apply to offer seats, then manage ride details and booking requests in your driver workspace.</p>
              <Link to="/register?role=driver">Explore driver access <span aria-hidden="true">→</span></Link>
            </div>
          </div>
        </RevealSection>

        <RevealSection id="features" className="landing-feature-section">
          <div className="landing-feature-intro">
            <span className="landing-section-eyebrow">THOUGHTFUL TOOLS FOR SHARED TRIPS</span>
            <h2>Clear workflows make a better journey.</h2>
            <p>
              From account access to booking updates, each part of AVONEX is
              designed around the role and community using it.
            </p>
          </div>
          <div className="landing-feature-layout">
            <div className="landing-feature-list">
              <article>
                <span>01</span>
                <div>
                  <h3>Identity verification and driver review</h3>
                  <p>Identity decisions and driver applications follow explicit review workflows.</p>
                </div>
              </article>
              <article>
                <span>02</span>
                <div>
                  <h3>Organization-based access</h3>
                  <p>Member access and delegated operations follow assigned permissions.</p>
                </div>
              </article>
              <article>
                <span>03</span>
                <div>
                  <h3>Connected ride sharing</h3>
                  <p>Ride details, seat requests, and booking updates stay linked to the trip.</p>
                </div>
              </article>
              <article>
                <span>04</span>
                <div>
                  <h3>Role-aware controls</h3>
                  <p>Each workspace presents actions based on the account’s role and access.</p>
                </div>
              </article>
            </div>
            <figure className="landing-feature-photo">
              <PhotoImage
                kind="passenger"
                alt="Passengers sharing a city car commute"
                sizes="(max-width: 760px) 100vw, 45vw"
              />
              <figcaption>Illustrative shared-journey photography</figcaption>
            </figure>
          </div>
        </RevealSection>

        <RevealSection id="trust" className="landing-trust-section">
          <div className="landing-trust-copy">
            <span className="landing-section-eyebrow">SAFETY STARTS WITH CLARITY</span>
            <h2>Know how access and decisions are handled.</h2>
            <p>
              AVONEX provides review and permission workflows; it does not
              replace good judgment or guarantee the outcome of a trip.
            </p>
            <ul>
              <li>Driver accounts go through an application and approval process.</li>
              <li>Identity decisions are handled through a dedicated review workflow.</li>
              <li>Organization actions are limited by assigned access permissions.</li>
            </ul>
            <Link className="button button-outline" to="/about">
              Learn about AVONEX <span aria-hidden="true">→</span>
            </Link>
          </div>
          <figure className="landing-trust-photo">
            <PhotoImage
              kind="campus"
              alt="Students walking together across a campus"
              sizes="(max-width: 760px) 100vw, 46vw"
            />
            <figcaption>Illustrative community photography</figcaption>
          </figure>
        </RevealSection>

        <section className="landing-final-cta" aria-labelledby="landing-final-title">
          <div>
            <span className="landing-section-eyebrow">YOUR NEXT JOURNEY STARTS HERE</span>
            <h2 id="landing-final-title">Find your place in the journey.</h2>
            <p>Choose the account path that fits how you want to travel.</p>
          </div>
          <div className="landing-final-actions">
            <Link className="button button-primary" to="/register?role=passenger">Passenger</Link>
            <Link className="button button-outline" to="/register?role=driver">Driver</Link>
            <Link className="button button-outline" to="/organization-access">Organization</Link>
          </div>
        </section>
      </div>
    </main>
    <Footer variant="public" />
  </div>
);

export default LandingPage;
