import { Link, Outlet, useLocation } from "react-router-dom";
import AvonexLogo from "./AvonexLogo";
import Footer from "./Footer";
import ThemeSwitcher from "./ThemeSwitcher";
import { RouteTransition } from "./Motion";

const PublicSiteLayout = () => {
  const location = useLocation();
  return (
    <div className="landing-page public-site-shell">
      <header className="landing-header">
        <Link className="landing-brand" to="/" aria-label="AVONEX home">
          <AvonexLogo />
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
        <RouteTransition routeKey={location.pathname}>
          <Outlet />
        </RouteTransition>
      </main>
      <Footer variant="public" />
    </div>
  );
};

export default PublicSiteLayout;
