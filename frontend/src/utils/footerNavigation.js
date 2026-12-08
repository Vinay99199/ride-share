const link = (label, to) => ({ label, to });
const group = (title, links) => ({ title, links });
const help = link("Help & Support", "/help");

const publicGroups = [
  group("Explore AVONEX", [
    link("Home", "/"),
    link("About AVONEX", "/about"),
    link("How It Works", "/#how-it-works"),
    link("Safety & Trust", "/#trust"),
    link("Contact", "/contact"),
    link("Privacy Policy", "/privacy"),
    link("Passenger Login", "/login"),
    link("Driver Login", "/login?role=driver"),
    link("Organization Access", "/organization-access"),
  ]),
];

const passengerGroups = [
  group("Passenger", [
    link("Passenger Dashboard", "/app"),
    link("Find Rides", "/rides"),
    link("My Bookings", "/bookings"),
  ]),
];

const driverGroups = [
  group("Driver", [
    link("Driver Dashboard", "/driver/dashboard"),
    link("My Rides", "/my-rides"),
    link("Earnings", "/driver/dashboard#earnings"),
  ]),
];

const accountGroup = ({ includePrivacy = false, applicationStatus = false } = {}) =>
  group("Account & Support", [
    ...(applicationStatus
      ? [link("Driver Application Status", "/driver-application")]
      : []),
    link("Notifications", "/notifications"),
    link("Profile", "/profile"),
    link("Settings", "/settings"),
    help,
    ...(includePrivacy ? [link("Privacy Policy", "/privacy")] : []),
  ]);

const organizationAdminGroups = [
  group("Organization", [
    link("Organization Dashboard", "/organization/dashboard/overview"),
    link("Members", "/organization/dashboard/members"),
    link("Membership Requests", "/organization/dashboard/membership-requests"),
    link("Invitations", "/organization/sub-admins#invitations"),
    link("Sub-admin Management", "/organization/sub-admins#sub-admin-management"),
    link("Organization Reports", "/organization/dashboard/analytics"),
    link("Audit History", "/organization/dashboard/audit"),
    help,
  ]),
];

const organizationOperationRoutes = [
  ["/organization/dashboard/membership-requests", "Membership Requests"],
  ["/organization/dashboard/drivers", "Drivers"],
  ["/organization/dashboard/rides", "Rides"],
  ["/organization/dashboard/bookings", "Bookings"],
  ["/organization/dashboard/complaints", "Complaints"],
  ["/organization/dashboard/reviews", "Reviews"],
  ["/organization/dashboard/analytics", "Organization Reports"],
  ["/organization/dashboard/settings", "Organization Settings"],
  ["/organization/dashboard/audit", "Audit History"],
];

const subAdminGroups = (navigation) => {
  const allowedRoutes = new Set(
    navigation
      .filter((item) => item?.permission && typeof item.to === "string")
      .map((item) => item.to)
  );
  const dashboardLinks = [];
  const memberLinks = [];
  const operationLinks = [];

  if (allowedRoutes.has("/organization/dashboard/overview")) {
    dashboardLinks.push(
      link("Organization Dashboard", "/organization/dashboard/overview")
    );
  }
  if (allowedRoutes.has("/organization/dashboard/members")) {
    memberLinks.push(
      link("Authorized Member Management", "/organization/dashboard/members")
    );
  }
  for (const [to, label] of organizationOperationRoutes) {
    if (allowedRoutes.has(to)) operationLinks.push(link(label, to));
  }

  return [
    group("Organization", [...dashboardLinks, ...memberLinks]),
    group("Authorized Organization Operations", operationLinks),
    group("Support", [help]),
  ].filter((item) => item.links.length);
};

const platformOwnerGroups = [
  group("Platform Owner", [
    link("Platform Control", "/platform-control/analytics"),
    link("Organizations", "/platform-control/organizations"),
    link("Organization Setup", "/platform-control/organization-setup"),
    link("User Management", "/platform-control/users"),
    link("Driver Applications", "/platform-control/review-center"),
    link("Identity Management", "/platform-control/review-center#identity-verifications"),
    link("Audit Logs", "/platform-control/audit"),
    link("Security Settings", "/platform-control/settings"),
  ]),
];

export const getFooterConfig = ({
  variant = "auto",
  user,
  driverApplication,
  organizationNavigation = [],
}) => {
  const isPublic = variant === "public" || (variant === "auto" && !user);
  const role = variant === "auto" ? user?.role : variant;

  if (isPublic) {
    return { groups: publicGroups, homeTo: "/", isPublic: true };
  }
  if (role === "platformOwner" || role === "superAdmin") {
    return {
      groups: platformOwnerGroups,
      homeTo: "/platform-control/analytics",
      isPublic: false,
    };
  }
  if (role === "organizationAdmin") {
    return {
      groups: organizationAdminGroups,
      homeTo: "/organization/dashboard/overview",
      isPublic: false,
    };
  }
  if (role === "organizationSubAdmin") {
    const groups = subAdminGroups(organizationNavigation);
    return {
      groups,
      homeTo: groups.flatMap((item) => item.links)[0]?.to || "/help",
      isPublic: false,
    };
  }
  if (role === "organization") {
    return {
      groups: [
        group("Organization", [
          link("Organization Dashboard", "/organization/dashboard"),
          help,
        ]),
      ],
      homeTo: "/organization/dashboard",
      isPublic: false,
    };
  }

  const approvedDriver = driverApplication?.status === "approved";
  const hasPassengerAccess =
    ["user", "passenger"].includes(role) ||
    (role === "driver" && approvedDriver);
  const hasDriverAccess =
    role === "driver" || (role === "user" && approvedDriver);
  const hasApplicationStatus =
    role === "driver" ||
    (role === "user" &&
      driverApplication &&
      driverApplication.status !== "approved");
  const groups = [];

  if (hasPassengerAccess) groups.push(...passengerGroups);
  if (hasDriverAccess && approvedDriver) groups.push(...driverGroups);
  groups.push(
    accountGroup({
      includePrivacy: hasPassengerAccess,
      applicationStatus: hasApplicationStatus,
    })
  );

  const homeTo = hasPassengerAccess
    ? "/app"
    : approvedDriver
      ? "/driver/dashboard"
      : hasApplicationStatus
        ? "/driver-application"
        : "/help";
  return { groups, homeTo, isPublic: false };
};
