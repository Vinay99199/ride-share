import { Link, Outlet } from "react-router-dom";
import Footer from "./Footer";
import ThemeSwitcher from "./ThemeSwitcher";

const PublicSiteLayout = () => (
  <div className="landing-page public-site-shell">
    <header className="landing-header">
      <Link className="landing-brand" to="/" aria-label="AVONEX home">
        <span className="brand-mark">A</span>
        <span>AVONEX<small>SMART MOBILITY</small></span>
      </Link>
      <nav className="landing-nav-links" aria-label="Main navigation">
        <Link to="/#how-it-works">How it works</Link>
        <Link to="/#communities">Communities</Link>
        <Link to="/#trust">Trust & access</Link>
      </nav>
      <div className="landing-header-actions">
        <ThemeSwitcher compact />
        <Link className="landing-sign-in" to="/login">Sign in</Link>
        <Link className="button button-primary landing-header-cta" to="/register">
          Get started
        </Link>
      </div>
    </header>
    <main className="public-site-content">
      <Outlet />
    </main>
    <Footer variant="public" />
  </div>
);

export default PublicSiteLayout;
