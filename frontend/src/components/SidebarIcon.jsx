const iconPaths = {
  home: [
    "M3 10.5 12 3l9 7.5",
    "M5.5 9.5V21h13V9.5M9.5 21v-7h5v7",
  ],
  search: ["M10.8 18a7.2 7.2 0 1 1 0-14.4 7.2 7.2 0 0 1 0 14.4Z", "m16 16 5 5"],
  ticket: ["M4 6h16v4a2 2 0 0 0 0 4v4H4v-4a2 2 0 0 0 0-4V6Z", "M13 8v2M13 14v2"],
  route: ["M6 4a2 2 0 1 0 0 4 2 2 0 0 0 0-4ZM18 16a2 2 0 1 0 0 4 2 2 0 0 0 0-4Z", "M8 6h5a3 3 0 0 1 3 3v1a3 3 0 0 1-3 3h-2a3 3 0 0 0-3 3v2"],
  car: ["m5 11 1.5-4.5A2 2 0 0 1 8.4 5h7.2a2 2 0 0 1 1.9 1.5L19 11", "M4 11h16l1 3v5h-3v-2H6v2H3v-5l1-3Z", "M7 14h.01M17 14h.01"],
  plus: ["M12 5v14M5 12h14"],
  bell: ["M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9", "M10 21h4"],
  user: ["M20 21a8 8 0 0 0-16 0", "M12 13a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z"],
  shield: ["M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Z", "m9 12 2 2 4-4"],
  inbox: ["M4 4h16v16H4z", "M4 13h4l2 3h4l2-3h4"],
  org: ["M4 21V5l8-3 8 3v16", "M2 21h20", "M9 9h1M14 9h1M9 13h1M14 13h1M10 21v-4h4v4"],
  reports: ["M4 19V5M4 19h17", "m7 15 4-4 3 2 6-7"],
  history: ["M3 12a9 9 0 1 0 3-6.7L3 8", "M3 3v5h5", "M12 7v5l3 2"],
  star: ["m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9L12 3Z"],
  locate: ["M12 3v3M12 18v3M3 12h3M18 12h3", "M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z"],
};

const iconForDestination = (to) => {
  if (to.includes("notifications")) return "bell";
  if (to.includes("tracking")) return "locate";
  if (to.includes("audit") || to.includes("completed")) return "history";
  if (to.includes("ratings") || to.includes("reviews")) return "star";
  if (to.includes("membership-requests") || to.includes("complaints")) return "inbox";
  if (to.includes("organization-applications") || to.includes("review-center") || to === "/admin") return "inbox";
  if (to.includes("booking")) return to.includes("driver/bookings") ? "inbox" : "ticket";
  if (to === "/rides") return "search";
  if (to.includes("my-rides") || to.includes("monitoring") || to.includes("/rides/") || to.endsWith("/rides") || to.includes("drivers")) return "car";
  if (to.includes("create") || to.includes("organization-setup")) return "plus";
  if (to.includes("identity") || to.includes("verification") || to.includes("application")) return "shield";
  if (to.includes("profile") || to.includes("users") || to.includes("members") || to.includes("sub-admins")) return "user";
  if (to.includes("reports")) return "reports";
  if (to.includes("settings")) return "shield";
  if (to.includes("help") || to.includes("support") || to.includes("complaints")) return "inbox";
  if (to.includes("analytics")) return to.includes("platform-control") || to.includes("/admin/") ? "home" : "reports";
  if (to === "/organization/dashboard" || to.endsWith("/dashboard/overview")) return "home";
  if (to.includes("organization")) return "org";
  if (to === "/app" || to.includes("dashboard")) return "home";
  return "route";
};

const SidebarIcon = ({ to }) => (
  <svg className="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {iconPaths[iconForDestination(to)].map((path) => <path key={path} d={path} />)}
  </svg>
);

export default SidebarIcon;
