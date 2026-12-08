import { api } from "./client";

export const organizationAdminsApi = {
  acceptInvitation: (token, body) =>
    api.post(`/organization-admin/invitations/${encodeURIComponent(token)}/accept`, body).then(({ data }) => data),
  rejectInvitation: (token, body) =>
    api.post(`/organization-admin/invitations/${encodeURIComponent(token)}/reject`, body).then(({ data }) => data),
  permissions: () =>
    api.get("/organization-admin/permissions").then(({ data }) => data),
  list: (params = {}) =>
    api.get("/organization-admin/sub-admins", { params }).then(({ data }) => data),
  invitations: () =>
    api.get("/organization-admin/invitations").then(({ data }) => data),
  invite: (body) =>
    api.post("/organization-admin/sub-admins/invite", body).then(({ data }) => data),
  get: (id) =>
    api.get(`/organization-admin/sub-admins/${id}`).then(({ data }) => data.subAdmin),
  updatePermissions: (id, permissions) =>
    api.patch(`/organization-admin/sub-admins/${id}/permissions`, { permissions }).then(({ data }) => data),
  setStatus: (id, status) =>
    api.patch(`/organization-admin/sub-admins/${id}/status`, { status }).then(({ data }) => data),
  revoke: (id) =>
    api.delete(`/organization-admin/sub-admins/${id}`).then(({ data }) => data),
};
