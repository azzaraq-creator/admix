import axios, {
  AxiosError,
  type InternalAxiosRequestConfig,
} from "axios";

import {
  clearAdminToken,
  getAdminPersist,
  getAdminRefreshToken,
  getAdminToken,
  setAdminTokens,
} from "./adminToken";
import {
  clearUserToken,
  getPersist,
  getRefreshToken,
  getUserToken,
  setTokens,
} from "./userToken";

const ENV_API_BASE_URL =
  (process.env.NEXT_PUBLIC_API_URL || "http://localhost:8001").trim();

// 로컬 dev를 휴대폰 등에서 IP로 열면 "localhost"는 그 기기 자신을 가리키므로, API도
// 지금 접속한 호스트(= 개발 PC)로 부른다. 운영처럼 localhost가 아닌 주소는 그대로 쓴다.
function resolveApiBaseUrl(): string {
  if (typeof window === "undefined") return ENV_API_BASE_URL;
  const url = new URL(ENV_API_BASE_URL);
  const isLocal = (host: string) => host === "localhost" || host === "127.0.0.1";
  if (!isLocal(url.hostname) || isLocal(window.location.hostname)) {
    return ENV_API_BASE_URL;
  }
  url.hostname = window.location.hostname;
  return url.origin;
}

export const API_BASE_URL = resolveApiBaseUrl();

export const api = axios.create({ baseURL: API_BASE_URL });

const ADMIN_AUTH_NO_REFRESH = [
  "/admin/auth/login",
  "/admin/auth/refresh",
  "/admin/auth/logout",
];

function isAdminRequest(url: string | undefined): boolean {
  return (url ?? "").startsWith("/admin");
}

api.interceptors.request.use((config) => {
  const token = isAdminRequest(config.url)
    ? getAdminToken()
    : getUserToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

let refreshPromise: Promise<string> | null = null;
let refreshAdminPromise: Promise<string> | null = null;

async function refreshAdminAccessToken(): Promise<string> {
  const refreshToken = getAdminRefreshToken();
  if (!refreshToken) throw new Error("관리자 리프레시 토큰이 없습니다.");
  const res = await axios.post<{
    access_token: string;
    refresh_token: string;
  }>(`${API_BASE_URL}/admin/auth/refresh`, { refresh_token: refreshToken });
  setAdminTokens(res.data.access_token, res.data.refresh_token, getAdminPersist());
  return res.data.access_token;
}

/**
 * 관리자 열쇠 바꾸기 — 같은 브라우저의 탭끼리 한 번에 하나씩(Web Locks). 탭마다 따로 바꾸면 같은 열쇠를 두 번 내밀게 된다.
 * 줄을 기다리는 동안 다른 탭이 이미 바꿨으면(쿠키의 access 가 401 받은 것과 다르면) 그 열쇠를 그대로 쓴다.
 */
async function refreshAdminShared(usedToken: string | null): Promise<string> {
  const run = async () => {
    const current = getAdminToken();
    if (current && current !== usedToken) return current;
    return refreshAdminAccessToken();
  };
  if (typeof navigator !== "undefined" && "locks" in navigator) {
    return await navigator.locks.request("admix-admin-refresh", run);
  }
  return run();
}

/** 열쇠를 못 바꾼 까닭이 로그인 문제(없음 · 401 · 403)인지 — 서버가 잠깐 안 되거나 네트워크가 끊긴 건 로그아웃하지 않는다. */
const isAdminAuthRejected = (err: unknown) =>
  !axios.isAxiosError(err) ||
  err.response?.status === 401 ||
  err.response?.status === 403;

async function refreshAccessToken(): Promise<string> {
  const refreshToken = getRefreshToken();
  if (!refreshToken) throw new Error("리프레시 토큰이 없습니다.");
  const res = await axios.post<{
    access_token: string;
    refresh_token: string;
  }>(`${API_BASE_URL}/auth/refresh`, { refresh_token: refreshToken });
  setTokens(res.data.access_token, res.data.refresh_token, getPersist());
  return res.data.access_token;
}

api.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const original = error.config as
      | (InternalAxiosRequestConfig & { _retry?: boolean })
      | undefined;

    const url = original?.url ?? "";

    // 관리자 토큰 만료/무효(401): refresh 로 access 재발급 시도, 실패 시 로그인으로.
    // 로그인·refresh·로그아웃은 제외(그 자체 실패 시 리다이렉트 루프 방지). /admin/auth/me 는
    // 사이드바 메뉴 권한을 받는 요청이라 재발급 대상에 넣는다(빠지면 메뉴가 대시보드만 보인다).
    if (
      error.response?.status === 401 &&
      isAdminRequest(url) &&
      !ADMIN_AUTH_NO_REFRESH.some((path) => url.includes(path))
    ) {
      const endAdminSession = (cause: unknown) => {
        clearAdminToken();
        if (typeof window !== "undefined") {
          // 로그인 뒤 보던 어드민 화면으로 돌아오게(로그인 화면 ?next=).
          const here = window.location.pathname + window.location.search;
          const back =
            here.startsWith("/admin/") && !here.startsWith("/admin/login")
              ? `?next=${encodeURIComponent(here)}`
              : "";
          window.location.href = `/admin/login${back}`;
        }
        return Promise.reject(cause);
      };

      if (!original || original._retry || !getAdminRefreshToken()) {
        return endAdminSession(error);
      }
      original._retry = true;
      const usedToken =
        String(original.headers.Authorization ?? "").replace(/^Bearer /, "") ||
        null;

      let newToken: string;
      try {
        refreshAdminPromise =
          refreshAdminPromise ?? refreshAdminShared(usedToken);
        newToken = await refreshAdminPromise;
      } catch (refreshError) {
        if (!isAdminAuthRejected(refreshError)) return Promise.reject(error);
        // 그사이 다른 탭이 새 열쇠를 받았으면 로그아웃하지 않고 그걸로 다시 한다.
        const current = getAdminToken();
        if (!current || current === usedToken) {
          return endAdminSession(refreshError);
        }
        newToken = current;
      } finally {
        refreshAdminPromise = null;
      }

      original.headers.Authorization = `Bearer ${newToken}`;
      return api(original);
    }

    const isAuthEndpoint =
      url.includes("/auth/login") ||
      url.includes("/auth/register") ||
      url.includes("/auth/refresh");

    const isUserAuthError =
      error.response?.status === 401 &&
      !!original &&
      !original._retry &&
      !isAdminRequest(url) &&
      !isAuthEndpoint;

    if (!isUserAuthError || !original) {
      return Promise.reject(error);
    }

    original._retry = true;

    // 세션이 끝나면 첫 화면으로 — 콜라보 화면(/partners…)이면 비회원용 콜라보 소개(/partners)로.
    const endSession = (cause: unknown) => {
      clearUserToken();
      if (typeof window !== "undefined") {
        window.location.href = window.location.pathname.startsWith("/partners")
          ? "/partners"
          : "/";
      }
      return Promise.reject(cause);
    };

    // 갱신 수단이 없으면 세션 종료 → 홈(콜라보는 소개)으로
    if (!getRefreshToken()) {
      return endSession(error);
    }

    let newToken: string;
    try {
      refreshPromise = refreshPromise ?? refreshAccessToken();
      newToken = await refreshPromise;
    } catch (refreshError) {
      return endSession(refreshError);
    } finally {
      refreshPromise = null;
    }

    original.headers.Authorization = `Bearer ${newToken}`;
    return api(original);
  },
);
