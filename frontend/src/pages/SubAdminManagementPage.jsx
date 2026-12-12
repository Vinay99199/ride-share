import { useEffect, useState } from "react";
import { organizationAdminsApi } from "../api/organizationAdmins";
import { errorMessage } from "../api/client";
import { useAuth } from "../context/AuthContext";
import {
  Button,
  EmptyState,
  Field,
  Notice,
  PageHeading,
  Panel,
  Spinner,
  Status,
} from "../components/UI";

const permissionLabels = {
  "members.view": "View Members",
  "members.manage": "Manage Members",
  "members.suspend": "Suspend Members",
  "members.reactivate": "Reactivate Members",
  "members.remove": "Remove Members",
  "membershipRequests.view": "View Membership Requests",
  "membershipRequests.manage": "Approve or Reject Membership Requests",
  "membershipCode.manage": "Manage Organization Membership Code",
  "subAdmins.manage": "Manage Sub-Admins",
  "drivers.view": "View Driver Applications",
  "drivers.review": "Review Driver Applications",
  "drivers.approve": "Approve Drivers",
  "drivers.reject": "Reject Drivers",
  "rides.view": "View Rides",
  "rides.manage": "Manage Rides",
  "rides.cancel": "Cancel Rides",
  "bookings.view": "View Bookings",
  "bookings.manage": "Manage Bookings",
  "bookings.cancel": "Cancel Bookings",
  "reports.view": "View Reports",
  "reports.manage": "Manage Reports",
  "audit.view": "View Audit History",
  "complaints.view": "View Complaints",
  "complaints.resolve": "Resolve Complaints",
  "reviews.view": "View Reviews",
  "reviews.moderate": "Moderate Reviews",
  "organization.settings.view": "View Organization Settings",
  "organization.settings.update": "Update Organization Settings",
  "analytics.view": "View Analytics",
  "analytics.export": "Export Analytics",
};

const SubAdminManagementPage = () => {
  const { user } = useAuth();
  const isMainAdmin = user?.role === "organizationAdmin";
  const [subAdmins, setSubAdmins] = useState([]);
  const [invitations, setInvitations] = useState([]);
  const [permissions, setPermissions] = useState([]);
  const [allPermissions, setAllPermissions] = useState([]);
  const [form, setForm] = useState({ email: "", name: "", permissions: [] });
  const [editingPermissions, setEditingPermissions] = useState({});
  const [loading, setLoading] = useState(true);
  const [workingId, setWorkingId] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const canManageSubAdmins = isMainAdmin || permissions.includes("subAdmins.manage");
  const assignablePermissions = isMainAdmin
    ? allPermissions
    : allPermissions.filter((permission) => permissions.includes(permission));

  const load = async () => {
    setLoading(true);
    setError("");
    try {
      const permissionData = await organizationAdminsApi.permissions();
      const assignedPermissions = permissionData.permissions || [];
      setPermissions(assignedPermissions);
      setAllPermissions(permissionData.allPermissions || []);
      if (isMainAdmin || assignedPermissions.includes("subAdmins.manage")) {
        const [listData, invitationData] = await Promise.all([
          organizationAdminsApi.list(),
          organizationAdminsApi.invitations(),
        ]);
        setSubAdmins(listData.subAdmins || []);
        setInvitations(invitationData.invitations || []);
      }
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [isMainAdmin]);

  const togglePermission = (permission) => {
    setForm((current) => ({
      ...current,
      permissions: current.permissions.includes(permission)
        ? current.permissions.filter((item) => item !== permission)
        : [...current.permissions, permission],
    }));
  };

  const invite = async (event) => {
    event.preventDefault();
    setWorkingId("invite");
    setError("");
    setSuccess("");
    try {
      const result = await organizationAdminsApi.invite(form);
      setSuccess(result.message);
      setForm({ email: "", name: "", permissions: [] });
      await load();
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setWorkingId("");
    }
  };

  const changeStatus = async (id, status) => {
    setWorkingId(id);
    setError("");
    setSuccess("");
    try {
      await organizationAdminsApi.setStatus(id, status);
      setSuccess(`Sub-Admin ${status}.`);
      await load();
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setWorkingId("");
    }
  };

  const revoke = async (id) => {
    if (!window.confirm("Revoke this Sub-Admin's organization access?")) return;
    setWorkingId(id);
    setError("");
    setSuccess("");
    try {
      await organizationAdminsApi.revoke(id);
      setSuccess("Sub-Admin access revoked.");
      await load();
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setWorkingId("");
    }
  };

  const startPermissionEdit = (item) => {
    setEditingPermissions((current) => ({
      ...current,
      [item._id]: (item.permissions || []).filter((permission) =>
        assignablePermissions.includes(permission)
      ),
    }));
  };

  const savePermissions = async (id) => {
    setWorkingId(id);
    setError("");
    setSuccess("");
    try {
      await organizationAdminsApi.updatePermissions(id, editingPermissions[id] || []);
      setEditingPermissions((current) => {
        const next = { ...current };
        delete next[id];
        return next;
      });
      setSuccess("Sub-Admin permissions updated.");
      await load();
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setWorkingId("");
    }
  };

  return (
    <div className="page">
      <PageHeading
        eyebrow="ORGANIZATION ADMINISTRATION"
        title="Sub-Admin management"
        description="Manage organization administrator access and permissions."
      />
      {error && <Notice>{error}</Notice>}
      {success && <Notice type="success">{success}</Notice>}
      {loading ? <Spinner label="Loading organization administrators..." /> : (
        <div className="organization-dashboard-grid">
          {!canManageSubAdmins && (
            <Panel title="Your permissions">
              {permissions.length ? (
                <div className="permission-summary">
                  {permissions.map((permission) => (
                    <Notice key={permission} type="info">{permissionLabels[permission] || permission}</Notice>
                  ))}
                </div>
              ) : <EmptyState title="No permissions assigned" description="Your Main Admin has not assigned any module permissions." />}
            </Panel>
          )}

          {canManageSubAdmins && (
            <Panel title="Invite a Sub-Admin">
              <form className="form-stack" onSubmit={invite}>
                <div className="form-row">
                  <Field label="Email address" type="email" required value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} />
                  <Field label="Name (optional)" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />
                </div>
                {!isMainAdmin && <p className="field-note">Sub-Admins may invite only existing members of this organization.</p>}
                <fieldset className="sub-admin-permission-grid">
                  <legend>Permissions</legend>
                  {assignablePermissions.map((permission) => (
                    <label className="permission-option" key={permission}>
                      <input type="checkbox" checked={form.permissions.includes(permission)} onChange={() => togglePermission(permission)} />
                      <span>{permissionLabels[permission] || permission}</span>
                    </label>
                  ))}
                </fieldset>
                <Button type="submit" disabled={workingId === "invite"}>
                  {workingId === "invite" ? "Sending invitation..." : "Invite Sub-Admin"}
                </Button>
              </form>
            </Panel>
          )}

          {canManageSubAdmins && (
            <Panel id="sub-admin-management" title="Sub-Admins">
              {subAdmins.length ? subAdmins.map((item) => (
                <article className="admin-application" key={item._id}>
                  <div>
                    <strong>{item.user?.name || "Sub-Admin"}</strong>
                    <p>{item.user?.email}</p>
                    <Status value={item.status} />
                    {editingPermissions[item._id] ? (
                      <fieldset className="sub-admin-permission-grid">
                        <legend>Edit permissions</legend>
                        {assignablePermissions.map((permission) => (
                          <label className="permission-option" key={permission}>
                            <input
                              type="checkbox"
                              checked={editingPermissions[item._id].includes(permission)}
                              onChange={() => setEditingPermissions((current) => ({
                                ...current,
                                [item._id]: current[item._id].includes(permission)
                                  ? current[item._id].filter((value) => value !== permission)
                                  : [...current[item._id], permission],
                              }))}
                            />
                            <span>{permissionLabels[permission] || permission}</span>
                          </label>
                        ))}
                      </fieldset>
                    ) : (
                      <p>{(item.permissions || []).map((permission) => permissionLabels[permission] || permission).join(", ") || "No permissions"}</p>
                    )}
                  </div>
                  <div className="inline-actions">
                    {editingPermissions[item._id] ? (
                      <>
                        <Button type="button" className="button-small" disabled={workingId === item._id} onClick={() => savePermissions(item._id)}>Save permissions</Button>
                        <Button type="button" variant="outline" className="button-small" onClick={() => setEditingPermissions((current) => { const next = { ...current }; delete next[item._id]; return next; })}>Cancel</Button>
                      </>
                    ) : (
                      <Button type="button" variant="outline" className="button-small" onClick={() => startPermissionEdit(item)}>Edit permissions</Button>
                    )}
                    {item.status !== "active" && (
                      <Button type="button" className="button-small" disabled={workingId === item._id} onClick={() => changeStatus(item._id, "active")}>Reactivate</Button>
                    )}
                    {item.status === "active" && (
                      <Button type="button" variant="outline" className="button-small" disabled={workingId === item._id} onClick={() => changeStatus(item._id, "suspended")}>Suspend</Button>
                    )}
                    <Button type="button" variant="outline" className="button-small" disabled={workingId === item._id} onClick={() => revoke(item._id)}>Revoke</Button>
                  </div>
                </article>
              )) : <EmptyState title="No Sub-Admins" description="Invite an organization member to get started." />}
            </Panel>
          )}

          {canManageSubAdmins && (
            <Panel id="invitations" title="Invitation history">
              {invitations.length ? invitations.map((item) => (
                <article className="admin-application" key={item._id}>
                  <div>
                    <strong>{item.invitedEmail}</strong>
                    <p>{item.permissions?.map((permission) => permissionLabels[permission] || permission).join(", ") || "No permissions"}</p>
                  </div>
                  <Status value={item.status} />
                </article>
              )) : <EmptyState title="No invitations" />}
            </Panel>
          )}
        </div>
      )}
    </div>
  );
};

export default SubAdminManagementPage;
