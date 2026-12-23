import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { useSocket } from "../context/SocketContext";
import { Button } from "./UI";
import AvonexLogo from "./AvonexLogo";
import { useTranslation } from "react-i18next";
import ThemeSwitcher from "./ThemeSwitcher";
import Footer from "./Footer";
import SidebarIcon from "./SidebarIcon";
import { UserAvatar } from "./VisualAssets";

const links = [
  ["/platform-control/profile", "Profile"],
  ["/platform-control/analytics", "Overview"],
  ["/platform-control/notifications", "Notifications"],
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
];

const PlatformControlLayout = () => {
  const { user, logout } = useAuth();
  const { unreadCount, toast, dismissToast, notificationError } = useSocket();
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

  const openNotifications = () => {
    dismissToast();
    navigate("/platform-control/notifications");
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
            className="platform-control-notifications"
            to="/platform-control/notifications"
            aria-label={`${t("common.nav.notifications")}${unreadCount ? `, ${unreadCount} ${t("common.ui.options.unread")}` : ""}`}
            title={t("common.nav.notifications")}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" />
              <path d="M10 21h4" />
            </svg>
            {unreadCount > 0 && <span aria-hidden="true">{unreadCount > 99 ? "99+" : unreadCount}</span>}
          </NavLink>
          <NavLink
            className="topbar-user platform-control-user"
            to="/platform-control/profile"
            aria-label={`${t("common.nav.profile")}: ${user?.name || "Platform Owner"}`}
          >
            <UserAvatar imageUrl={user?.profileImageUrl} name={user?.name} />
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
                className={({ isActive }) => `nav-link ${isActive ? "active" : ""} ${to === "/platform-control/profile" ? "nav-link-profile" : ""}`}
              >
                <SidebarIcon to={to} />
                <span>{label}</span>
                {to === "/platform-control/notifications" && unreadCount > 0 && (
                  <span className="nav-count" aria-hidden="true">
                    {unreadCount > 99 ? "99+" : unreadCount}
                  </span>
                )}
              </NavLink>
            ))}
          </nav>
          <div className="sidebar-bottom">
            <span className="muted tiny">Restricted Platform Owner access</span>
          </div>
        </aside>
        <main className="app-main">
          {notificationError && (
            <div className="realtime-banner" role="status">
              Notification status could not be refreshed: {notificationError}
            </div>
          )}
          <Outlet />
        </main>
      </div>
      <Footer variant="platformOwner" />
      {toast && (
        <button className="toast-card" onClick={openNotifications} type="button">
          <span className="toast-kicker">{t("common.ui.labels.newNotification")}</span>
          <strong>{toast.title}</strong>
          <span>{toast.message}</span>
          <span
            className="toast-close"
            onClick={(event) => {
              event.stopPropagation();
              dismissToast();
            }}
          >
            ×
          </span>
        </button>
      )}
    </div>
  );
};

export default PlatformControlLayout;
