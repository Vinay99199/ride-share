import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useAuth, userId } from "../context/AuthContext";
import { useSocket } from "../context/SocketContext";
import Footer from "./Footer";
import AvonexLogo from "./AvonexLogo";
import { Button } from "./UI";
import ThemeSwitcher from "./ThemeSwitcher";
import LanguageSwitcher from "./LanguageSwitcher";
import { useTranslation } from "react-i18next";
import { organizationAdminsApi } from "../api/organizationAdmins";
import { organizationsApi } from "../api/organizations";
import SidebarIcon from "./SidebarIcon";
import { OrganizationLogo, UserAvatar } from "./VisualAssets";

export const Layout = () => {
  const { t } = useTranslation();
  const { user, logout, driverApplication } = useAuth();
  const { unreadCount, toast, dismissToast, connected, socketError, notificationError } = useSocket();
  const navigate = useNavigate();
  const location = useLocation();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [organizationPermissions, setOrganizationPermissions] = useState([]);
  const [organizationBrand, setOrganizationBrand] = useState(null);
  const adminUser = ["organizationAdmin", "organizationSubAdmin", "superAdmin"].includes(user?.role);
  const organizationUser = user?.role === "organization";
  const hideFooter =
    location.pathname === "/live-tracking" ||
    location.pathname.endsWith("/tracking");
  const driverAccount =
    user?.role === "driver" ||
    (user?.role === "user" && driverApplication?.status === "approved");
  const approvedDriver =
    driverAccount && driverApplication?.status === "approved";
  const links = adminUser
    ? user?.role === "superAdmin"
      ? [
          { to: "/profile", label: t("common.nav.profile"), mark: "08" },
          { to: "/admin/analytics", label: t("common.nav.adminDashboard"), mark: "AD" },
          { to: "/admin", label: t("common.nav.reviewCenter"), mark: "RC" },
          { to: "/admin/users", label: t("common.nav.userManagement"), mark: "UM" },
          { to: "/admin/organization-applications", label: "Organization applications", mark: "OA" },
          { to: "/admin/organizations", label: t("common.nav.organizations"), mark: "OR" },
          { to: "/admin/monitoring", label: t("common.nav.rideMonitoring"), mark: "RM" },
          { to: "/admin/reports", label: t("common.nav.reports"), mark: "RR" },
          { to: "/admin/audit", label: t("common.nav.auditLog"), mark: "AL" },
          { to: "/notifications", label: t("common.nav.notifications"), mark: "07" },
          { to: "/settings", label: t("common.nav.settings"), mark: "ST" },
          { to: "/help", label: t("common.nav.help"), mark: "HS" },
        ]
      : [
          { to: "/profile", label: t("common.nav.profile"), mark: "08" },
          { to: "/organization/dashboard/overview", label: "Overview", mark: "OV", permission: "analytics.view" },
          { to: "/organization/dashboard/members", label: "Members", mark: "MB", permission: "members.view" },
          { to: "/organization/dashboard/membership-requests", label: "Membership Requests", mark: "MR", permission: "membershipRequests.view" },
          { to: "/organization/dashboard/drivers", label: "Drivers", mark: "DR", permission: "drivers.view" },
          { to: "/organization/dashboard/rides", label: "Rides", mark: "RD", permission: "rides.view" },
          { to: "/organization/dashboard/bookings", label: "Bookings", mark: "BK", permission: "bookings.view" },
          { to: "/organization/dashboard/complaints", label: "Complaints", mark: "CP", permission: "complaints.view" },
          { to: "/organization/dashboard/reviews", label: "Reviews", mark: "RV", permission: "reviews.view" },
          { to: "/organization/sub-admins", label: "Sub-Admins", mark: "SA", permission: "subAdmins.manage" },
          { to: "/organization/dashboard/analytics", label: "Analytics", mark: "AN", permission: "reports.view" },
          { to: "/organization/dashboard/settings", label: "Organization Settings", mark: "ST", permission: "organization.settings.view" },
          { to: "/organization/dashboard/audit", label: "Audit Logs", mark: "AL", permission: "audit.view" },
        { to: "/notifications", label: t("common.nav.notifications"), mark: "07" },
        { to: "/settings", label: t("common.nav.settings"), mark: "ST" },
        { to: "/help", label: t("common.nav.help"), mark: "HS" },
      ]
    : organizationUser
      ? [
          { to: "/profile", label: t("common.nav.profile"), mark: "08" },
          { to: "/organization/dashboard", label: t("common.nav.organizations"), mark: "OD" },
          { to: "/notifications", label: t("common.nav.notifications"), mark: "07" },
          { to: "/settings", label: t("common.nav.settings"), mark: "ST" },
          { to: "/help", label: t("common.nav.help"), mark: "HS" },
        ]
      : user?.role === "driver"
        ? [
            { to: "/profile", label: t("common.nav.profile"), mark: "08" },
            ...(approvedDriver
              ? [
                  { to: "/driver/dashboard", label: t("common.nav.driverDashboard"), mark: "01" },
                  { to: "/app", label: t("common.nav.passengerDashboard"), mark: "PD" },
                  { to: "/rides", label: t("common.nav.findRides"), mark: "02" },
                  { to: "/bookings", label: t("common.nav.bookings"), mark: "03" },
                  { to: "/live-tracking", label: t("common.nav.liveTracking"), mark: "TR" },
                  { to: "/rides/create", label: t("common.nav.createRide"), mark: "02" },
                  { to: "/my-rides", label: t("common.nav.rideHistory"), mark: "03" },
                  { to: "/driver/bookings", label: t("common.nav.bookingRequests"), mark: "04" },
                  { to: "/driver/live-tracking", label: t("common.nav.liveTracking"), mark: "05" },
                  { to: "/ratings", label: t("common.nav.ratings"), mark: "RV" },
                ]
              : [
                  { to: "/driver-application", label: t("common.nav.applicationStatus"), mark: "01" },
                ]),
            { to: "/notifications", label: t("common.nav.notifications"), mark: "07" },
            { to: "/settings", label: t("common.nav.settings"), mark: "ST" },
            { to: "/help", label: t("common.nav.help"), mark: "HS" },
          ]
        : [
        { to: "/profile", label: t("common.nav.profile"), mark: "08" },
        ...(approvedDriver
          ? [{ to: "/driver/dashboard", label: t("common.nav.driverDashboard"), mark: "01" }]
          : [{ to: "/app", label: t("common.nav.passengerDashboard"), mark: "01" }]),
        { to: "/rides", label: t("common.nav.findRides"), mark: "02" },
        { to: "/bookings", label: t("common.nav.bookings"), mark: "03" },
        { to: "/live-tracking", label: t("common.nav.liveTracking"), mark: "TR" },
        ...(user?.role === "user" && driverApplication
          ? [{ to: "/driver-application", label: t("common.nav.applicationStatus"), mark: "05" }]
          : []),
        ...(approvedDriver
          ? [
              { to: "/rides/create", label: t("common.nav.createRide"), mark: "06" },
              { to: "/my-rides", label: t("common.nav.rideHistory"), mark: "MR" },
              { to: "/driver/bookings", label: t("common.nav.bookingRequests"), mark: "BR" },
              { to: "/driver/live-tracking", label: t("common.nav.liveTracking"), mark: "LT" },
            ]
          : []),
        { to: "/notifications", label: t("common.nav.notifications"), mark: "07" },
        { to: "/settings", label: t("common.nav.settings"), mark: "ST" },
        { to: "/help", label: t("common.nav.help"), mark: "HS" },
        ];

  const visibleLinks = links.filter((link) => {
    if (!["organizationAdmin", "organizationSubAdmin"].includes(user?.role)) return true;
    if (link.mainAdminOnly) return user.role === "organizationAdmin";
    if (link.to === "/organization/dashboard/settings") {
      return user.role === "organizationAdmin" ||
        organizationPermissions.includes("organization.settings.view") ||
        organizationPermissions.includes("membershipCode.manage");
    }
    if (!link.permission) return true;
    return user.role === "organizationAdmin" || organizationPermissions.includes(link.permission);
  });

  const workspaceLabel = adminUser
    ? user?.role === "superAdmin"
      ? t("common.ui.labels.platformWorkspace")
      : ["organizationAdmin", "organizationSubAdmin"].includes(user?.role)
        ? t("common.ui.labels.adminWorkspace")
        : t("common.ui.labels.adminWorkspace")
    : organizationUser
      ? t("common.ui.labels.organizationWorkspace")
      : approvedDriver
        ? t("common.ui.labels.driverPassenger")
        : user?.role === "driver"
          ? t("common.ui.labels.driverApplicationWorkspace")
          : t("common.ui.labels.passengerWorkspace");

  useEffect(() => {
    setMobileNavOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!["organizationAdmin", "organizationSubAdmin"].includes(user?.role)) {
      setOrganizationPermissions([]);
    } else {
      organizationAdminsApi.permissions()
        .then((data) => setOrganizationPermissions(data.permissions || []))
        .catch(() => setOrganizationPermissions([]));
    }
  }, [user?.role]);

  useEffect(() => {
    if (!["organization", "organizationAdmin", "organizationSubAdmin"].includes(user?.role)) {
      setOrganizationBrand(null);
      return undefined;
    }
    let active = true;
    organizationsApi.mine()
      .then((result) => {
        if (active) {
          setOrganizationBrand(result.organization || result.organizations?.[0] || null);
        }
      })
      .catch(() => {
        if (active) setOrganizationBrand(null);
      });
    const updateLogo = (event) => {
      setOrganizationBrand((current) =>
        current ? { ...current, logoUrl: event.detail?.logoUrl || "" } : current
      );
    };
    window.addEventListener("avonex:organization-logo-updated", updateLogo);
    return () => {
      active = false;
      window.removeEventListener("avonex:organization-logo-updated", updateLogo);
    };
  }, [user?.role, user?.organization]);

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

  const dismissNotification = () => {
    const destination = toast?.relatedRide
        ? `/rides/${toast.relatedRide}`
        : toast?.relatedBooking
          ? "/bookings"
        : "/notifications";
    dismissToast();
    navigate(destination);
  };
  const signOut = async () => {
    await logout();
    navigate("/login", { replace: true });
  };

  return (
    <div className="app-shell">
      <header className="topbar">
        <button
          className={`mobile-menu-toggle ${mobileNavOpen ? "is-open" : ""}`}
          type="button"
          aria-label={mobileNavOpen ? t("common.nav.closeMenu") : t("common.nav.openMenu")}
          aria-expanded={mobileNavOpen}
          aria-controls="primary-navigation"
          onClick={() => setMobileNavOpen((open) => !open)}
        >
          <span />
          <span />
          <span />
        </button>
        <NavLink className="brand" to={user?.role === "superAdmin" ? "/admin/analytics" : ["organizationAdmin", "organizationSubAdmin"].includes(user?.role) ? "/organization/sub-admins" : organizationUser ? "/organization/dashboard" : approvedDriver ? "/driver/dashboard" : user?.role === "driver" ? "/driver-application" : "/app"} aria-label="AVONEX home">
          <AvonexLogo />
        </NavLink>
        <div className="topbar-right">
          <LanguageSwitcher compact />
          <ThemeSwitcher compact />
          <span className={`connection-pill ${connected ? "is-online" : ""}`}>
            <i /> {connected
              ? t("common.ui.labels.connectionLive")
              : socketError
                ? t("common.ui.labels.connectionReconnecting")
                : t("common.ui.labels.connectionOffline")}
          </span>
          <NavLink
            className="topbar-notifications"
            to="/notifications"
            aria-label={`${t("common.nav.notifications")}${unreadCount ? `, ${unreadCount} ${t("common.ui.options.unread")}` : ""}`}
            title={t("common.nav.notifications")}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" />
              <path d="M10 21h4" />
            </svg>
            {unreadCount > 0 && <span>{unreadCount > 99 ? "99+" : unreadCount}</span>}
          </NavLink>
          <NavLink
            className="topbar-user"
            to="/profile"
            aria-label={`${t("common.nav.profile")}: ${user?.name || t("common.ui.labels.signedInAccount")}`}
          >
            <UserAvatar imageUrl={user?.profileImageUrl} name={user?.name} />
            <span className="topbar-user-name">{user?.name || "Account"}</span>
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
        <aside className={`sidebar ${mobileNavOpen ? "mobile-nav-open" : ""}`}>
          <div className="workspace-label">{workspaceLabel}</div>
          {organizationBrand && (
            <div className="sidebar-organization-brand" title={organizationBrand.name}>
              <OrganizationLogo
                imageUrl={organizationBrand.logoUrl}
                name={organizationBrand.name}
                shortName={organizationBrand.shortName}
              />
              <span>{organizationBrand.name}</span>
            </div>
          )}
          <NavLink
            className="sidebar-profile"
            to="/profile"
            onClick={() => setMobileNavOpen(false)}
            aria-label={`Profile for ${user?.name || "user"}`}
          >
            <UserAvatar imageUrl={user?.profileImageUrl} name={user?.name} />
            <span className="sidebar-profile-copy">
              <strong>{user?.name || "Account"}</strong>
              <small>{user?.email || t("common.ui.labels.signedInAccount")}</small>
            </span>
            <span className="sidebar-account-status">
              {user?.isActive === false
                ? t("common.ui.labels.inactive")
                : t("common.ui.labels.profile")}
              {" · "}
              {user?.isEmailVerified
                ? t("common.ui.labels.emailVerified")
                : t("common.ui.labels.emailPending")}
            </span>
          </NavLink>
          <nav id="primary-navigation" aria-label={t("common.ui.labels.mainNavigation")}>
            {visibleLinks.map(({ to, label }) => (
              <NavLink
                key={to}
                to={to}
                end={to === "/admin"}
                onClick={() => setMobileNavOpen(false)}
                className={({ isActive }) => `nav-link ${isActive ? "active" : ""} ${to === "/profile" ? "nav-link-profile" : ""}`}
              >
                <SidebarIcon to={to} />
                <span>{label}</span>
                {to === "/notifications" && unreadCount > 0 && (
                  <span className="nav-count">{unreadCount > 99 ? "99+" : unreadCount}</span>
                )}
              </NavLink>
            ))}
          </nav>
          <div className="sidebar-bottom">
            <span className="muted tiny">Account · {userId(user).slice(-6)}</span>
          </div>
        </aside>

        <main className="main-content">
          {socketError && (
            <div className="realtime-banner" role="status">
              {t("common.ui.labels.realtimeReconnecting")}
            </div>
          )}
          {notificationError && (
            <div className="realtime-banner" role="status">
              Notification status could not be refreshed: {notificationError}
            </div>
          )}
          <Outlet />
        </main>
      </div>

      {!hideFooter && <Footer organizationNavigation={visibleLinks} />}

      {toast && (
        <button className="toast-card" onClick={dismissNotification} type="button">
          <span className="toast-kicker">{t("common.ui.labels.newNotification")}</span>
          <strong>{toast.title}</strong>
          <span>{toast.message}</span>
          <span className="toast-close" onClick={(event) => { event.stopPropagation(); dismissToast(); }}>×</span>
        </button>
      )}
    </div>
  );
};
