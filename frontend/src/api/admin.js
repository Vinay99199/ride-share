import { api } from "./client";

export const adminApi = {
  dashboard: () =>
    api.get("/admin/dashboard/stats").then(({ data }) => data),
  users: (params = {}) =>
    api.get("/admin/users", { params }).then(({ data }) => data),
  user: (userId) =>
    api.get(`/admin/users/${userId}`).then(({ data }) => data.user),
  setUserActive: (userId, body) =>
    api.patch(`/admin/users/${userId}/status`, body).then(({ data }) => data),
  setUserRole: (userId, body) =>
    api.patch(`/admin/users/${userId}/role`, body).then(({ data }) => data),
  organizations: (params = {}) =>
    api.get("/admin/organizations", { params }).then(({ data }) => data),
  organization: (organizationId) =>
    api.get(`/admin/organizations/${organizationId}`).then(({ data }) => data.organization),
  updateOrganization: (organizationId, body) =>
    api
      .patch(`/admin/organizations/${organizationId}`, body)
      .then(({ data }) => data),
  transferOrganizationMainAdmin: (organizationId, body) =>
    api
      .patch(`/admin/organizations/${organizationId}/main-admin`, body)
      .then(({ data }) => data),
  organizationStatistics: () =>
    api.get("/admin/organization-applications/statistics").then(({ data }) => data.statistics),
  organizationApplications: (params = {}) =>
    api.get("/admin/organization-applications", { params }).then(({ data }) => data),
  manageOrganizationDomain: (organizationId, body) =>
    api.post(`/admin/organizations/${organizationId}/domains`, body).then(({ data }) => data),
  setOrganizationSuspension: (organizationId, body) =>
    api.patch(`/admin/organizations/${organizationId}/suspension`, body).then(({ data }) => data),
  revokeOrganizationMainAdmin: (organizationId, body) =>
    api.post(`/admin/organizations/${organizationId}/main-admin/revoke`, body).then(({ data }) => data),
  startOrganizationSetup: (body) =>
    api.post("/admin/organization-setup", body).then(({ data }) => data),
  verifyOrganizationSetupEmail: (setupId, body) =>
    api.post(`/admin/organization-setup/${setupId}/verify-email`, body).then(({ data }) => data),
  resendOrganizationSetupOtp: (setupId) =>
    api.post(`/admin/organization-setup/${setupId}/resend`).then(({ data }) => data),
  requestOrganizationCodeReissue: (organizationId) =>
    api.post(`/admin/organizations/${organizationId}/access-code/reissue`).then(({ data }) => data),
  verifyOrganizationDomain: (organizationId, body) =>
    api
      .patch(
        `/admin/organizations/${organizationId}/domain-verification`,
        body
      )
      .then(({ data }) => data),
  rides: (params = {}) =>
    api.get("/admin/rides", { params }).then(({ data }) => data),
  ride: (rideId) =>
    api.get(`/admin/rides/${rideId}`).then(({ data }) => data.ride),
  bookings: (params = {}) =>
    api.get("/admin/bookings", { params }).then(({ data }) => data),
  booking: (bookingId) =>
    api.get(`/admin/bookings/${bookingId}`).then(({ data }) => data.booking),
  ratings: (params = {}) =>
    api.get("/admin/ratings", { params }).then(({ data }) => data),
  reports: (params = {}) =>
    api.get("/admin/reports", { params }).then(({ data }) => data),
  reviewReport: (reportId, body) =>
    api.patch(`/admin/reports/${reportId}`, body).then(({ data }) => data),
  analytics: () =>
    api.get("/admin/analytics").then(({ data }) => data),
  auditLogs: (params = {}) =>
    api.get("/admin/audit-logs", { params }).then(({ data }) => data),
  driverApplications: (params = {}) =>
    api.get("/admin/driver-applications", { params }).then(({ data }) => data),
  identityVerifications: (params = {}) =>
    api
      .get("/admin/identity-verifications", { params })
      .then(({ data }) => data),
  pendingApplications: () =>
    api
      .get("/admin/driver-applications/pending")
      .then(({ data }) => data.applications),
  reviewApplication: (applicationId, status) =>
    api
      .patch(`/admin/driver-applications/${applicationId}/review`, status)
      .then(({ data }) => data),
  pendingVerifications: () =>
    api
      .get("/admin/identity-verifications/pending")
      .then(({ data }) => data.verifications),
  reviewVerification: (verificationId, body) =>
    api
      .patch(`/admin/identity-verifications/${verificationId}/review`, body)
      .then(({ data }) => data),
};
