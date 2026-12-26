import { useCallback, useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { organizationDashboardApi } from "../api/organizationDashboard";
import { organizationAdminsApi } from "../api/organizationAdmins";
import { errorMessage } from "../api/client";
import {
  Button,
  EmptyState,
  Field,
  Notice,
  PageHeading,
  Panel,
  PhotoHero,
  Spinner,
  Status,
  Table,
  SelectField,
} from "../components/UI";
import {
  AnimatedCounter,
  ScrollReveal,
  StaggerGroup,
  StaggerItem,
} from "../components/Motion";
import { OrganizationLogo } from "../components/VisualAssets";
import ImageManagementPanel from "../components/ImageManagementPanel";
import { useAuth } from "../context/AuthContext";
import { useTheme } from "../context/ThemeContext";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

const moduleLinks = [
  ["overview", "Overview", "analytics.view"],
  ["members", "Members", "members.view"],
  ["membership-requests", "Membership Requests", "membershipRequests.view"],
  ["drivers", "Drivers", "drivers.view"],
  ["rides", "Rides", "rides.view"],
  ["bookings", "Bookings", "bookings.view"],
  ["complaints", "Complaints", "complaints.view"],
  ["reviews", "Reviews", "reviews.view"],
  ["analytics", "Analytics", "reports.view"],
  ["settings", "Organization Settings", "organization.settings.view"],
  ["audit", "Audit Logs", "audit.view"],
];

const OrganizationDashboardPage = () => {
  const { section = "overview" } = useParams();
  const { user, logout } = useAuth();
  const { resolvedTheme } = useTheme();
  const chartText = resolvedTheme === "dark" ? "#a5adba" : "#667085";
  const chartGrid = resolvedTheme === "dark" ? "#303744" : "#e6e9e4";
  const chartPrimary = resolvedTheme === "dark" ? "#6ba2ff" : "#216b56";
  const chartSecondary = resolvedTheme === "dark" ? "#d4a84f" : "#d49a32";
  const chartColors = [chartPrimary, chartSecondary, "#8b72d8", "#d96c75", "#64a87a"];
  const [permissions, setPermissions] = useState([]);
  const [overview, setOverview] = useState(null);
  const [analytics, setAnalytics] = useState(null);
  const [members, setMembers] = useState([]);
  const [membershipRequests, setMembershipRequests] = useState([]);
  const [drivers, setDrivers] = useState([]);
  const [rides, setRides] = useState([]);
  const [bookings, setBookings] = useState([]);
  const [complaints, setComplaints] = useState([]);
  const [reviews, setReviews] = useState([]);
  const [settings, setSettings] = useState(null);
  const [emailChangeStatus, setEmailChangeStatus] = useState(null);
  const [emailChangeRequest, setEmailChangeRequest] = useState(null);
  const [emailChangeForm, setEmailChangeForm] = useState({ newEmail: "", currentPassword: "" });
  const [emailChangeOtp, setEmailChangeOtp] = useState("");
  const [emailChangeCompleted, setEmailChangeCompleted] = useState(false);
  const [emailChangeBusy, setEmailChangeBusy] = useState(false);
  const [auditLogs, setAuditLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [accessDenied, setAccessDenied] = useState(false);
  const [analyticsGranularity, setAnalyticsGranularity] = useState("daily");
  const [analyticsFrom, setAnalyticsFrom] = useState("");
  const [analyticsTo, setAnalyticsTo] = useState("");
  const [memberSearch, setMemberSearch] = useState("");
  const [memberStatus, setMemberStatus] = useState("");
  const [memberPage, setMemberPage] = useState(1);
  const [memberTotal, setMemberTotal] = useState(0);
  const [memberTotalPages, setMemberTotalPages] = useState(1);
  const [requestSearch, setRequestSearch] = useState("");
  const [requestStatus, setRequestStatus] = useState("pending");
  const [requestAccountType, setRequestAccountType] = useState("");
  const [requestPage, setRequestPage] = useState(1);
  const [requestTotal, setRequestTotal] = useState(0);
  const [requestTotalPages, setRequestTotalPages] = useState(1);
  const [rejectingRequest, setRejectingRequest] = useState(null);
  const [rejectionReason, setRejectionReason] = useState("");
  const [membershipHistory, setMembershipHistory] = useState([]);
  const [membershipHistoryId, setMembershipHistoryId] = useState("");
  const [memberDetail, setMemberDetail] = useState(null);
  const [membershipCode, setMembershipCode] = useState("");
  const [membershipCodeBusy, setMembershipCodeBusy] = useState(false);
  const canUpdateSettings = permissions.includes("organization.settings.update");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    setAccessDenied(false);
    try {
      const permissionData = await organizationAdminsApi.permissions();
      const assignedPermissions = permissionData.permissions || [];
      setPermissions(assignedPermissions);
      const currentModule = moduleLinks.find(([key]) => key === section);
      const requiredPermissions = section === "settings"
        ? ["organization.settings.view", "membershipCode.manage"]
        : currentModule?.[2] ? [currentModule[2]] : [];
      if (
        user?.role === "organizationSubAdmin" &&
        requiredPermissions.length &&
        !requiredPermissions.some((permission) => assignedPermissions.includes(permission))
      ) {
        setAccessDenied(true);
        setLoading(false);
        return;
      }
      if (section === "overview") setOverview(await organizationDashboardApi.overview());
      if (section === "analytics") {
        setAnalytics((await organizationDashboardApi.analytics({
          granularity: analyticsGranularity,
          ...(analyticsFrom ? { from: analyticsFrom } : {}),
          ...(analyticsTo ? { to: analyticsTo } : {}),
        })).analytics);
      }
      if (section === "members") {
        const result = await organizationDashboardApi.members({
          page: memberPage,
          limit: 20,
          ...(memberSearch.trim() ? { search: memberSearch.trim() } : {}),
          ...(memberStatus ? { status: memberStatus } : {}),
        });
        setMembers(result.members || []);
        setMemberTotal(result.total || 0);
        setMemberTotalPages(result.totalPages || 1);
      }
      if (section === "membership-requests") {
        const result = await organizationDashboardApi.membershipRequests({
          page: requestPage,
          limit: 20,
          status: requestStatus,
          ...(requestSearch.trim() ? { search: requestSearch.trim() } : {}),
          ...(requestAccountType ? { accountType: requestAccountType } : {}),
        });
        setMembershipRequests(result.requests || []);
        setRequestTotal(result.total || 0);
        setRequestTotalPages(result.totalPages || 1);
      }
      if (section === "drivers") setDrivers((await organizationDashboardApi.drivers()).drivers || []);
      if (section === "rides") setRides((await organizationDashboardApi.rides()).rides || []);
      if (section === "bookings") setBookings((await organizationDashboardApi.bookings()).bookings || []);
      if (section === "complaints") setComplaints((await organizationDashboardApi.complaints()).complaints || []);
      if (section === "reviews") setReviews((await organizationDashboardApi.reviews()).reviews || []);
      if (section === "settings") {
        setSettings(await organizationDashboardApi.settings());
        if (user?.role === "organizationAdmin") {
          const changeStatus = await organizationDashboardApi.officialEmailChangeStatus();
          setEmailChangeStatus(changeStatus);
          setEmailChangeRequest(changeStatus.pendingChange || null);
        }
      }
      if (section === "audit") setAuditLogs((await organizationDashboardApi.auditLogs()).logs || []);
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setLoading(false);
    }
  }, [section, analyticsGranularity, analyticsFrom, analyticsTo, memberPage, memberSearch, memberStatus, requestStatus, requestSearch, requestAccountType, requestPage, user?.role]);

  useEffect(() => {
    load();
  }, [load]);

  const visibleLinks = moduleLinks.filter(([key, label, permission]) => {
    if (key === "settings") {
      return permissions.includes("organization.settings.view") ||
        permissions.includes("membershipCode.manage");
    }
    return key === "sub-admins" || !permission || permissions.includes(permission);
  });

  useEffect(() => {
    if (section !== "settings") setMembershipCode("");
  }, [section]);

  const exportReport = async (type) => {
    try {
      const blob = await organizationDashboardApi.exportCsv({ type });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `organization-${type}.csv`;
      anchor.click();
      URL.revokeObjectURL(url);
      setSuccess(`${type} report exported.`);
    } catch (requestError) {
      setError(errorMessage(requestError));
    }
  };

  const changeMemberMembership = async (id, status) => {
    if (
      status === "unlinked" &&
      !window.confirm("Remove this member from the organization? Their AVONEX account, rides, bookings and history will remain.")
    ) return;
    setError("");
    setSuccess("");
    try {
      await organizationDashboardApi.updateMemberMembership(id, { status });
      setSuccess(`Member membership ${status}.`);
      await load();
    } catch (requestError) {
      setError(errorMessage(requestError));
    }
  };

  const reviewMembershipRequest = async (id, decision) => {
    setError("");
    setSuccess("");
    try {
      await organizationDashboardApi.decideMembershipRequest(id, {
        decision,
        ...(decision === "reject" ? { reason: rejectionReason } : {}),
      });
      setSuccess(decision === "approve" ? "Membership request approved." : "Membership request rejected.");
      setRejectingRequest(null);
      setRejectionReason("");
      await load();
    } catch (requestError) {
      setError(errorMessage(requestError));
    }
  };

  const loadMembershipHistory = async (id) => {
    setError("");
    try {
      setMembershipHistory(await organizationDashboardApi.membershipHistory(id));
      setMembershipHistoryId(id);
    } catch (requestError) {
      setError(errorMessage(requestError));
    }
  };

  const loadMemberDetails = async (id) => {
    setError("");
    try {
      setMemberDetail(await organizationDashboardApi.member(id));
    } catch (requestError) {
      setError(errorMessage(requestError));
    }
  };

  const rotateMembershipCode = async () => {
    setMembershipCodeBusy(true);
    setError("");
    setSuccess("");
    try {
      const result = await organizationDashboardApi.rotateMembershipCode();
      setMembershipCode(result.membershipCode);
      setSettings((current) => ({ ...current, membershipCodeActive: true }));
      setSuccess(result.message);
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setMembershipCodeBusy(false);
    }
  };

  const revokeMembershipCode = async () => {
    if (!window.confirm("Revoke the current Organization Membership Code? Existing requests will not be affected.")) return;
    setMembershipCodeBusy(true);
    setError("");
    setSuccess("");
    try {
      const result = await organizationDashboardApi.revokeMembershipCode();
      setMembershipCode("");
      setSettings((current) => ({ ...current, membershipCodeActive: false }));
      setSuccess(result.message);
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setMembershipCodeBusy(false);
    }
  };

  const copyMembershipCode = async () => {
    try {
      await navigator.clipboard.writeText(membershipCode);
      setSuccess("Organization Membership Code copied.");
    } catch (requestError) {
      setError("Could not copy the code automatically. Select and copy it manually.");
    }
  };

  const saveSettings = async (event) => {
    event.preventDefault();
    setError("");
    setSuccess("");
    try {
      await organizationDashboardApi.updateSettings({
        shortName: settings.shortName,
        description: settings.description,
        website: settings.website,
        supportEmail: settings.supportEmail,
        address: settings.address,
        country: settings.country,
        state: settings.state,
        city: settings.city,
        contactPerson: settings.contactPerson,
        contactPhone: settings.contactPhone,
      });
      setSuccess("Organization settings updated.");
    } catch (requestError) {
      setError(errorMessage(requestError));
    }
  };

  const startOfficialEmailChange = async (event) => {
    event.preventDefault();
    setError("");
    setSuccess("");
    setEmailChangeBusy(true);
    try {
      const result = await organizationDashboardApi.requestOfficialEmailChange(emailChangeForm);
      setEmailChangeRequest({
        id: result.changeId,
        recipient: result.recipient,
        expiresAt: result.expiresAt,
        resendAvailableAt: result.resendAvailableAt,
      });
      setEmailChangeForm((current) => ({ ...current, currentPassword: "" }));
      setEmailChangeOtp("");
      setSuccess(result.message);
    } catch (requestError) {
      const data = requestError.response?.data;
      if (data?.changeId) {
        setEmailChangeRequest({
          id: data.changeId,
          recipient: data.recipient,
          resendAvailableAt: data.resendAvailableAt,
        });
      }
      setError(errorMessage(requestError));
    } finally {
      setEmailChangeBusy(false);
    }
  };

  const resendOfficialEmailOtp = async () => {
    if (!emailChangeRequest?.id || !emailChangeForm.currentPassword) {
      setError("Enter your current password before requesting another code.");
      return;
    }
    setError("");
    setSuccess("");
    setEmailChangeBusy(true);
    try {
      const result = await organizationDashboardApi.resendOfficialEmailChangeOtp(
        emailChangeRequest.id,
        { currentPassword: emailChangeForm.currentPassword }
      );
      setEmailChangeRequest({
        id: result.changeId,
        recipient: result.recipient,
        expiresAt: result.expiresAt,
        resendAvailableAt: result.resendAvailableAt,
      });
      setEmailChangeForm((current) => ({ ...current, currentPassword: "" }));
      setEmailChangeOtp("");
      setSuccess(result.message);
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setEmailChangeBusy(false);
    }
  };

  const verifyOfficialEmailChange = async (event) => {
    event.preventDefault();
    if (!emailChangeRequest?.id || !/^\d{6}$/.test(emailChangeOtp)) return;
    setError("");
    setSuccess("");
    setEmailChangeBusy(true);
    try {
      const result = await organizationDashboardApi.verifyOfficialEmailChange(
        emailChangeRequest.id,
        { otp: emailChangeOtp }
      );
      setEmailChangeCompleted(true);
      setEmailChangeRequest(null);
      setEmailChangeOtp("");
      setSettings((current) => ({
        ...current,
        officialEmail: result.organization.officialEmail,
        organizationCodeAccessEnabled: false,
      }));
      setSuccess(result.message);
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setEmailChangeBusy(false);
    }
  };

  const signInAfterOfficialEmailChange = async () => {
    await logout();
    window.location.assign("/organization-access");
  };

  const reviewDriver = async (id, status) => {
    setError("");
    setSuccess("");
    try {
      await organizationDashboardApi.reviewDriver(id, {
        status,
        ...(status === "rejected"
          ? { rejectionReason: "Rejected after organization driver application review." }
          : {}),
      });
      setSuccess(`Driver application ${status}.`);
      await load();
    } catch (requestError) {
      setError(errorMessage(requestError));
    }
  };

  const updateComplaint = async (id, status) => {
    setError("");
    setSuccess("");
    try {
      await organizationDashboardApi.updateComplaint(id, {
        status,
        ...(status === "resolved" || status === "rejected"
          ? { reason: "Reviewed and resolved by the organization administrator." }
          : {}),
      });
      setSuccess("Complaint updated.");
      await load();
    } catch (requestError) {
      setError(errorMessage(requestError));
    }
  };

  return (
    <div className="organization-dashboard-workspace">
      <main className="organization-dashboard-main">
        {section === "overview" && overview ? (
          <PhotoHero
            image="officeBuilding"
            className="organization-photo-hero"
            eyebrow="ORGANIZATION WORKSPACE"
            title={overview.organization.name}
            description="Manage your community's members, drivers, shared journeys, and reports."
            note="Illustrative photography · Pexels"
          />
        ) : (
          <PageHeading
            eyebrow="ORGANIZATION WORKSPACE"
            title={visibleLinks.find(([key]) => key === section)?.[1] || "Organization"}
            description={overview?.organization?.name || "Organization management"}
          />
        )}
        {error && <Notice>{error}</Notice>}
        {success && <Notice type="success">{success}</Notice>}
        {accessDenied ? (
          <Panel title="Access denied">
            <EmptyState
              title="You do not have permission for this module"
              description="Ask your organization Main Admin to assign the required permission."
            />
          </Panel>
        ) : loading ? <Spinner label="Loading organization data..." /> : (
          <>
            {section === "overview" && overview && (
              <>
                <Panel title="Organization profile">
                  <div className="organization-brand-row">
                    <OrganizationLogo name={overview.organization.name} shortName={overview.organization.shortName} imageUrl={overview.organization.logoUrl} />
                    <div>
                      <strong>{overview.organization.name}</strong>
                      <span>{overview.organization.type} · {overview.organization.city || "Location unavailable"}</span>
                    </div>
                  </div>
                  <div className="profile-facts">
                    <div><span>Organization ID</span><b>{overview.organization.id}</b></div>
                    <div><span>Main Admin</span><b>{overview.organization.mainAdmin?.name || "Not assigned"}</b></div>
                    <div><span>Status</span><Status value={overview.organization.approvalStatus} /></div>
                  </div>
                </Panel>
                <StaggerGroup className="admin-stats-grid">
                  {Object.entries(overview.statistics).map(([label, value]) => (
                    <StaggerItem as="section" key={label} className="panel stat-card">
                      <span>{label.replaceAll(/([A-Z])/g, " $1")}</span>
                      <strong>{typeof value === "number" ? <AnimatedCounter value={value} /> : value}</strong>
                    </StaggerItem>
                  ))}
                </StaggerGroup>
                <div className="inline-actions">
                  {permissions.includes("analytics.export") && ["members", "drivers", "rides", "bookings", "complaints", "monthly"].map((type) => (
                    <Button key={type} type="button" variant="outline" className="button-small" onClick={() => exportReport(type)}>
                      Export {type}
                    </Button>
                  ))}
                </div>
              </>
            )}

            {section === "analytics" && analytics && (
              <>
                <Panel title="Analytics filters">
                  <div className="analytics-filter-grid">
                    <SelectField
                      label="Granularity"
                      value={analyticsGranularity}
                      onChange={(event) => setAnalyticsGranularity(event.target.value)}
                    >
                      <option value="daily">Daily</option>
                      <option value="weekly">Weekly</option>
                      <option value="monthly">Monthly</option>
                    </SelectField>
                    <Field label="From date" type="date" value={analyticsFrom} onChange={(event) => setAnalyticsFrom(event.target.value)} />
                    <Field label="To date" type="date" value={analyticsTo} onChange={(event) => setAnalyticsTo(event.target.value)} />
                  </div>
                </Panel>
                {analytics.trends?.length || analytics.memberRegistrations?.length || analytics.rideStatusDistribution?.length ? (
                  <ScrollReveal className="analytics-chart-grid">
                    <Panel title="Ride and booking trends">
                      {analytics.trends?.length ? (
                        <div className="analytics-chart" role="img" aria-label="Ride and booking trends chart">
                          <ResponsiveContainer width="100%" height={280}>
                            <AreaChart data={analytics.trends}>
                              <defs>
                                <linearGradient id="ridesGradient" x1="0" y1="0" x2="0" y2="1">
                                  <stop offset="5%" stopColor={chartPrimary} stopOpacity={0.35} />
                                  <stop offset="95%" stopColor={chartPrimary} stopOpacity={0.03} />
                                </linearGradient>
                              </defs>
                              <CartesianGrid stroke={chartGrid} strokeDasharray="3 3" />
                              <XAxis dataKey="period" stroke={chartText} tick={{ fill: chartText, fontSize: 12 }} />
                              <YAxis allowDecimals={false} stroke={chartText} tick={{ fill: chartText, fontSize: 12 }} />
                              <Tooltip contentStyle={{ background: resolvedTheme === "dark" ? "#1b1f28" : "#fff", borderColor: chartGrid, color: chartText }} />
                              <Legend />
                              <Area type="monotone" dataKey="rides" name="Rides" stroke={chartPrimary} fill="url(#ridesGradient)" strokeWidth={2} />
                              <Line type="monotone" dataKey="bookings" name="Bookings" stroke={chartSecondary} strokeWidth={2} dot={false} />
                            </AreaChart>
                          </ResponsiveContainer>
                        </div>
                      ) : <EmptyState title="No ride or booking trends" />}
                    </Panel>

                    <Panel title="Member registrations">
                      {analytics.memberRegistrations?.length ? (
                        <div className="analytics-chart" role="img" aria-label="Member registration trends chart">
                          <ResponsiveContainer width="100%" height={280}>
                            <BarChart data={analytics.memberRegistrations}>
                              <CartesianGrid stroke={chartGrid} strokeDasharray="3 3" />
                              <XAxis dataKey="period" stroke={chartText} tick={{ fill: chartText, fontSize: 12 }} />
                              <YAxis allowDecimals={false} stroke={chartText} tick={{ fill: chartText, fontSize: 12 }} />
                              <Tooltip contentStyle={{ background: resolvedTheme === "dark" ? "#1b1f28" : "#fff", borderColor: chartGrid, color: chartText }} />
                              <Bar dataKey="members" name="Members" fill={chartPrimary} radius={[6, 6, 0, 0]} />
                            </BarChart>
                          </ResponsiveContainer>
                        </div>
                      ) : <EmptyState title="No member registrations" />}
                    </Panel>

                    <Panel title="Passenger vs Driver">
                      <div className="analytics-chart" role="img" aria-label="Passenger versus driver distribution chart">
                        <ResponsiveContainer width="100%" height={280}>
                          <PieChart>
                            <Pie
                              data={[
                                { name: "Passengers", value: analytics.passengerVsDriver.passengers },
                                { name: "Drivers", value: analytics.passengerVsDriver.drivers },
                              ]}
                              dataKey="value"
                              nameKey="name"
                              cx="50%"
                              cy="50%"
                              outerRadius={92}
                              label
                            >
                              <Cell fill={chartPrimary} />
                              <Cell fill={chartSecondary} />
                            </Pie>
                            <Tooltip contentStyle={{ background: resolvedTheme === "dark" ? "#1b1f28" : "#fff", borderColor: chartGrid, color: chartText }} />
                            <Legend />
                          </PieChart>
                        </ResponsiveContainer>
                      </div>
                    </Panel>

                    <Panel title="Ride status distribution">
                      {analytics.rideStatusDistribution?.length ? (
                        <div className="analytics-chart" role="img" aria-label="Ride status distribution chart">
                          <ResponsiveContainer width="100%" height={280}>
                            <PieChart>
                              <Pie data={analytics.rideStatusDistribution} dataKey="count" nameKey="status" cx="50%" cy="50%" outerRadius={92} label>
                                {analytics.rideStatusDistribution.map((item, index) => (
                                  <Cell key={item.status} fill={chartColors[index % chartColors.length]} />
                                ))}
                              </Pie>
                              <Tooltip contentStyle={{ background: resolvedTheme === "dark" ? "#1b1f28" : "#fff", borderColor: chartGrid, color: chartText }} />
                              <Legend />
                            </PieChart>
                          </ResponsiveContainer>
                        </div>
                      ) : <EmptyState title="No ride status data" />}
                    </Panel>
                  </ScrollReveal>
                ) : (
                  <EmptyState title="No analytics available" description="Try another date range or add organization activity." />
                )}

                <div className="admin-data-grid">
                  <Panel title="Ride and booking activity">
                    {analytics.activity.length ? (
                      <Table headings={["Date", "Rides", "Bookings"]}>
                        {analytics.activity.map((row) => <tr key={row.date}><td>{row.date}</td><td>{row.rides}</td><td>{row.bookings}</td></tr>)}
                      </Table>
                    ) : <EmptyState title="No analytics available" />}
                  </Panel>
                  <Panel title="Most active routes">
                    {analytics.activeRoutes.length ? (
                      <Table headings={["Route", "Rides"]}>
                        {analytics.activeRoutes.map((row) => <tr key={row.route}><td>{row.route}</td><td>{row.count}</td></tr>)}
                      </Table>
                    ) : <EmptyState title="No route activity" />}
                  </Panel>
                  <Panel title="Passenger vs Driver distribution">
                    <div className="profile-facts">
                      <div><span>Passengers</span><b>{analytics.passengerVsDriver.passengers}</b></div>
                      <div><span>Drivers</span><b>{analytics.passengerVsDriver.drivers}</b></div>
                    </div>
                  </Panel>
                </div>
              </>
            )}

            {section === "members" && (
              <>
                <Panel title="Organization members">
                  <div className="ride-query-controls">
                    <Field
                      label="Search members"
                      value={memberSearch}
                      onChange={(event) => {
                        setMemberSearch(event.target.value);
                        setMemberPage(1);
                      }}
                    />
                    <SelectField
                      label="Membership status"
                      value={memberStatus}
                      onChange={(event) => {
                        setMemberStatus(event.target.value);
                        setMemberPage(1);
                      }}
                    >
                      <option value="">Active and suspended</option>
                      <option value="active">Active</option>
                      <option value="suspended">Suspended</option>
                      <option value="unlinked">Removed</option>
                    </SelectField>
                  </div>
                  {members.length ? (
                    <>
                      <span className="field-note">{memberTotal} member(s) match these filters.</span>
                      <Table headings={["Member", "Account type", "Account", "Membership", "Join date", "Actions"]}>
                        {members.map((member) => (
                          <tr key={member.id}>
                            <td><strong>{member.name}</strong><br /><span>{member.email}</span></td>
                            <td>{member.role === "driver" ? "Driver" : "Passenger"}</td>
                            <td><Status value={member.isActive ? "active" : "inactive"} /></td>
                            <td><Status value={member.membership?.status === "active" ? "approved" : member.membership?.status || "unlinked"} /></td>
                            <td>{member.membership?.createdAt ? new Date(member.membership.createdAt).toLocaleDateString() : "—"}</td>
                            <td>
                              <div className="inline-actions">
                                <Button type="button" variant="outline" className="button-small" onClick={() => loadMemberDetails(member.id)}>Details</Button>
                                {member.membership?._id && permissions.includes("members.view") && (
                                  <Button type="button" variant="outline" className="button-small" onClick={() => loadMembershipHistory(member.membership._id)}>History</Button>
                                )}
                                {member.membership?.status === "suspended" &&
                                  permissions.includes("members.manage") &&
                                  permissions.includes("members.reactivate") && (
                                    <Button type="button" className="button-small" onClick={() => changeMemberMembership(member.id, "active")}>Reactivate</Button>
                                  )}
                                {member.membership?.status === "active" &&
                                  permissions.includes("members.manage") &&
                                  permissions.includes("members.suspend") && (
                                    <Button type="button" variant="outline" className="button-small" onClick={() => changeMemberMembership(member.id, "suspended")}>Suspend</Button>
                                  )}
                                {["active", "suspended"].includes(member.membership?.status) &&
                                  permissions.includes("members.manage") &&
                                  permissions.includes("members.remove") && (
                                    <Button type="button" variant="outline" className="button-small" onClick={() => changeMemberMembership(member.id, "unlinked")}>Remove</Button>
                                  )}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </Table>
                      {memberTotalPages > 1 && (
                        <div className="pagination">
                          <Button variant="outline" disabled={memberPage <= 1} onClick={() => setMemberPage((page) => page - 1)}>← Previous</Button>
                          <span>Page {memberPage} of {memberTotalPages}</span>
                          <Button variant="outline" disabled={memberPage >= memberTotalPages} onClick={() => setMemberPage((page) => page + 1)}>Next →</Button>
                        </div>
                      )}
                    </>
                  ) : <EmptyState title="No organization members" />}
                </Panel>
                {memberDetail && (
                  <Panel title="Member details">
                    <div className="profile-facts">
                      <div><span>Name</span><b>{memberDetail.name}</b></div>
                      <div><span>Email</span><b>{memberDetail.email}</b></div>
                      <div><span>Phone</span><b>{memberDetail.phone || "Not provided"}</b></div>
                      <div><span>Account type</span><b>{memberDetail.role === "driver" ? "Driver" : "Passenger"}</b></div>
                      <div><span>Account status</span><Status value={memberDetail.isActive ? "active" : "inactive"} /></div>
                      <div><span>Membership status</span><Status value={memberDetail.membership?.status === "active" ? "approved" : memberDetail.membership?.status || "unlinked"} /></div>
                    </div>
                    <Button type="button" variant="outline" onClick={() => setMemberDetail(null)}>Close details</Button>
                  </Panel>
                )}
                {membershipHistoryId && (
                  <Panel title="Membership history">
                    {membershipHistory.length ? (
                      <Table headings={["Action", "From", "To", "Administrator", "Reason", "Date"]}>
                        {membershipHistory.map((item) => (
                          <tr key={item._id}>
                            <td>{item.action.replaceAll(".", " ")}</td>
                            <td>{item.previousStatus || "—"}</td>
                            <td>{item.newStatus || "—"}</td>
                            <td>{item.admin?.name || "Administrator"}</td>
                            <td>{item.reason || "—"}</td>
                            <td>{item.createdAt ? new Date(item.createdAt).toLocaleString() : "—"}</td>
                          </tr>
                        ))}
                      </Table>
                    ) : <EmptyState title="No membership history" />}
                    <Button type="button" variant="outline" onClick={() => setMembershipHistoryId("")}>Close history</Button>
                  </Panel>
                )}
              </>
            )}

            {section === "membership-requests" && (
              <Panel title="Organization Membership Requests">
                <div className="ride-query-controls">
                  <Field
                    label="Search applicants"
                    value={requestSearch}
                    onChange={(event) => {
                      setRequestSearch(event.target.value);
                      setRequestPage(1);
                    }}
                  />
                  <SelectField label="Request status" value={requestStatus} onChange={(event) => { setRequestStatus(event.target.value); setRequestPage(1); }}>
                    <option value="pending">Pending</option>
                    <option value="active">Approved</option>
                    <option value="rejected">Rejected</option>
                    <option value="all">All requests</option>
                  </SelectField>
                  <SelectField label="Account type" value={requestAccountType} onChange={(event) => { setRequestAccountType(event.target.value); setRequestPage(1); }}>
                    <option value="">All account types</option>
                    <option value="passenger">Passenger</option>
                    <option value="driver">Driver</option>
                  </SelectField>
                </div>
                {membershipRequests.length ? (
                  <div className="admin-application-list">
                    {membershipRequests.map((request) => (
                      <article className="admin-application" key={request.id}>
                        <div>
                          <strong>{request.applicant.name || "Applicant"}</strong>
                          <p>{request.applicant.email}</p>
                          <p>{request.applicant.role === "driver" ? "Driver" : "Passenger"} · Requested {request.requestedAt ? new Date(request.requestedAt).toLocaleString() : "date unavailable"}</p>
                          <Status value={request.status === "active" ? "approved" : request.status} />
                          {request.rejectionReason && <p>Rejection reason: {request.rejectionReason}</p>}
                        </div>
                        <div className="inline-actions">
                          {permissions.includes("membershipRequests.manage") && request.status === "pending" && (
                            <>
                              <Button type="button" className="button-small" onClick={() => reviewMembershipRequest(request.id, "approve")}>Approve</Button>
                              <Button type="button" variant="outline" className="button-small" onClick={() => { setRejectingRequest(request.id); setRejectionReason(""); }}>Reject</Button>
                            </>
                          )}
                          <Button type="button" variant="outline" className="button-small" onClick={() => loadMembershipHistory(request.id)}>History</Button>
                        </div>
                        {rejectingRequest === request.id && (
                          <form className="form-stack" onSubmit={(event) => { event.preventDefault(); reviewMembershipRequest(request.id, "reject"); }}>
                            <Field
                              label="Rejection reason"
                              as="textarea"
                              required
                              maxLength={500}
                              value={rejectionReason}
                              onChange={(event) => setRejectionReason(event.target.value)}
                            />
                            <div className="inline-actions">
                              <Button type="submit" className="button-small">Confirm rejection</Button>
                              <Button type="button" variant="outline" className="button-small" onClick={() => setRejectingRequest(null)}>Cancel</Button>
                            </div>
                          </form>
                        )}
                      </article>
                    ))}
                  </div>
                ) : <EmptyState title="No membership requests" description="Requests submitted with this organization's code will appear here." />}
                {requestTotalPages > 1 && (
                  <div className="pagination">
                    <Button variant="outline" disabled={requestPage <= 1} onClick={() => setRequestPage((page) => page - 1)}>← Previous</Button>
                    <span>Page {requestPage} of {requestTotalPages} · {requestTotal} requests</span>
                    <Button variant="outline" disabled={requestPage >= requestTotalPages} onClick={() => setRequestPage((page) => page + 1)}>Next →</Button>
                  </div>
                )}
                {membershipHistoryId && (
                  <div className="membership-history-inline">
                    <h3>Membership history</h3>
                    {membershipHistory.length ? (
                      <Table headings={["Action", "From", "To", "Administrator", "Reason", "Date"]}>
                        {membershipHistory.map((item) => (
                          <tr key={item._id}>
                            <td>{item.action.replaceAll(".", " ")}</td>
                            <td>{item.previousStatus || "—"}</td>
                            <td>{item.newStatus || "—"}</td>
                            <td>{item.admin?.name || "Administrator"}</td>
                            <td>{item.reason || "—"}</td>
                            <td>{item.createdAt ? new Date(item.createdAt).toLocaleString() : "—"}</td>
                          </tr>
                        ))}
                      </Table>
                    ) : <EmptyState title="No membership history" />}
                    <Button type="button" variant="outline" onClick={() => setMembershipHistoryId("")}>Close history</Button>
                  </div>
                )}
              </Panel>
            )}

            {section === "drivers" && (
              <Panel title="Driver applications">
                {drivers.length ? (
                  <Table headings={["Driver", "Vehicle", "Status", "Submitted", "Action"]}>
                    {drivers.map((item) => (
                      <tr key={item._id}>
                        <td><strong>{item.user?.name || "Driver"}</strong><br /><span>{item.user?.email}</span></td>
                        <td>{item.vehicleNumber} · {item.vehicleType}</td>
                        <td><Status value={item.status} /></td>
                        <td>{item.createdAt ? new Date(item.createdAt).toLocaleDateString() : "—"}</td>
                        <td>
                          {item.status === "pending" && (
                            permissions.includes("drivers.approve") && permissions.includes("drivers.reject") ? (
                              <div className="inline-actions">
                                <Button type="button" className="button-small" onClick={() => reviewDriver(item._id, "approved")}>Approve</Button>
                                <Button type="button" variant="outline" className="button-small" onClick={() => reviewDriver(item._id, "rejected")}>Reject</Button>
                              </div>
                            ) : "Review permission required"
                          )}
                        </td>
                      </tr>
                    ))}
                  </Table>
                ) : <EmptyState title="No driver applications" />}
              </Panel>
            )}

            {section === "rides" && (
              <Panel title="Organization rides">
                {rides.length ? (
                  <Table headings={["Route", "Driver", "Schedule", "Seats", "Status"]}>
                    {rides.map((ride) => (
                      <tr key={ride._id}>
                        <td>{ride.pickupLocationName || "Pickup"} → {ride.dropLocationName || "Destination"}</td>
                        <td>{ride.driver?.name || "Driver"}</td>
                        <td>{ride.departureTime ? new Date(ride.departureTime).toLocaleString() : "—"}</td>
                        <td>{ride.availableSeats}/{ride.totalSeats}</td>
                        <td><Status value={ride.status} /></td>
                      </tr>
                    ))}
                  </Table>
                ) : <EmptyState title="No organization rides" />}
              </Panel>
            )}

            {section === "bookings" && (
              <Panel title="Organization bookings">
                {bookings.length ? (
                  <Table headings={["Passenger", "Seats", "Price", "Status", "Created"]}>
                    {bookings.map((booking) => (
                      <tr key={booking._id}>
                        <td>{booking.passenger?.name || "Passenger"}</td>
                        <td>{booking.seatsBooked}</td>
                        <td>{booking.totalPrice}</td>
                        <td><Status value={booking.status} /></td>
                        <td>{booking.createdAt ? new Date(booking.createdAt).toLocaleString() : "—"}</td>
                      </tr>
                    ))}
                  </Table>
                ) : <EmptyState title="No organization bookings" />}
              </Panel>
            )}

            {section === "complaints" && (
              <Panel title="Complaints and reports">
                {complaints.length ? (
                  <Table headings={["Reporter", "Category", "Description", "Status", "Action"]}>
                    {complaints.map((item) => (
                      <tr key={item._id}>
                        <td>{item.user?.name || "Reporter"}</td>
                        <td>{item.category || item.type}</td>
                        <td>{item.description}</td>
                        <td><Status value={item.status} /></td>
                        <td>
                          {item.status !== "resolved" && item.status !== "rejected" && (
                            <Button type="button" className="button-small" onClick={() => updateComplaint(item._id, "resolved")}>Resolve</Button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </Table>
                ) : <EmptyState title="No complaints" />}
              </Panel>
            )}

            {section === "reviews" && (
              <Panel title="Reviews and ratings">
                {reviews.length ? (
                  <Table headings={["Reviewer", "Reviewee", "Rating", "Review", "Submitted"]}>
                    {reviews.map((item) => (
                      <tr key={item._id}>
                        <td>{item.reviewer?.name || "Reviewer"}</td>
                        <td>{item.reviewee?.name || "Reviewee"}</td>
                        <td><Status value={String(item.rating)} /></td>
                        <td>{item.review || "—"}</td>
                        <td>{item.createdAt ? new Date(item.createdAt).toLocaleString() : "—"}</td>
                      </tr>
                    ))}
                  </Table>
                ) : <EmptyState title="No reviews" />}
              </Panel>
            )}

            {section === "settings" && settings && (
              <>
              {permissions.includes("membershipCode.manage") && (
                <Panel title="Organization Membership Code">
                  <p className="field-note">
                    This code is separate from the Organization Admin login code. People who enter it may request membership; approval is still required.
                  </p>
                  {settings.membershipCodeActive
                    ? <Notice type="success">An Organization Membership Code is active. The code itself is never retrieved or displayed again after this screen is closed.</Notice>
                    : <Notice type="info">No Organization Membership Code is active yet.</Notice>}
                  {membershipCode && user?.role === "organizationAdmin" && (
                    <div className="organization-code-card">
                      <strong>New Organization Membership Code</strong>
                      <code>{membershipCode}</code>
                      <Button type="button" className="button-small" onClick={copyMembershipCode}>Copy code</Button>
                      <p className="field-note">Copy and share this securely now. AVONEX stores only a hash and cannot show it again.</p>
                    </div>
                  )}
                  <div className="inline-actions">
                    {user?.role === "organizationAdmin" && (
                      <Button type="button" disabled={membershipCodeBusy} onClick={rotateMembershipCode}>
                        {membershipCodeBusy
                          ? "Generating..."
                          : settings.membershipCodeActive
                            ? "Generate / rotate code"
                            : "Generate code"}
                      </Button>
                    )}
                    {settings.membershipCodeActive && (
                      <Button type="button" variant="outline" disabled={membershipCodeBusy} onClick={revokeMembershipCode}>
                        Revoke code
                      </Button>
                    )}
                  </div>
                </Panel>
              )}
              {permissions.includes("organization.settings.view") && <Panel title="Organization settings">
                <div className="organization-logo-management">
                  <ImageManagementPanel
                    kind="organization"
                    imageUrl={settings.logoUrl}
                    name={settings.name}
                    shortName={settings.shortName}
                    readOnly={user?.role !== "organizationAdmin"}
                    onSaved={(logoUrl) => {
                      setSettings((current) => ({ ...current, logoUrl }));
                      window.dispatchEvent(new CustomEvent("avonex:organization-logo-updated", {
                        detail: { logoUrl },
                      }));
                    }}
                    onRemoved={() => {
                      setSettings((current) => ({ ...current, logoUrl: "" }));
                      window.dispatchEvent(new CustomEvent("avonex:organization-logo-updated", {
                        detail: { logoUrl: "" },
                      }));
                    }}
                  />
                </div>
                <form className="form-stack" onSubmit={saveSettings}>
                  <Field label="Official login email" type="email" value={settings.officialEmail || ""} disabled hint="Changing this address requires verification by OTP." />
                  <div className="form-row">
                    <Field label="Organization name" value={settings.name} disabled />
                    <Field label="Short name" value={settings.shortName} disabled={!canUpdateSettings} onChange={(event) => setSettings({ ...settings, shortName: event.target.value })} />
                  </div>
                  <Field label="Description" value={settings.description} disabled={!canUpdateSettings} onChange={(event) => setSettings({ ...settings, description: event.target.value })} />
                  <div className="form-row">
                    <Field label="Website" value={settings.website} disabled={!canUpdateSettings} onChange={(event) => setSettings({ ...settings, website: event.target.value })} />
                  </div>
                  <div className="form-row">
                    <Field label="Support email" type="email" value={settings.supportEmail} disabled={!canUpdateSettings} onChange={(event) => setSettings({ ...settings, supportEmail: event.target.value })} />
                    <Field label="Contact phone" type="tel" value={settings.contactPhone} disabled={!canUpdateSettings} onChange={(event) => setSettings({ ...settings, contactPhone: event.target.value })} />
                  </div>
                  <Field label="Address" value={settings.address} disabled={!canUpdateSettings} onChange={(event) => setSettings({ ...settings, address: event.target.value })} />
                  <div className="form-row">
                    <Field label="City" value={settings.city} disabled={!canUpdateSettings} onChange={(event) => setSettings({ ...settings, city: event.target.value })} />
                    <Field label="State" value={settings.state} disabled={!canUpdateSettings} onChange={(event) => setSettings({ ...settings, state: event.target.value })} />
                    <Field label="Country" value={settings.country} disabled={!canUpdateSettings} onChange={(event) => setSettings({ ...settings, country: event.target.value })} />
                  </div>
                  {canUpdateSettings && <Button type="submit">Save organization settings</Button>}
                </form>
              </Panel>}
              {emailChangeStatus?.eligible && (
                <Panel title="Change official login email">
                  {emailChangeCompleted ? (
                    <>
                      <Notice type="info">
                        Your official email has changed. Existing organization access codes and sessions were revoked. The Platform Owner must reissue a code to the new verified email before organization sign-in is available.
                      </Notice>
                      <Button type="button" onClick={signInAfterOfficialEmailChange}>Sign out and return to organization sign-in</Button>
                    </>
                  ) : emailChangeRequest ? (
                    <>
                      <Notice type="info">
                        A verification code was sent only to {emailChangeRequest.recipient}. The current official email remains active until you verify the new address. Codes expire after 10 minutes; resends are limited to once per minute.
                      </Notice>
                      <form className="form-stack" onSubmit={verifyOfficialEmailChange}>
                        <Field
                          label="Six-digit verification code"
                          inputMode="numeric"
                          autoComplete="one-time-code"
                          maxLength={6}
                          pattern="[0-9]{6}"
                          required
                          value={emailChangeOtp}
                          onChange={(event) => setEmailChangeOtp(event.target.value.replace(/\D/g, "").slice(0, 6))}
                        />
                        <Button type="submit" disabled={emailChangeBusy || !/^\d{6}$/.test(emailChangeOtp)}>
                          {emailChangeBusy ? "Verifying..." : "Verify and change official email"}
                        </Button>
                      </form>
                      <div className="form-row">
                        <Field
                          label="Current password or Organization Code to resend"
                          type="password"
                          autoComplete="current-password"
                          value={emailChangeForm.currentPassword}
                          onChange={(event) => setEmailChangeForm((current) => ({ ...current, currentPassword: event.target.value }))}
                        />
                        <Button type="button" variant="outline" disabled={emailChangeBusy} onClick={resendOfficialEmailOtp}>
                          {emailChangeBusy ? "Sending..." : "Resend verification code"}
                        </Button>
                      </div>
                    </>
                  ) : (
                    <form className="form-stack" onSubmit={startOfficialEmailChange}>
                      <Notice type="info">
                        The new email is verified before it replaces the current address. Re-enter your current password or Organization Code. Once changed, current sessions and organization access codes are revoked; a Platform Owner must issue a new code through the OTP-verified reissue workflow.
                      </Notice>
                      <Field
                        label="New official email"
                        type="email"
                        autoComplete="email"
                        required
                        maxLength={254}
                        value={emailChangeForm.newEmail}
                        onChange={(event) => setEmailChangeForm((current) => ({ ...current, newEmail: event.target.value }))}
                      />
                      <Field
                        label="Current password or Organization Code"
                        type="password"
                        autoComplete="current-password"
                        required
                        value={emailChangeForm.currentPassword}
                        onChange={(event) => setEmailChangeForm((current) => ({ ...current, currentPassword: event.target.value }))}
                      />
                      <Button type="submit" disabled={emailChangeBusy}>
                        {emailChangeBusy ? "Sending..." : "Send verification code to new email"}
                      </Button>
                    </form>
                  )}
                </Panel>
              )}
              </>
            )}

            {section === "audit" && (
              <Panel title="Organization audit history">
                {auditLogs.length ? (
                  <Table headings={["Action", "Actor", "Status", "Date"]}>
                    {auditLogs.map((log) => (
                      <tr key={log._id}>
                        <td>{log.action}</td>
                        <td>{log.admin?.name || "Administrator"}</td>
                        <td>{log.newStatus || "—"}</td>
                        <td>{log.createdAt ? new Date(log.createdAt).toLocaleString() : "—"}</td>
                      </tr>
                    ))}
                  </Table>
                ) : <EmptyState title="No audit events" />}
              </Panel>
            )}
          </>
        )}
      </main>
    </div>
  );
};

export default OrganizationDashboardPage;
