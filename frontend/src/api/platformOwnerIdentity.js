import { api } from "./client";

export const platformOwnerIdentityApi = {
  status: () =>
    api.get("/platform-owner/identity-verification").then(({ data }) => data),
};
