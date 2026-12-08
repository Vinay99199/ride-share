import { api } from "./client";

export const driverApplicationsApi = {
  mine: () =>
    api.get("/driver-applications/me").then(({ data }) => data.application),
  history: () =>
    api.get("/driver-applications/history").then(({ data }) => data.applications),
  apply: (body) =>
    api.post("/driver-applications/apply", body).then(({ data }) => data),
};
