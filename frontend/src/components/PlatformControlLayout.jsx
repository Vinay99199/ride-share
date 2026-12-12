import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { Button, initials } from "./UI";
import AvonexLogo from "./AvonexLogo";
import { useTranslation } from "react-i18next";
import ThemeSwitcher from "./ThemeSwitcher";
import Footer from "./Footer";

const links = [
  ["/platform-control/analytics", "Overview"],
  ["/platform-control/review-center", "Review Center"],
  ["/platform-control/users", "Users"],
  ["/platform-control/organizations", "Organizations"],
  ["/platform-control/organization-setup", "Organization Setup"],
  ["/platform-control/organization-applications", "Legacy Applications"],
  ["/platform-control/monitoring", "Ride Monitoring"],
  ["/platform-control/reports", "Reports"],
  ["/platform-control/review-center#identity-verifications", "Identity Management"],
  ["/platform-control/identity", "My Identity"],
  ["/platform-control/audit", "Audit Log"],
  ["/platform-control/settings", "Security & Settings"],
  ["/platform-control/profile", "Profile"],
];

const PlatformControlLayout = () => {
  const { user, logout } = useAuth();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  useEffect(() => {
    setMobileNavOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!mobileNavOpen) return undefined;
    const closeOnEscape = (event) => {
      if (event.key === "Escape") setMobileNavOpen(false);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [mobileNavOpen]);

  useEffect(() => {
    if (!mobileNavOpen) return undefined;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [mobileNavOpen]);

  const signOut = async () => {
    await logout();
    navigate("/platform-control/login", { replace: true });
  };

  return (
    <div className="app-shell platform-control-shell">
      <header className="topbar">
        <button
          className={`mobile-menu-toggle ${mobileNavOpen ? "is-open" : ""}`}
          type="button"
          aria-label={mobileNavOpen ? t("common.nav.closeMenu") : t("common.nav.openMenu")}
          aria-expanded={mobileNavOpen}
          aria-controls="platform-control-navigation"
          onClick={() => setMobileNavOpen((open) => !open)}
        >
          <span />
          <span />
          <span />
        </button>
        <NavLink className="brand" to="/platform-control" aria-label="AVONEX Platform Control">
          <AvonexLogo />
          <span><small>PLATFORM CONTROL</small></span>
        </NavLink>
        <div className="topbar-right">
          <ThemeSwitcher compact />
          <NavLink
            className="topbar-user platform-control-user"
            to="/platform-control/profile"
            aria-label={`${t("common.nav.profile")}: ${user?.name || "Platform Owner"}`}
          >
            <span className="avatar">{initials(user?.name)}</span>
            <span className="topbar-user-name" title={user?.name || "Platform Owner"}>
              {user?.name || "Platform Owner"}
            </span>
          </NavLink>
          <Button variant="outline" className="logout-button" onClick={signOut}>
            {t("common.nav.signOut")}
          </Button>
        </div>
      </header>
      {mobileNavOpen && (
        <button
          className="mobile-nav-overlay"
          type="button"
          aria-label={t("common.ui.labels.closeNavigation")}
          onClick={() => setMobileNavOpen(false)}
        />
      )}
      <div className="app-body">
        <aside className={`sidebar platform-control-sidebar ${mobileNavOpen ? "mobile-nav-open" : ""}`}>
          <div className="workspace-label">Platform Owner Workspace</div>
          <nav id="platform-control-navigation" aria-label="Platform Control navigation">
            {links.map(([to, label]) => (
              <NavLink
                key={to}
                to={to}
                end={to === "/platform-control"}
                onClick={() => setMobileNavOpen(false)}
                className={({ isActive }) => `nav-link ${isActive ? "active" : ""}`}
              >
                <span>{label}</span>
              </NavLink>
            ))}
          </nav>
          <div className="sidebar-bottom">
            <span className="muted tiny">Restricted Platform Owner access</span>
          </div>
        </aside>
        <main className="app-main">
          <Outlet />
        </main>
      </div>
      <Footer variant="platformOwner" />
    </div>
  );
};

export default PlatformControlLayout;
