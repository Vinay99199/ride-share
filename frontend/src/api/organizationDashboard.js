import { api } from "./client";

export const organizationDashboardApi = {
  overview: () => api.get("/organization/dashboard/overview").then(({ data }) => data),
  analytics: (params = {}) =>
    api.get("/organization/dashboard/analytics", { params }).then(({ data }) => data),
  members: (params = {}) => api.get("/organization/members", { params }).then(({ data }) => data),
  member: (id) => api.get(`/organization/members/${id}`).then(({ data }) => data.member),
  membershipHistory: (id) =>
    api.get(`/organization/memberships/${id}/history`).then(({ data }) => data.history),
  updateMemberMembership: (id, body) =>
    api.patch(`/organization/members/${id}/membership`, body).then(({ data }) => data),
  membershipRequests: (params = {}) =>
    api.get("/organization/membership-requests", { params }).then(({ data }) => data),
  decideMembershipRequest: (id, body) =>
    api.patch(`/organization/membership-requests/${id}`, body).then(({ data }) => data),
  rotateMembershipCode: () =>
    api.post("/organization/membership-code/rotate").then(({ data }) => data),
  revokeMembershipCode: () =>
    api.delete("/organization/membership-code").then(({ data }) => data),
  drivers: (params = {}) => api.get("/organization/drivers", { params }).then(({ data }) => data),
  reviewDriver: (applicationId, body) =>
    api.patch(`/organization/drivers/${applicationId}/review`, body).then(({ data }) => data),
  rides: (params = {}) => api.get("/organization/rides", { params }).then(({ data }) => data),
  ride: (id) => api.get(`/organization/rides/${id}`).then(({ data }) => data),
  bookings: (params = {}) => api.get("/organization/bookings", { params }).then(({ data }) => data),
  complaints: (params = {}) => api.get("/organization/complaints", { params }).then(({ data }) => data),
  updateComplaint: (id, body) =>
    api.patch(`/organization/complaints/${id}`, body).then(({ data }) => data),
  reviews: (params = {}) =>
    api.get("/organization/reviews", { params }).then(({ data }) => data),
  settings: () => api.get("/organization/settings").then(({ data }) => data.settings),
  updateSettings: (body) =>
    api.patch("/organization/settings", body).then(({ data }) => data),
  uploadLogo: (file, onUploadProgress) => {
    const body = new FormData();
    body.append("image", file);
    return api
      .post("/images/organization-logo", body, {
        headers: { "Content-Type": "multipart/form-data" },
        onUploadProgress,
      })
      .then(({ data }) => data);
  },
  removeLogo: () =>
    api.delete("/images/organization-logo").then(({ data }) => data),
  officialEmailChangeStatus: () =>
    api.get("/organization/official-email-change").then(({ data }) => data),
  requestOfficialEmailChange: (body) =>
    api.post("/organization/official-email-change", body).then(({ data }) => data),
  resendOfficialEmailChangeOtp: (changeId, body) =>
    api.post(`/organization/official-email-change/${changeId}/resend`, body).then(({ data }) => data),
  verifyOfficialEmailChange: (changeId, body) =>
    api.post(`/organization/official-email-change/${changeId}/verify`, body).then(({ data }) => data),
  auditLogs: (params = {}) =>
    api.get("/organization/audit-logs", { params }).then(({ data }) => data),
  exportCsv: (params = {}) =>
    api.get("/organization/reports/export", { params, responseType: "blob" }).then(({ data }) => data),
};
