import axios from "axios";
import {
  createSingleFlightRefresh,
  retryAfterRefresh,
} from "./sessionRefresh";

export const SESSION_REQUEST_TIMEOUT_MS = 60_000;

const TOKEN_KEY = "avonex_token";
let unauthorizedEventSent = false;

export const getStoredToken = () => {
  const token = localStorage.getItem(TOKEN_KEY);
  if (token) {
    sessionStorage.removeItem(TOKEN_KEY);
    return token;
  }

  const legacyToken = sessionStorage.getItem(TOKEN_KEY);
  if (legacyToken) {
    localStorage.setItem(TOKEN_KEY, legacyToken);
    sessionStorage.removeItem(TOKEN_KEY);
  }
  return legacyToken;
};

export const storeToken = (token) => {
  localStorage.setItem(TOKEN_KEY, token);
  sessionStorage.removeItem(TOKEN_KEY);
  unauthorizedEventSent = false;
};

export const clearStoredToken = () => {
  localStorage.removeItem(TOKEN_KEY);
  sessionStorage.removeItem(TOKEN_KEY);
};

const notifyUnauthorized = () => {
  if (unauthorizedEventSent || typeof window === "undefined") return;
  unauthorizedEventSent = true;
  window.dispatchEvent(new Event("avonex:unauthorized"));
};

export const api = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || "http://localhost:5000/api",
  headers: { "Content-Type": "application/json" },
  timeout: 15000,
  withCredentials: true,
});

const refreshApi = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || "http://localhost:5000/api",
  timeout: SESSION_REQUEST_TIMEOUT_MS,
  withCredentials: true,
});

const refreshAccessToken = createSingleFlightRefresh(async () => {
  const { data } = await refreshApi.post("/auth/refresh");
  if (!data?.token) throw new Error("Session refresh returned no access token");
  const previousToken = getStoredToken();
  storeToken(data.token);
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent("avonex:token-refreshed", {
        detail: { token: data.token, previousToken },
      })
    );
  }
  return data.token;
});

api.interceptors.request.use((config) => {
  const token = getStoredToken();
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    const config = error.config;
    const url = config?.url || "";
    if (
      error.response?.status === 401 &&
      config &&
      !config._avonexRetry &&
      !url.includes("/auth/login") &&
      !url.includes("/auth/refresh")
    ) {
      const requestAuthorization =
        config.headers?.get?.("Authorization") ||
        config.headers?.Authorization ||
        config.headers?.authorization;
      const currentToken = getStoredToken();
      if (currentToken && requestAuthorization === `Bearer ${currentToken}`) {
        return retryAfterRefresh({
          config,
          refresh: refreshAccessToken,
          retry: (originalConfig) => api(originalConfig),
          onRefreshFailure: (refreshError) => {
            if (
              refreshError.response?.status === 401 &&
              getStoredToken() === currentToken
            ) {
              clearStoredToken();
              notifyUnauthorized();
            } else if (refreshError.response?.status !== 401) {
              error.sessionRefreshUnavailable = true;
            }
          },
          onRetryFailure: (retryError) => {
            if (retryError.response?.status === 401 && getStoredToken()) {
              clearStoredToken();
              notifyUnauthorized();
            }
          },
        }).catch((renewalError) =>
          Promise.reject(config._avonexRetry ? renewalError : error)
        );
      }
    }
    return Promise.reject(error);
  }
);

export const errorMessage = (error) =>
  error.response?.data?.message ||
  error.message ||
  "Something went wrong. Please try again.";
