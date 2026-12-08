import { api } from "./client";

export const authApi = {
  register: (body) => api.post("/auth/register", body).then(({ data }) => data),
  verifyEmail: (body) =>
    api.post("/auth/verify-email", body).then(({ data }) => data),
  resendOtp: (body) =>
    api.post("/auth/resend-otp", body).then(({ data }) => data),
  login: (body) => api.post("/auth/login", body).then(({ data }) => data),
  platformOwnerLogin: (body) =>
    api.post("/auth/platform-control/login", body).then(({ data }) => data),
  verifyPlatformOwnerMfa: (body) =>
    api.post("/auth/platform-control/login/verify", body).then(({ data }) => data),
  setupPlatformMfa: () =>
    api.post("/auth/platform-control/two-factor/setup").then(({ data }) => data),
  enablePlatformMfa: (body) =>
    api.post("/auth/platform-control/two-factor/enable", body).then(({ data }) => data),
  disablePlatformMfa: (body) =>
    api.post("/auth/platform-control/two-factor/disable", body).then(({ data }) => data),
  logout: () => api.post("/auth/logout").then(({ data }) => data),
  logoutAll: () => api.post("/auth/logout-all").then(({ data }) => data),
  changePassword: (body) =>
    api.patch("/auth/change-password", body).then(({ data }) => data),
  requestEmailChange: (body) =>
    api.post("/auth/email-change", body).then(({ data }) => data),
  emailChangeStatus: () =>
    api.get("/auth/email-change").then(({ data }) => data),
  confirmEmailChange: (body) =>
    api.post("/auth/email-change/confirm", body).then(({ data }) => data),
};
