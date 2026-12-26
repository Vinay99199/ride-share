import { useCallback, useEffect, useRef, useState } from "react";
import { Link, Navigate, useParams, useSearchParams } from "react-router-dom";
import { adminApi } from "../api/admin";
import { errorMessage } from "../api/client";
import { useAuth } from "../context/AuthContext";
import LocationPicker from "../components/LocationPicker";
import { OrganizationLogo, UserAvatar, VehicleVisual } from "../components/VisualAssets";
import {
  Button,
  EmptyState,
  Field,
  Notice,
  PageHeading,
  Panel,
  PhotoHero,
  SelectField,
  Spinner,
  Status,
  formatDate,
  rideLocation,
} from "../components/UI";
import {
  AnimatedCounter,
  ScrollReveal,
  StaggerGroup,
  StaggerItem,
} from "../components/Motion";

const pageTitles = {
  users: "User management",
  organizations: "Organization management",
  "organization-applications": "Organization applications",
  monitoring: "Ride and booking monitoring",
  reports: "Reports and ratings",
  analytics: "Platform analytics",
  audit: "Administration audit log",
};

const platformMetrics = {
  totalUsers: {
    label: "Community members",
    detail: "Registered across the platform",
    mark: "US",
  },
  verifiedUsers: {
    label: "Verified members",
    detail: "Identity checks completed",
    mark: "ID",
  },
  driverApplications: {
    label: "Driver applications",
    detail: "Applications received",
    mark: "DR",
  },
  identityVerifications: {
    label: "Identity checks",
    detail: "Checks submitted",
    mark: "ID",
  },
  organizations: {
    label: "Organizations",
    detail: "Partner communities",
    mark: "OR",
  },
  rides: {
    label: "Rides",
    detail: "Published on AVONEX",
    mark: "RD",
  },
  bookings: {
    label: "Bookings",
    detail: "Ride reservations",
    mark: "BK",
  },
  ratings: {
    label: "Ratings",
    detail: "Community feedback",
    mark: "RT",
  },
  averageRating: {
    label: "Average rating",
    detail: "Out of 5",
    mark: "5",
  },
};

const emptyOrganization = {
  name: "",
  shortName: "",
  type: "company",
  city: "",
  state: "Uttar Pradesh",
  country: "India",
  address: "",
  isActive: true,
  approvalStatus: "approved",
  approvalReason: "",
  reason: "",
};

const Table = ({ headings, children }) => (
  <div className="admin-table-wrap">
    <table className="admin-table">
      <thead><tr>{headings.map((heading) => <th key={heading}>{heading}</th>)}</tr></thead>
      <tbody>{children}</tbody>
    </table>
  </div>
);

const Pagination = ({ page, totalPages, onPageChange }) => (
  totalPages > 1 && (
    <div className="admin-pagination">
      <Button
        type="button"
        variant="outline"
        className="button-small"
        disabled={page <= 1}
        onClick={() => onPageChange(page - 1)}
      >
        Previous
      </Button>
      <span>Page {page} of {totalPages}</span>
      <Button
        type="button"
        variant="outline"
        className="button-small"
        disabled={page >= totalPages}
        onClick={() => onPageChange(page + 1)}
      >
        Next
      </Button>
    </div>
  )
);

const monthLabel = new Intl.DateTimeFormat("en", {
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

const formatSeriesLabel = (value) =>
  value.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());

const statusClass = (value) => {
  const key = value.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  return ["registrations", "scheduled", "completed", "cancelled", "pending", "confirmed", "rejected"].includes(key)
    ? `analytics-status-${key}`
    : "analytics-status-other";
};

const monthlySeries = (records, defaultSeriesLabel) => {
  const months = new Map();
  for (const record of Array.isArray(records) ? records : []) {
    const year = Number(record?._id?.year);
    const month = Number(record?._id?.month);
    const count = Number(record?.count);
    if (
      !Number.isInteger(year) ||
      !Number.isInteger(month) ||
      month < 1 ||
      month > 12 ||
      !Number.isFinite(count) ||
      count < 0
    ) {
      continue;
    }

    const key = `${year}-${String(month).padStart(2, "0")}`;
    if (!months.has(key)) {
      months.set(key, {
        key,
        label: monthLabel.format(new Date(Date.UTC(year, month - 1, 1))),
        values: {},
      });
    }
    const status = typeof record?._id?.status === "string"
      ? record._id.status
      : defaultSeriesLabel;
    const values = months.get(key).values;
    values[status] = (values[status] || 0) + count;
  }
  return [...months.values()].sort((left, right) => left.key.localeCompare(right.key));
};

const TrendPanel = ({ title, records, defaultSeriesLabel }) => {
  const rows = monthlySeries(records, defaultSeriesLabel);
  const series = [...new Set(rows.flatMap((row) => Object.keys(row.values)))].sort();
  const maximum = Math.max(
    1,
    ...rows.map((row) => Object.values(row.values).reduce((sum, value) => sum + value, 0))
  );

  return (
    <Panel title={title}>
      {rows.length ? (
        <div className="analytics-chart">
          <div className="analytics-legend" aria-label="Chart legend">
            {series.map((name) => (
              <span key={name}>
                <i className={`analytics-legend-swatch ${statusClass(name)}`} />
                {formatSeriesLabel(name)}
              </span>
            ))}
          </div>
          <div className="analytics-chart-rows">
            {rows.map((row) => {
              const total = Object.values(row.values).reduce((sum, value) => sum + value, 0);
              const description = series
                .map((name) => `${formatSeriesLabel(name)}: ${row.values[name] || 0}`)
                .join(", ");
              return (
                <div className="analytics-chart-row" key={row.key}>
                  <span className="analytics-chart-month">{row.label}</span>
                  <div
                    className="analytics-chart-track"
                    role="img"
                    aria-label={`${row.label}: ${description}`}
                  >
                    {series.map((name) => {
                      const count = row.values[name] || 0;
                      return count > 0 ? (
                        <span
                          key={name}
                          className={`analytics-chart-segment ${statusClass(name)}`}
                          style={{ width: `${(count / maximum) * 100}%` }}
                          title={`${formatSeriesLabel(name)}: ${count}`}
                        />
                      ) : null;
                    })}
                  </div>
                  <strong className="analytics-chart-total">{total.toLocaleString()}</strong>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <EmptyState title="No trend data available" description="Monthly activity will appear here when records are available." />
      )}
    </Panel>
  );
};

const AdminDataPage = () => {
  const { section } = useParams();
  const [searchParams] = useSearchParams();
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [searchText, setSearchText] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [monitorRidePage, setMonitorRidePage] = useState(1);
  const [monitorBookingPage, setMonitorBookingPage] = useState(1);
  const [monitorRideStatus, setMonitorRideStatus] = useState("");
  const [monitorRideFrom, setMonitorRideFrom] = useState("");
  const [monitorRideTo, setMonitorRideTo] = useState("");
  const [monitorBookingStatus, setMonitorBookingStatus] = useState("");
  const [reportPage, setReportPage] = useState(1);
  const [ratingPage, setRatingPage] = useState(1);
  const [reportStatus, setReportStatus] = useState("");
  const [ratingValue, setRatingValue] = useState("");
  const [auditEntityType, setAuditEntityType] = useState(
    () => searchParams.get("entityType") || ""
  );
  const [roleFilter, setRoleFilter] = useState("");
  const [identityFilter, setIdentityFilter] = useState("");
  const [activeFilter, setActiveFilter] = useState("");
  const [organizationFilter, setOrganizationFilter] = useState("");
  const [membershipFilter, setMembershipFilter] = useState("");
  const [applicationTab, setApplicationTab] = useState("review");
  const [organizationOptions, setOrganizationOptions] = useState([]);
  const [reasons, setReasons] = useState({});
  const [roleChanges, setRoleChanges] = useState({});
  const [organizationForm, setOrganizationForm] = useState(emptyOrganization);
  const [editingOrganizationId, setEditingOrganizationId] = useState("");
  const [mainAdminTarget, setMainAdminTarget] = useState("");
  const [mainAdminReason, setMainAdminReason] = useState("");
  const [mainAdminRevocationReason, setMainAdminRevocationReason] = useState("");
  const [adminCandidateSearch, setAdminCandidateSearch] = useState("");
  const [organizationHistoryPage, setOrganizationHistoryPage] = useState(1);
  const [organizationHistoryTotalPages, setOrganizationHistoryTotalPages] = useState(1);
  const [organizationHistoryLoading, setOrganizationHistoryLoading] = useState(false);
  const [workingId, setWorkingId] = useState("");
  const [selectedDetail, setSelectedDetail] = useState(null);
  const loadSequence = useRef(0);
  const detailLoadSequence = useRef(0);

  const loadData = useCallback(async () => {
    const requestId = ++loadSequence.current;
    setLoading(true);
    setError("");
    setData(null);
    try {
      let result;
      if (section === "users") {
        if (user?.role === "superAdmin") {
          const organizationResult = await adminApi.organizations({ page: 1, limit: 100 });
          setOrganizationOptions(organizationResult.organizations || []);
        }
        result = await adminApi.users({
          page,
          limit: 20,
          search,
          ...(roleFilter ? { role: roleFilter } : {}),
          ...(identityFilter ? { verificationStatus: identityFilter } : {}),
          ...(activeFilter ? { isActive: activeFilter } : {}),
          ...(organizationFilter ? { organizationId: organizationFilter } : {}),
          ...(membershipFilter ? { membershipStatus: membershipFilter } : {}),
        });
      } else if (section === "organizations") {
        result = await adminApi.organizations({
          page,
          limit: 20,
          search,
          ...(activeFilter ? { isActive: activeFilter } : {}),
        });
      } else if (section === "organization-applications") {
        const [applications, statistics] = await Promise.all([
          adminApi.organizationApplications({
            page,
            limit: 20,
            search,
            status: applicationTab === "review"
              ? "pending,under_review,additional_information_required"
              : "rejected",
          }),
          adminApi.organizationStatistics(),
        ]);
        result = { ...applications, statistics };
      } else if (section === "monitoring") {
        const [rides, bookings] = await Promise.all([
          adminApi.rides({
            page: monitorRidePage,
            limit: 20,
            ...(monitorRideStatus ? { status: monitorRideStatus } : {}),
            ...(monitorRideFrom ? { from: monitorRideFrom } : {}),
            ...(monitorRideTo ? { to: monitorRideTo } : {}),
          }),
          adminApi.bookings({
            page: monitorBookingPage,
            limit: 20,
            ...(monitorBookingStatus ? { status: monitorBookingStatus } : {}),
          }),
        ]);
        result = { rides, bookings };
      } else if (section === "reports") {
        const [reports, ratings] = await Promise.all([
          adminApi.reports({
            page: reportPage,
            limit: 20,
            ...(reportStatus ? { status: reportStatus } : {}),
          }),
          adminApi.ratings({
            page: ratingPage,
            limit: 20,
            ...(ratingValue ? { rating: ratingValue } : {}),
          }),
        ]);
        result = { reports, ratings };
      } else if (section === "analytics") {
        const [dashboard, analytics] = await Promise.all([
          adminApi.dashboard(),
          adminApi.analytics(),
        ]);
        result = { dashboard: dashboard.stats, analytics };
      } else if (section === "audit") {
        result = await adminApi.auditLogs({
          page,
          limit: 20,
          ...(auditEntityType ? { entityType: auditEntityType } : {}),
        });
      } else {
        result = null;
      }
      if (requestId === loadSequence.current) setData(result);
    } catch (requestError) {
      if (requestId === loadSequence.current) {
        setError(errorMessage(requestError));
      }
    } finally {
      if (requestId === loadSequence.current) setLoading(false);
    }
  }, [
    activeFilter,
    applicationTab,
    auditEntityType,
    identityFilter,
    membershipFilter,
    monitorBookingPage,
    monitorBookingStatus,
    monitorRideFrom,
    monitorRidePage,
    monitorRideStatus,
    monitorRideTo,
    organizationFilter,
    page,
    ratingPage,
    ratingValue,
    reportPage,
    reportStatus,
    roleFilter,
    search,
    section,
    user?.role,
  ]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    setSelectedDetail(null);
  }, [section]);

  if (!pageTitles[section]) return <Navigate to="/platform-control" replace />;
  if (["organizations", "organization-applications"].includes(section) && user?.role !== "superAdmin") {
    return <Navigate to="/platform-control" replace />;
  }

  const runAction = async (id, action, successMessage) => {
    setWorkingId(id);
    setError("");
    setSuccess("");
    try {
      await action();
      setSuccess(successMessage);
      await loadData();
      return true;
    } catch (requestError) {
      if (
        requestError.response?.data?.applicationApproved ||
        requestError.response?.data?.emailRetryable
      ) {
        await loadData();
      }
      setError(errorMessage(requestError));
      return false;
    } finally {
      setWorkingId("");
    }
  };

  const loadDetails = async (kind, id) => {
    const requestId = ++detailLoadSequence.current;
    setSelectedDetail({ kind, loading: true });
    setError("");
    try {
      if (kind === "organization") {
        const [record, members, history] = await Promise.all([
          adminApi.organization(id),
          adminApi.users({
            organizationId: id,
            membershipStatus: "active",
            isActive: "true",
            page: 1,
            limit: 100,
          }),
          adminApi.auditLogs({
            organizationId: id,
            entityType: "organization",
            page: 1,
            limit: 20,
          }),
        ]);
        if (requestId !== detailLoadSequence.current) return;
        setSelectedDetail({
          kind,
          record,
          candidates: members.users || [],
          history: history.auditLogs || [],
        });
        setOrganizationHistoryPage(history.page || 1);
        setOrganizationHistoryTotalPages(history.totalPages || 1);
        setMainAdminTarget("");
        setMainAdminReason("");
        setMainAdminRevocationReason("");
        setAdminCandidateSearch("");
        return;
      }
      const request = {
        user: adminApi.user,
        ride: adminApi.ride,
        booking: adminApi.booking,
      }[kind];
      const record = await request(id);
      if (requestId !== detailLoadSequence.current) return;
      setSelectedDetail({ kind, record });
    } catch (requestError) {
      if (requestId !== detailLoadSequence.current) return;
      setSelectedDetail(null);
      setError(errorMessage(requestError));
    }
  };

  const searchOrganizationMembers = async (organizationId) => {
    const requestId = detailLoadSequence.current;
    setError("");
    try {
      const members = await adminApi.users({
        organizationId,
        membershipStatus: "active",
        isActive: "true",
        search: adminCandidateSearch.trim(),
        page: 1,
        limit: 100,
      });
      if (requestId !== detailLoadSequence.current) return;
      setSelectedDetail((current) =>
        current?.kind === "organization" &&
        current.record?._id === organizationId
          ? { ...current, candidates: members.users || [] }
          : current
      );
    } catch (requestError) {
      setError(errorMessage(requestError));
    }
  };

  const loadOlderOrganizationHistory = async (organizationId) => {
    if (organizationHistoryPage >= organizationHistoryTotalPages) return;
    const requestId = detailLoadSequence.current;
    const nextPage = organizationHistoryPage + 1;
    setOrganizationHistoryLoading(true);
    setError("");
    try {
      const result = await adminApi.auditLogs({
        organizationId,
        entityType: "organization",
        page: nextPage,
        limit: 20,
      });
      if (requestId !== detailLoadSequence.current) return;
      setSelectedDetail((current) =>
        current?.kind === "organization" &&
        current.record?._id === organizationId
          ? {
              ...current,
              history: [...(current.history || []), ...(result.auditLogs || [])],
            }
          : current
      );
      setOrganizationHistoryPage(result.page || nextPage);
      setOrganizationHistoryTotalPages(result.totalPages || 1);
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setOrganizationHistoryLoading(false);
    }
  };

  const transferMainAdmin = async (event) => {
    event.preventDefault();
    if (!selectedDetail?.record?._id || !mainAdminTarget) return;
    const organizationId = selectedDetail.record._id;
    const saved = await runAction(
      organizationId,
      () =>
        adminApi.transferOrganizationMainAdmin(organizationId, {
          adminId: mainAdminTarget,
          reason: mainAdminReason.trim(),
        }),
      "Organization main admin transferred."
    );
    if (saved) await loadDetails("organization", organizationId);
  };

  const revokeMainAdmin = async (event) => {
    event.preventDefault();
    if (!selectedDetail?.record?._id || !selectedDetail.record.adminId) return;
    const organizationId = selectedDetail.record._id;
    if (!window.confirm("Revoke Main Admin access and invalidate the administrator's active sessions?")) return;
    const saved = await runAction(
      organizationId,
      () =>
        adminApi.revokeOrganizationMainAdmin(organizationId, {
          reason: mainAdminRevocationReason.trim(),
        }),
      "Organization Main Admin access revoked."
    );
    if (saved) await loadDetails("organization", organizationId);
  };

  const setOrganizationField = (field, value) =>
    setOrganizationForm((current) => ({ ...current, [field]: value }));

  const saveOrganization = async (event) => {
    event.preventDefault();
    const body = {
      name: organizationForm.name,
      shortName: organizationForm.shortName,
      type: organizationForm.type,
      city: organizationForm.city,
      state: organizationForm.state,
      country: organizationForm.country,
      address: organizationForm.address,
      isActive: organizationForm.isActive,
      approvalStatus: organizationForm.approvalStatus,
      approvalReason: organizationForm.approvalReason.trim(),
      ...(organizationForm.reason.trim()
        ? { reason: organizationForm.reason.trim() }
        : {}),
    };
    const saved = await runAction(
      editingOrganizationId || "new",
      () => adminApi.updateOrganization(editingOrganizationId, body),
      "Organization updated."
    );
    if (saved) {
      setEditingOrganizationId("");
      setOrganizationForm(emptyOrganization);
    }
  };

  return (
    <div className="page">
      {section === "analytics" ? (
        <PhotoHero
          image="passengerJourney"
          className="platform-owner-analytics-hero"
          eyebrow="AVONEX PLATFORM · OWNER OVERVIEW"
          title="Every journey, in one view."
          description="Monitor community growth, mobility activity, and partner organizations from one clear workspace."
          action={
            <div className="platform-owner-hero-actions">
              <Link className="button button-primary" to="/platform-control/review-center">
                Open review center
              </Link>
              <Link className="button button-light" to="/platform-control/notifications">
                View notifications
              </Link>
            </div>
          }
        />
      ) : (
        <PageHeading
          eyebrow="AUTHORIZED ADMINISTRATION"
          title={pageTitles[section]}
          description={`${user?.role === "superAdmin" ? "Platform-wide" : "Organization-scoped"} data · signed in as ${user?.role}.`}
        />
      )}
      {error && <Notice>{error}</Notice>}
      {success && <Notice type="success">{success}</Notice>}
      {loading ? <Spinner label="Loading authorized admin data..." /> : (
        <>
          {section === "users" && (
            <Panel title="Users">
              {selectedDetail?.kind === "user" && (
                <Panel
                  title="User details"
                  action={<Button type="button" variant="outline" className="button-small" onClick={() => setSelectedDetail(null)}>Close</Button>}
                >
                  {selectedDetail.loading ? <Spinner /> : (
                    <div className="profile-facts">
                      <div><span>Name</span><b>{selectedDetail.record.name}</b></div>
                      <div><span>Email</span><b>{selectedDetail.record.email}</b></div>
                      <div><span>Phone</span><b>{selectedDetail.record.phone || "—"}</b></div>
                      <div><span>Role</span><b>{selectedDetail.record.role}</b></div>
                      <div><span>Organization</span><b>{selectedDetail.record.organization?.name || "—"}</b></div>
                      <div><span>Account</span><Status value={selectedDetail.record.isActive === false ? "inactive" : "active"} /></div>
                      <div><span>Email verification</span><Status value={selectedDetail.record.isEmailVerified ? "verified" : "pending"} /></div>
                      <div><span>Identity</span><Status value={selectedDetail.record.verificationStatus || "pending"} /></div>
                      <div><span>Created</span><b>{formatDate(selectedDetail.record.createdAt)}</b></div>
                      <div><span>Updated</span><b>{formatDate(selectedDetail.record.updatedAt)}</b></div>
                    </div>
                  )}
                </Panel>
              )}
              <form className="admin-search-form" onSubmit={(event) => { event.preventDefault(); setPage(1); setSearch(searchText.trim()); }}>
                <Field label="Search name, email or phone" value={searchText} maxLength="100" onChange={(event) => setSearchText(event.target.value)} />
                <SelectField label="Role" value={roleFilter} onChange={(event) => { setPage(1); setRoleFilter(event.target.value); }}>
                  <option value="">All roles</option><option value="user">User</option><option value="organizationAdmin">Organization admin</option><option value="superAdmin">SuperAdmin</option>
                </SelectField>
                {user?.role === "superAdmin" && (
                  <SelectField label="Organization" value={organizationFilter} onChange={(event) => { setPage(1); setOrganizationFilter(event.target.value); }}>
                    <option value="">All organizations</option>
                    {organizationOptions.map((organization) => (
                      <option key={organization._id} value={organization._id}>{organization.name}</option>
                    ))}
                  </SelectField>
                )}
                <SelectField label="Membership" value={membershipFilter} onChange={(event) => { setPage(1); setMembershipFilter(event.target.value); }}>
                  <option value="">All memberships</option>
                  <option value="active">Active</option>
                  <option value="pending">Pending</option>
                  <option value="suspended">Suspended</option>
                  <option value="rejected">Rejected</option>
                  <option value="unlinked">Unlinked</option>
                </SelectField>
                <SelectField label="Identity status" value={identityFilter} onChange={(event) => { setPage(1); setIdentityFilter(event.target.value); }}>
                  <option value="">All statuses</option><option value="not_submitted">Not submitted</option><option value="pending">Pending</option><option value="verified">Verified</option><option value="rejected">Rejected</option>
                </SelectField>
                <SelectField label="Account" value={activeFilter} onChange={(event) => { setPage(1); setActiveFilter(event.target.value); }}>
                  <option value="">All accounts</option><option value="true">Active</option><option value="false">Inactive</option>
                </SelectField>
                <Button type="submit" className="button-small">Search</Button>
              </form>
              {data?.users?.length ? (
                <Table headings={["User", "Organization", "Role", "Identity", "Membership", "Account", "Details"]}>
                  {data.users.map((item) => {
                    const active = item.isActive !== false;
                    return (
                      <tr key={item._id}>
                        <td><div className="admin-person-cell"><UserAvatar name={item.name} imageUrl={item.profileImageUrl} size="small" /><div><strong>{item.name}</strong><br /><span>{item.email}</span><br /><span>{item.phone}</span></div></div></td>
                        <td>{item.organization?.name ? <div className="admin-organization-cell"><OrganizationLogo name={item.organization.name} shortName={item.organization.shortName} imageUrl={item.organization.logoUrl} />{item.organization.name}</div> : "—"}</td>
                        <td>
                          {item.role}
                          {user?.role === "superAdmin" && item._id !== user?._id && (
                            <div className="admin-role-editor">
                              <SelectField
                                label={`Change role for ${item.name}`}
                                value={roleChanges[item._id]?.role || item.role}
                                onChange={(event) => setRoleChanges((current) => ({
                                  ...current,
                                  [item._id]: {
                                    ...current[item._id],
                                    role: event.target.value,
                                  },
                                }))}
                              >
                                {item.role === "user" && (
                                  <option value="user">Legacy user</option>
                                )}
                                {item.role === "organization" && (
                                  <option value="organization">Organization account</option>
                                )}
                                <option value="passenger">Passenger</option>
                                <option value="driver">Driver</option>
                                <option value="organizationAdmin">Organization admin</option>
                                <option value="superAdmin">SuperAdmin</option>
                              </SelectField>
                              <textarea
                                aria-label={`Reason for changing ${item.name}'s role`}
                                placeholder="Audit reason (5-500 chars)"
                                minLength="5"
                                maxLength="500"
                                value={roleChanges[item._id]?.reason || ""}
                                onChange={(event) => setRoleChanges((current) => ({
                                  ...current,
                                  [item._id]: {
                                    ...current[item._id],
                                    reason: event.target.value,
                                  },
                                }))}
                              />
                              <Button
                                type="button"
                                variant="outline"
                                className="button-small"
                                disabled={
                                  workingId === `role-${item._id}` ||
                                  (roleChanges[item._id]?.role || item.role) === item.role ||
                                  (roleChanges[item._id]?.reason || "").trim().length < 5
                                }
                                onClick={async () => {
                                  const saved = await runAction(
                                    `role-${item._id}`,
                                    () => adminApi.setUserRole(item._id, {
                                      role: roleChanges[item._id].role,
                                      reason: roleChanges[item._id].reason.trim(),
                                    }),
                                    "Account role updated and recorded in the audit log."
                                  );
                                  if (saved) {
                                    setRoleChanges((current) => {
                                      const next = { ...current };
                                      delete next[item._id];
                                      return next;
                                    });
                                  }
                                }}
                              >
                                Save role
                              </Button>
                            </div>
                          )}
                        </td>
                        <td><Status value={item.verificationStatus} /></td>
                        <td>
                          <Status value={item.membership?.status || "unlinked"} />
                          {item.membership?.organizationEmail && (
                            <><br /><span>{item.membership.organizationEmail}</span></>
                          )}
                        </td>
                        <td>
                          <Status value={active ? "active" : "inactive"} />
                          {["user", "passenger", "driver"].includes(item.role) && item._id !== user?._id && (
                            <>
                              <textarea
                                aria-label={`Reason for changing ${item.name}'s account status`}
                                placeholder="Reason (5-500 chars)"
                                maxLength="500"
                                value={reasons[item._id] || ""}
                                onChange={(event) => setReasons((current) => ({ ...current, [item._id]: event.target.value }))}
                              />
                              <Button
                                type="button"
                                variant={active ? "outline" : "primary"}
                                className="button-small"
                                disabled={workingId === item._id || (reasons[item._id] || "").trim().length < 5}
                                onClick={() => runAction(
                                  item._id,
                                  () => adminApi.setUserActive(item._id, {
                                    isActive: !active,
                                    reason: reasons[item._id].trim(),
                                  }),
                                  `User account ${active ? "deactivated" : "activated"}.`
                                )}
                              >
                                {active ? "Deactivate" : "Activate"}
                              </Button>
                            </>
                          )}
                        </td>
                        <td>
                          <Button type="button" variant="outline" className="button-small" onClick={() => loadDetails("user", item._id)}>
                            View
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </Table>
              ) : <EmptyState title="No users found" description="Try a different search." />}
              <Pagination page={data?.page || page} totalPages={data?.totalPages || 1} onPageChange={setPage} />
            </Panel>
          )}

          {section === "organization-applications" && (
            <div className="admin-data-grid">
              {data?.statistics && (
                <StaggerGroup className="admin-stats-grid">
                  {Object.entries(data.statistics).map(([label, value]) => (
                    <StaggerItem as="article" key={label} className="panel stat-card">
                      <span>{label.replaceAll(/([A-Z])/g, " $1")}</span>
                      <strong>{typeof value === "number" ? <AnimatedCounter value={value} /> : value}</strong>
                    </StaggerItem>
                  ))}
                </StaggerGroup>
              )}
              <Panel title="Legacy organization applications">
                <Notice type="info">
                  Public organization applications are closed. These historical records cannot issue access codes; create new organizations through OTP-verified Organization Setup.
                </Notice>
                <div className="registration-mode-switch application-status-tabs" role="tablist" aria-label="Organization application stages">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={applicationTab === "review"}
                    className={applicationTab === "review" ? "active" : ""}
                    onClick={() => { setPage(1); setApplicationTab("review"); }}
                  >
                    Pending / under review
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={applicationTab === "closed"}
                    className={applicationTab === "closed" ? "active" : ""}
                    onClick={() => { setPage(1); setApplicationTab("closed"); }}
                  >
                    Rejected history
                  </button>
                </div>
                {data?.applications?.length ? (
                  <Table headings={["Application", "Organization", "Contact Email", "Representative", "Website", "Documents", "Full Details", "Status", "Approval email"]}>
                    {data.applications.map((item) => (
                      <tr key={item.id}>
                        <td><strong>{item.referenceId}</strong><br /><span>{formatDate(item.createdAt)}</span></td>
                        <td><strong>{item.organizationName}</strong><br /><span>{item.organizationType}</span></td>
                        <td>{item.contactEmail}<br /><span>{item.contactPhone}</span></td>
                        <td>{item.representativeName}<br /><span>{item.representativeEmail}</span></td>
                        <td>{item.website ? <a href={item.website} target="_blank" rel="noopener noreferrer">Website</a> : "—"}</td>
                        <td>{item.verificationDocuments?.length ? item.verificationDocuments.map((document, index) => (
                          <span key={document}>
                            {index > 0 && <br />}
                            <a href={document} target="_blank" rel="noopener noreferrer">Document {index + 1}</a>
                          </span>
                        )) : "No documents submitted"}</td>
                        <td>
                          <details>
                            <summary>Review complete application</summary>
                            <div className="organization-application-details">
                              <p><b>Address:</b> {[item.address, item.city, item.state, item.country].filter(Boolean).join(", ")}</p>
                              <p><b>Description:</b> {item.description || "—"}</p>
                              <p><b>Logo:</b> {item.logoUrl ? <a href={item.logoUrl} target="_blank" rel="noopener noreferrer">Open logo</a> : "—"}</p>
                              <p><b>Representative designation:</b> {item.designation}</p>
                              <p><b>Representative phone:</b> {item.representativePhone}</p>
                              <p><b>Approximate members:</b> {item.approximateMembers?.toLocaleString() || "—"}</p>
                              <p><b>Reason for joining:</b> {item.reasonForJoining}</p>
                              <p><b>Additional information:</b> {item.additionalInformation || "—"}</p>
                            </div>
                          </details>
                        </td>
                        <td><Status value={item.status} /></td>
                        <td><Status value={item.approvalEmailStatus} /></td>
                      </tr>
                    ))}
                  </Table>
                ) : (
                  <EmptyState
                    title={applicationTab === "review" ? "No open legacy requests" : "No rejected legacy requests"}
                    description="New organization setup is handled through the OTP-verified Platform Owner workflow."
                  />
                )}
                <Pagination page={data?.page || page} totalPages={data?.totalPages || 1} onPageChange={setPage} />
              </Panel>
            </div>
          )}

          {section === "organizations" && (
            <div className="admin-data-grid">
              {selectedDetail?.kind === "organization" && (
                <Panel
                  title="Organization details"
                  action={<Button type="button" variant="outline" className="button-small" onClick={() => setSelectedDetail(null)}>Close</Button>}
                >
                  {selectedDetail.loading ? <Spinner /> : (
                    <div className="profile-facts">
                      <div><span>Name</span><b>{selectedDetail.record.name}</b></div>
                      <div><span>Type</span><b>{selectedDetail.record.type}</b></div>
                      <div><span>Official email</span><b>{selectedDetail.record.officialEmail || "—"}</b></div>
                      <div><span>Contact</span><b>{selectedDetail.record.contactPerson || "—"} · {selectedDetail.record.contactPhone || "—"}</b></div>
                      <div><span>Address</span><b>{[selectedDetail.record.address, selectedDetail.record.city, selectedDetail.record.state, selectedDetail.record.country].filter(Boolean).join(", ") || "—"}</b></div>
                      <div><span>Website</span><b>{selectedDetail.record.website || "—"}</b></div>
                      <div><span>Approval</span><Status value={selectedDetail.record.approvalStatus || "approved"} /></div>
                      <div><span>Account</span><Status value={selectedDetail.record.isActive === false ? "inactive" : "active"} /></div>
                      <div><span>Main admin</span><b>{selectedDetail.candidates?.find((member) => member._id === selectedDetail.record.adminId)?.name || selectedDetail.record.adminId || "Unassigned"}</b></div>
                      <div><span>Created</span><b>{formatDate(selectedDetail.record.createdAt)}</b></div>
                      <div><span>Updated</span><b>{formatDate(selectedDetail.record.updatedAt)}</b></div>
                    </div>
                  )}
                </Panel>
              )}
              {selectedDetail?.kind === "organization" && !selectedDetail.loading && (
                <>
                  <Panel title="Transfer main admin">
                    <Notice type="info">
                      The selected account must be active and have an active, verified organization membership. The server verifies eligibility and records the transfer.
                    </Notice>
                    <form className="admin-form-grid" onSubmit={transferMainAdmin}>
                      <Field
                        label="Search active members"
                        value={adminCandidateSearch}
                        onChange={(event) => setAdminCandidateSearch(event.target.value)}
                        maxLength="100"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        className="button-small"
                        onClick={() => searchOrganizationMembers(selectedDetail.record._id)}
                      >
                        Search members
                      </Button>
                      <SelectField
                        label="New main admin"
                        value={mainAdminTarget}
                        onChange={(event) => setMainAdminTarget(event.target.value)}
                      >
                        <option value="">Select an active member</option>
                        {selectedDetail.candidates
                          ?.filter((member) =>
                            member._id !== selectedDetail.record.adminId &&
                            ["user", "passenger", "driver", "organizationAdmin", "organizationSubAdmin"].includes(member.role)
                          )
                          .map((member) => (
                          <option key={member._id} value={member._id}>
                            {member.name} · {member.email}
                          </option>
                          ))}
                      </SelectField>
                      <Field
                        label="Audit reason (5-500 characters)"
                        required
                        value={mainAdminReason}
                        maxLength="500"
                        onChange={(event) => setMainAdminReason(event.target.value)}
                      />
                      <Button
                        type="submit"
                        disabled={!mainAdminTarget || mainAdminReason.trim().length < 5 || Boolean(workingId)}
                      >
                        Transfer main admin
                      </Button>
                    </form>
                  </Panel>
                  {selectedDetail.record.adminId && (
                    <Panel title="Revoke main admin">
                      <Notice type="info">
                        Revocation removes organization access, invalidates the account's active sessions, and records the decision.
                      </Notice>
                      <form className="admin-form-grid" onSubmit={revokeMainAdmin}>
                        <Field
                          label="Audit reason (5-500 characters)"
                          required
                          value={mainAdminRevocationReason}
                          maxLength="500"
                          onChange={(event) => setMainAdminRevocationReason(event.target.value)}
                        />
                        <Button
                          type="submit"
                          variant="danger"
                          disabled={mainAdminRevocationReason.trim().length < 5 || Boolean(workingId)}
                        >
                          Revoke main admin
                        </Button>
                      </form>
                    </Panel>
                  )}
                  <Panel title="Organization and access-code history">
                    {selectedDetail.history?.length ? (
                      <Table headings={["Action", "Administrator", "Date", "Reason"]}>
                        {selectedDetail.history.map((entry) => (
                          <tr key={entry._id}>
                            <td>{entry.action}</td>
                            <td>{entry.admin?.name || "—"}</td>
                            <td>{formatDate(entry.createdAt)}</td>
                            <td>{entry.reason || "—"}</td>
                          </tr>
                        ))}
                      </Table>
                    ) : (
                      <EmptyState
                        title="No audit history found"
                        description="Organization setup, membership code, administrator, and access-code actions will be listed here."
                      />
                    )}
                    {organizationHistoryPage < organizationHistoryTotalPages && (
                      <Button
                        type="button"
                        variant="outline"
                        className="button-small"
                        disabled={organizationHistoryLoading}
                        onClick={() => loadOlderOrganizationHistory(selectedDetail.record._id)}
                      >
                        {organizationHistoryLoading ? "Loading history..." : "Load older history"}
                      </Button>
                    )}
                  </Panel>
                </>
              )}
              <Panel title="Edit organization">
                {!editingOrganizationId ? (
                  <Notice type="info">
                    New organizations must be created through <a href="/platform-control/organization-setup">OTP-verified Organization Setup</a>.
                  </Notice>
                ) : (
                <form className="admin-form-grid" onSubmit={saveOrganization}>
                  <Field label="Organization name" required value={organizationForm.name} maxLength="120" onChange={(event) => setOrganizationField("name", event.target.value)} />
                  <Field label="Short name (optional)" value={organizationForm.shortName} maxLength="40" onChange={(event) => setOrganizationField("shortName", event.target.value)} />
                  <SelectField label="Type" value={organizationForm.type} onChange={(event) => setOrganizationField("type", event.target.value)}>
                    <option value="company">Company</option>
                    <option value="college">College</option>
                    <option value="university">University</option>
                    <option value="institute">Institute</option>
                    <option value="school">School</option>
                    <option value="institution">Institution</option>
                    <option value="other">Other</option>
                  </SelectField>
                  <Field label="City" value={organizationForm.city} maxLength="100" onChange={(event) => setOrganizationField("city", event.target.value)} />
                  <Field label="State" value={organizationForm.state} maxLength="100" onChange={(event) => setOrganizationField("state", event.target.value)} />
                  <Field label="Country" value={organizationForm.country} maxLength="100" onChange={(event) => setOrganizationField("country", event.target.value)} />
                  <LocationPicker
                    key={editingOrganizationId || "new-organization-address"}
                    label="Organization address"
                    initialQuery={organizationForm.address}
                    onChange={(location) =>
                      setOrganizationField("address", location?.address || "")
                    }
                  />
                  <Notice type="info">
                    Organization membership is managed through Organization Membership Codes; email domains do not determine eligibility.
                  </Notice>
                  <SelectField label="Account status" value={String(organizationForm.isActive)} onChange={(event) => setOrganizationField("isActive", event.target.value === "true")}>
                    <option value="true">Active</option>
                    <option value="false">Inactive</option>
                  </SelectField>
                  {editingOrganizationId && (
                    <>
                      <SelectField label="Verification decision" value={organizationForm.approvalStatus} onChange={(event) => {
                        const approvalStatus = event.target.value;
                        setOrganizationForm((current) => ({
                          ...current,
                          approvalStatus,
                          ...(approvalStatus === "approved" ? { approvalReason: "" } : {}),
                        }));
                      }}>
                        <option value="pending">Pending</option>
                        <option value="approved">Approved</option>
                        <option value="rejected">Rejected</option>
                      </SelectField>
                      <Field label="Decision reason (required to reject)" value={organizationForm.approvalReason} maxLength="500" onChange={(event) => setOrganizationField("approvalReason", event.target.value)} />
                    </>
                  )}
                  <Field label="Audit reason (optional, 5-500 chars)" value={organizationForm.reason} maxLength="500" onChange={(event) => setOrganizationField("reason", event.target.value)} />
                  <div className="inline-actions">
                    <Button type="submit" disabled={workingId === (editingOrganizationId || "new")}>                    Save changes</Button>
                    {editingOrganizationId && <Button type="button" variant="outline" onClick={() => { setEditingOrganizationId(""); setOrganizationForm(emptyOrganization); }}>Cancel</Button>}
                  </div>
                </form>
                )}
              </Panel>
              <Panel title="Organizations">
                <form className="admin-search-form" onSubmit={(event) => { event.preventDefault(); setPage(1); setSearch(searchText.trim()); }}>
                  <Field label="Search organization name or city" value={searchText} maxLength="100" onChange={(event) => setSearchText(event.target.value)} />
                  <SelectField label="Account" value={activeFilter} onChange={(event) => { setPage(1); setActiveFilter(event.target.value); }}>
                    <option value="">All accounts</option><option value="true">Active</option><option value="false">Inactive</option>
                  </SelectField>
                  <Button type="submit" className="button-small">Search</Button>
                </form>
                {data?.organizations?.length ? (
                  <Table headings={["Organization", "City", "Approval", "Account", "Admin", "Actions"]}>
                    {data.organizations.map((item) => (
                      <tr key={item._id}>
                        <td><div className="admin-organization-cell"><OrganizationLogo name={item.name} shortName={item.shortName} imageUrl={item.logoUrl} /><div><strong>{item.name}</strong>{item.shortName && <><br /><span>{item.shortName}</span></>}<br /><span>{item.type}</span></div></div></td>
                        <td>{[item.city, item.state].filter(Boolean).join(", ") || "—"}</td>
                        <td><Status value={item.approvalStatus || "approved"} /></td>
                        <td><Status value={item.isActive === false ? "inactive" : "active"} /></td>
                        <td>{item.adminId || "Unassigned"}</td>
                        <td><div className="inline-actions">
                          <Button type="button" variant="outline" className="button-small" onClick={() => loadDetails("organization", item._id)}>View</Button>
                          <Button type="button" variant="outline" className="button-small" onClick={() => {
                          setEditingOrganizationId(item._id);
                          setOrganizationForm({
                            name: item.name,
                            shortName: item.shortName || "",
                            type: item.type,
                            city: item.city || "",
                            state: item.state || "",
                            country: item.country || "",
                            address: item.address || "",
                            isActive: item.isActive !== false,
                            approvalStatus: item.approvalStatus || "approved",
                            approvalReason: item.approvalReason || "",
                            reason: "",
                          });
                          }}>Edit</Button>
                        </div></td>
                      </tr>
                    ))}
                  </Table>
                ) : <EmptyState title="No organizations found" />}
                <Pagination page={data?.page || page} totalPages={data?.totalPages || 1} onPageChange={setPage} />
              </Panel>
            </div>
          )}

          {section === "monitoring" && (
            <div className="admin-data-grid">
              <Panel title={`Rides (${data?.rides?.total || 0})`}>
                {selectedDetail?.kind === "ride" && (
                  <Panel title="Ride details" action={<Button type="button" variant="outline" className="button-small" onClick={() => setSelectedDetail(null)}>Close</Button>}>
                    {selectedDetail.loading ? <Spinner /> : (
                      <div className="profile-facts">
                        <div><span>Driver</span><b>{selectedDetail.record.driver?.name || "—"}</b></div>
                        <div><span>Organization</span><b>{selectedDetail.record.driver?.organization?.name || "—"}</b></div>
                        <div><span>Route</span><b>{rideLocation(selectedDetail.record, "pickup")} → {rideLocation(selectedDetail.record, "drop")}</b></div>
                        <div><span>Departure</span><b>{formatDate(selectedDetail.record.departureTime)}</b></div>
                        <div><span>Status</span><Status value={selectedDetail.record.status} /></div>
                        <div><span>Vehicle</span><b>{selectedDetail.record.vehicleType}</b></div>
                        <div><span>Seats</span><b>{selectedDetail.record.availableSeats} available of {selectedDetail.record.totalSeats}</b></div>
                        <div><span>Price per seat</span><b>{selectedDetail.record.pricePerSeat}</b></div>
                      </div>
                    )}
                  </Panel>
                )}
                <div className="ride-query-controls">
                  <SelectField label="Ride status" value={monitorRideStatus} onChange={(event) => { setMonitorRideStatus(event.target.value); setMonitorRidePage(1); }}>
                    <option value="">All statuses</option><option value="scheduled">Scheduled</option><option value="completed">Completed</option><option value="cancelled">Cancelled</option>
                  </SelectField>
                  <Field label="Departure from" type="date" value={monitorRideFrom} onChange={(event) => { setMonitorRideFrom(event.target.value); setMonitorRidePage(1); }} />
                  <Field label="Departure through" type="date" value={monitorRideTo} onChange={(event) => { setMonitorRideTo(event.target.value); setMonitorRidePage(1); }} />
                </div>
                {data?.rides?.rides?.length ? <Table headings={["Driver", "Route", "Departure", "Status", "Details"]}>
                  {data.rides.rides.map((ride) => <tr key={ride._id}>
                    <td><div className="admin-person-cell"><UserAvatar name={ride.driver?.name} imageUrl={ride.driver?.profileImageUrl} size="small" /><div>{ride.driver?.name || "—"}<br /><span>{ride.driver?.organization?.name || ""}</span></div></div></td>
                    <td><div className="admin-ride-route"><VehicleVisual type={ride.vehicleType} className="admin-vehicle-visual" /><span>{rideLocation(ride, "pickup")} → {rideLocation(ride, "drop")}</span></div></td>
                    <td>{formatDate(ride.departureTime)}</td>
                    <td><Status value={ride.status} /></td>
                    <td><Button type="button" variant="outline" className="button-small" onClick={() => loadDetails("ride", ride._id)}>View</Button></td>
                  </tr>)}
                </Table> : <EmptyState title="No rides in scope" /> }
                <Pagination page={data?.rides?.page || monitorRidePage} totalPages={data?.rides?.totalPages || 1} onPageChange={setMonitorRidePage} />
              </Panel>
              <Panel title={`Bookings (${data?.bookings?.total || 0})`}>
                {selectedDetail?.kind === "booking" && (
                  <Panel title="Booking details" action={<Button type="button" variant="outline" className="button-small" onClick={() => setSelectedDetail(null)}>Close</Button>}>
                    {selectedDetail.loading ? <Spinner /> : (
                      <div className="profile-facts">
                        <div><span>Passenger</span><b>{selectedDetail.record.passenger?.name || "—"}</b></div>
                        <div><span>Driver</span><b>{selectedDetail.record.ride?.driver?.name || "—"}</b></div>
                        <div><span>Route</span><b>{selectedDetail.record.ride ? `${rideLocation(selectedDetail.record.ride, "pickup")} → ${rideLocation(selectedDetail.record.ride, "drop")}` : "—"}</b></div>
                        <div><span>Departure</span><b>{formatDate(selectedDetail.record.ride?.departureTime)}</b></div>
                        <div><span>Status</span><Status value={selectedDetail.record.status} /></div>
                        <div><span>Seats booked</span><b>{selectedDetail.record.seatsBooked}</b></div>
                        <div><span>Total price</span><b>{selectedDetail.record.totalPrice}</b></div>
                        <div><span>Active</span><b>{selectedDetail.record.isActive ? "Yes" : "No"}</b></div>
                      </div>
                    )}
                  </Panel>
                )}
                <SelectField label="Booking status" value={monitorBookingStatus} onChange={(event) => { setMonitorBookingStatus(event.target.value); setMonitorBookingPage(1); }}>
                  <option value="">All statuses</option><option value="pending">Pending</option><option value="confirmed">Confirmed</option><option value="rejected">Rejected</option><option value="cancelled">Cancelled</option>
                </SelectField>
                {data?.bookings?.bookings?.length ? <Table headings={["Passenger", "Driver", "Ride", "Status", "Details"]}>
                  {data.bookings.bookings.map((booking) => <tr key={booking._id}>
                    <td><div className="admin-person-cell"><UserAvatar name={booking.passenger?.name} imageUrl={booking.passenger?.profileImageUrl} size="small" />{booking.passenger?.name || "—"}</div></td>
                    <td><div className="admin-person-cell"><UserAvatar name={booking.ride?.driver?.name} imageUrl={booking.ride?.driver?.profileImageUrl} size="small" />{booking.ride?.driver?.name || "—"}</div></td>
                    <td>{formatDate(booking.ride?.departureTime)}</td>
                    <td><Status value={booking.status} /></td>
                    <td><Button type="button" variant="outline" className="button-small" onClick={() => loadDetails("booking", booking._id)}>View</Button></td>
                  </tr>)}
                </Table> : <EmptyState title="No bookings in scope" /> }
                <Pagination page={data?.bookings?.page || monitorBookingPage} totalPages={data?.bookings?.totalPages || 1} onPageChange={setMonitorBookingPage} />
              </Panel>
            </div>
          )}

          {section === "reports" && (
            <div className="admin-data-grid">
              <Panel title={`Reports (${data?.reports?.total || 0})`}>
                <SelectField label="Report status" value={reportStatus} onChange={(event) => { setReportStatus(event.target.value); setReportPage(1); }}>
                  <option value="">All statuses</option><option value="pending">Pending</option><option value="reviewed">Reviewed</option><option value="resolved">Resolved</option><option value="rejected">Rejected</option>
                </SelectField>
                {data?.reports?.reports?.length ? <Table headings={["Reporter", "Type / Description", "Booking", "Status", "Review"]}>
                  {data.reports.reports.map((report) => <tr key={report._id}>
                    <td>{report.user?.name || "—"}</td>
                    <td><strong>{report.type}</strong><br /><span>{report.description}</span></td>
                    <td>{report.booking?._id || report.booking || "—"}</td>
                    <td><Status value={report.status} /></td>
                    <td>
                      <SelectField label="Status" value={reasons[`status-${report._id}`] || "reviewed"} onChange={(event) => setReasons((current) => ({ ...current, [`status-${report._id}`]: event.target.value }))}>
                        <option value="reviewed">Reviewed</option><option value="resolved">Resolved</option><option value="rejected">Rejected</option>
                      </SelectField>
                      <textarea aria-label="Report review reason" placeholder="Reason (5-500 chars)" maxLength="500" value={reasons[report._id] || ""} onChange={(event) => setReasons((current) => ({ ...current, [report._id]: event.target.value }))} />
                      <Button type="button" className="button-small" disabled={workingId === report._id || (reasons[report._id] || "").trim().length < 5} onClick={() => runAction(report._id, () => adminApi.reviewReport(report._id, { status: reasons[`status-${report._id}`] || "reviewed", reason: reasons[report._id].trim() }), "Report review saved.")}>Save review</Button>
                    </td>
                  </tr>)}
                </Table> : <EmptyState title="No reports in scope" description="Reports submitted by ride participants appear here." />}
                <Pagination page={data?.reports?.page || reportPage} totalPages={data?.reports?.totalPages || 1} onPageChange={setReportPage} />
              </Panel>
              <Panel title={`Ratings (${data?.ratings?.total || 0}) · average ${Number(data?.ratings?.summary?.average || 0).toFixed(2)}`}>
                <SelectField label="Rating" value={ratingValue} onChange={(event) => { setRatingValue(event.target.value); setRatingPage(1); }}>
                  <option value="">All ratings</option><option value="5">5 stars</option><option value="4">4 stars</option><option value="3">3 stars</option><option value="2">2 stars</option><option value="1">1 star</option>
                </SelectField>
                {data?.ratings?.ratings?.length ? <Table headings={["Reviewer", "Reviewed user", "Rating", "Review", "Date"]}>
                  {data.ratings.ratings.map((rating) => <tr key={rating._id}>
                    <td>{rating.reviewer?.name || "—"}</td><td>{rating.reviewee?.name || "—"}</td><td>{rating.rating}/5</td><td>{rating.review || "—"}</td><td>{formatDate(rating.createdAt)}</td>
                  </tr>)}
                </Table> : <EmptyState title="No reviews in scope" />}
                <Pagination page={data?.ratings?.page || ratingPage} totalPages={data?.ratings?.totalPages || 1} onPageChange={setRatingPage} />
              </Panel>
            </div>
          )}

          {section === "analytics" && (
            <>
              <StaggerGroup className="stat-grid platform-owner-stat-grid">
                {Object.entries(data?.dashboard || {}).map(([key, value]) => {
                  const metric = platformMetrics[key] || {
                    label: key.replaceAll(/([A-Z])/g, " $1"),
                    detail: "Platform total",
                    mark: "AV",
                  };
                  const formattedValue = typeof value === "number"
                    ? key === "averageRating"
                      ? value.toFixed(2)
                      : value.toLocaleString()
                    : value;

                  return (
                    <StaggerItem as="article" key={key} className="panel stat-card platform-owner-stat-card">
                      <div className="platform-owner-stat-heading">
                        <span className="platform-owner-stat-label">{metric.label}</span>
                        <span className="platform-owner-stat-mark" aria-hidden="true">{metric.mark}</span>
                      </div>
                      <strong>{typeof value === "number"
                        ? <AnimatedCounter
                            value={value}
                            formatValue={key === "averageRating"
                              ? (current) => current.toFixed(2)
                              : (current) => current.toLocaleString()}
                          />
                        : formattedValue}</strong>
                      <small>{metric.detail}</small>
                    </StaggerItem>
                  );
                })}
              </StaggerGroup>
              <ScrollReveal className="admin-analytics-grid platform-owner-analytics-grid">
                <TrendPanel
                  title="Registration trends"
                  records={data?.analytics?.registrationTrends}
                  defaultSeriesLabel="registrations"
                />
                <TrendPanel
                  title="Ride trends"
                  records={data?.analytics?.rideTrends}
                  defaultSeriesLabel="rides"
                />
                <TrendPanel
                  title="Booking trends"
                  records={data?.analytics?.bookingTrends}
                  defaultSeriesLabel="bookings"
                />
                <Panel title="Organization activity">
                  {data?.analytics?.organizationActivity?.length ? (
                    <Table headings={["Organization", "Status", "Members", "Rides", "Bookings"]}>
                      {data.analytics.organizationActivity.map((organization) => (
                        <tr key={organization._id}>
                          <td><div className="admin-organization-cell"><OrganizationLogo name={organization.name} imageUrl={organization.logoUrl} />{organization.name || "Unnamed organization"}</div></td>
                          <td><Status value={organization.isActive === false ? "inactive" : "active"} /></td>
                          <td>{Number(organization.users || 0).toLocaleString()}</td>
                          <td>{Number(organization.rides || 0).toLocaleString()}</td>
                          <td>{Number(organization.bookings || 0).toLocaleString()}</td>
                        </tr>
                      ))}
                    </Table>
                  ) : (
                    <EmptyState title="No organization activity" description="Organization members, rides, and bookings will appear here." />
                  )}
                </Panel>
              </ScrollReveal>
            </>
          )}

          {section === "audit" && (
            <Panel title={`Audit events (${data?.total || 0})`}>
              <SelectField label="Record type" value={auditEntityType} onChange={(event) => { setAuditEntityType(event.target.value); setPage(1); }}>
                <option value="">All record types</option><option value="user">User</option><option value="organization">Organization</option><option value="driverApplication">Driver application</option><option value="identityVerification">Identity verification</option><option value="report">Report</option>
              </SelectField>
              {data?.auditLogs?.length ? <Table headings={["Time", "Administrator", "Action", "Organization", "Entity", "Reason"]}>
                {data.auditLogs.map((entry) => <tr key={entry._id}>
                  <td>{formatDate(entry.createdAt)}</td>
                  <td>{entry.admin?.name || entry.admin?.email || "—"}</td>
                  <td>{entry.action}</td>
                  <td>{entry.organization?.name || "Platform"}</td>
                  <td>{entry.entityType} · {entry.entityId}</td>
                  <td>{entry.reason || "—"}</td>
                </tr>)}
              </Table> : <EmptyState title="No audit events yet" />}
              <Pagination page={data?.page || page} totalPages={data?.totalPages || 1} onPageChange={setPage} />
            </Panel>
          )}
        </>
      )}
    </div>
  );
};

export default AdminDataPage;
