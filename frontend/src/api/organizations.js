import { api } from "./client";

export const organizationsApi = {
  list: (params = {}) =>
    api.get("/organizations", { params }).then(({ data }) => data),
  login: (body) =>
    api.post("/organizations/login", body).then(({ data }) => data),
  verifyLoginOtp: (body) =>
    api.post("/organizations/login/verify-otp", body).then(({ data }) => data),
  resendLoginOtp: (body) =>
    api.post("/organizations/login/resend-otp", body).then(({ data }) => data),
  get: (organizationId) =>
    api.get(`/organizations/${organizationId}`).then(({ data }) => data.organization),
  mine: () =>
    api.get("/organizations/me").then(({ data }) => data),
  myMembership: () =>
    api.get("/organizations/membership/me").then(({ data }) => data),
  validateMembershipCode: (body) =>
    api.post("/organizations/membership-code/validate", body).then(({ data }) => data),
  requestMembership: (body) =>
    api.post("/organizations/membership-requests", body).then(({ data }) => data),
  validateActivation: (body) =>
    api.post("/organizations/activation/validate", body).then(({ data }) => data),
  activate: (body) =>
    api.post("/organizations/activation/activate", body).then(({ data }) => data),
};
