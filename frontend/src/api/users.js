import { api, SESSION_REQUEST_TIMEOUT_MS } from "./client";

export const usersApi = {
  me: () =>
    api
      .get("/auth/me", { timeout: SESSION_REQUEST_TIMEOUT_MS })
      .then(({ data }) => {
        const safeUser = { ...data.user };
        delete safeUser.password;
        delete safeUser.emailOtp;
        delete safeUser.emailOtpExpiresAt;
        return safeUser;
      }),
  updateProfile: (body) =>
    api.patch("/auth/profile", body).then(({ data }) => data.user),
  uploadProfileImage: (file, onUploadProgress) => {
    const body = new FormData();
    body.append("image", file);
    return api
      .post("/images/profile", body, {
        headers: { "Content-Type": "multipart/form-data" },
        onUploadProgress,
      })
      .then(({ data }) => data);
  },
  removeProfileImage: () =>
    api.delete("/images/profile").then(({ data }) => data),
};
