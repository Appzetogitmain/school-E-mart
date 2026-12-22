import axios from 'axios';
import { ENV } from '../config/env';
import useAuthStore from '../store/useAuthStore';
import { refreshSession } from './authApi';
import { PORTAL_LOGIN_PATHS } from '../utils/mappers/userMapper';
import { portalFromPathname, roleMatchesPortal } from '../utils/portalToken';

const apiClient = axios.create({
  baseURL: ENV.API_URL,
  withCredentials: true,
  // Without a timeout, a hung backend/cold DB connection leaves the UI
  // spinning forever instead of surfacing a retryable error.
  timeout: 20000,
  headers: {
    'Content-Type': 'application/json',
  },
});

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const getRequestPath = (url = '') => url.split('?')[0];

/**
 * Unauthenticated auth flows where 401 means invalid credentials/OTP — not an expired session.
 * Refresh must never run for these paths.
 */
const isUnauthenticatedAuthPath = (url = '') => {
  const path = getRequestPath(url);

  if (path === '/auth/refresh' || path === '/auth/logout') {
    return true;
  }

  if (path.endsWith('/login') || path.endsWith('/register')) {
    return true;
  }

  if (
    path.startsWith('/auth/parent/otp/') ||
    path.startsWith('/auth/customer/otp/') ||
    path.startsWith('/auth/parent/web/') ||
    path === '/auth/parent/school-lookup' ||
    path === '/auth/forgot-password' ||
    path === '/auth/reset-password' ||
    path === '/auth/email/verify' ||
    path === '/vendor/register'
  ) {
    return true;
  }

  return false;
};

const shouldAttemptTokenRefresh = (url = '') => {
  if (isUnauthenticatedAuthPath(url)) {
    return false;
  }

  // Only refresh a session this portal actually has. Refreshing "whatever cookie is
  // around" could hand a page another portal's token (e.g. parent token on a school page).
  return Boolean(useAuthStore.getState().getEffectiveToken?.(getRequestPath(url)));
};

const currentPagePortal = () =>
  (typeof window === 'undefined' ? 'parent' : portalFromPathname(window.location.pathname));

const redirectToLogin = (url = '') => {
  const path = getRequestPath(url);
  const pagePortal = currentPagePortal();
  const isAdminReq = path.startsWith('/admin') || (typeof window !== 'undefined' && window.location.pathname.startsWith('/superadmin'));
  const isVendorReq = path.startsWith('/vendor') || (typeof window !== 'undefined' && window.location.pathname.startsWith('/vendor'));
  const isSchoolReq = path.startsWith('/school') || (typeof window !== 'undefined' && window.location.pathname.startsWith('/school'));

  // The page's own portal wins (a teacher page must not log the school admin out).
  const targetPortal = pagePortal !== 'parent'
    ? pagePortal
    : (isAdminReq ? 'admin' : (isVendorReq ? 'vendor' : (isSchoolReq ? 'school' : 'parent')));
  
  useAuthStore.getState().logout({ callApi: false, portal: targetPortal });

  const loginPath = PORTAL_LOGIN_PATHS[targetPortal] || PORTAL_LOGIN_PATHS.default;
  if (typeof window !== 'undefined' && window.location.pathname !== loginPath) {
    // Only redirect if current window matches the failed portal
    const currentIsAdmin = window.location.pathname.startsWith('/superadmin') || window.location.pathname.startsWith('/admin');
    if ((isAdminReq && currentIsAdmin) || (!isAdminReq && !currentIsAdmin)) {
      window.location.href = loginPath;
    }
  }
};

let refreshPromise = null;

const tryRefreshToken = async () => {
  if (!refreshPromise) {
    refreshPromise = refreshSession()
      .then((data) => {
        // The refresh cookie is shared by all portals; do not adopt another portal's login.
        if (!roleMatchesPortal(data.user?.role, currentPagePortal())) {
          throw new Error('REFRESHED_SESSION_BELONGS_TO_ANOTHER_PORTAL');
        }
        useAuthStore.getState().setToken(data.accessToken);
        if (data.user) {
          useAuthStore.getState().setUser(data.user);
        }
        return data.accessToken;
      })
      .finally(() => {
        refreshPromise = null;
      });
  }

  return refreshPromise;
};

/**
 * Auth paths that are reachable signed out but must still carry the token when there
 * is one. Parent registration doubles as "finish my profile" for an account that was
 * created for the user by the OTP login: without the token the server cannot tell that
 * the caller owns the number and refuses with PHONE_EXISTS, which is a dead end for
 * someone who is already signed in.
 *
 * Kept separate from isUnauthenticatedAuthPath so the 401-refresh rules are unchanged.
 */
const ALWAYS_ATTACH_TOKEN_PATHS = new Set(['/auth/parent/register']);

apiClient.interceptors.request.use(
  (config) => {
    const path = getRequestPath(config.url || '');
    if (!isUnauthenticatedAuthPath(config.url || '') || ALWAYS_ATTACH_TOKEN_PATHS.has(path)) {
      const state = useAuthStore.getState();
      const token = state.getEffectiveToken ? state.getEffectiveToken(path) : state.token;
      if (token) {
        config.headers.Authorization = `Bearer ${token}`;
      }
    }

    // When sending FormData, remove Content-Type so browser sets boundary automatically
    if (typeof FormData !== 'undefined' && config.data instanceof FormData) {
      delete config.headers['Content-Type'];
      delete config.headers['content-type'];
    }
    return config;
  },
  (error) => Promise.reject(error)
);

apiClient.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;

    if (
      error.response?.status === 401 &&
      originalRequest &&
      !originalRequest._retry &&
      shouldAttemptTokenRefresh(originalRequest.url || '')
    ) {
      originalRequest._retry = true;

      try {
        const accessToken = await tryRefreshToken();
        originalRequest.headers.Authorization = `Bearer ${accessToken}`;
        return apiClient(originalRequest);
      } catch {
        redirectToLogin(originalRequest.url || '');
      }
    } else if (
      error.response?.status === 401 &&
      originalRequest &&
      !isUnauthenticatedAuthPath(originalRequest.url || '') &&
      currentPagePortal() !== 'parent' &&
      !useAuthStore.getState().getEffectiveToken?.()
    ) {
      // A school/vendor/admin/teacher page with no session of its own: go to that login
      // instead of showing a confusing error.
      redirectToLogin(originalRequest.url || '');
    }

    // A flaky connection (dropped wifi, cold server) never reaches the
    // server at all — no error.response. Retry idempotent GETs exactly
    // once after a short delay instead of surfacing a hard failure for a
    // transient blip.
    if (
      !error.response &&
      originalRequest &&
      (originalRequest.method || 'get').toLowerCase() === 'get' &&
      !originalRequest._networkRetry &&
      ['ECONNABORTED', 'ERR_NETWORK'].includes(error.code)
    ) {
      originalRequest._networkRetry = true;
      await delay(800);
      return apiClient(originalRequest);
    }

    return Promise.reject(error);
  }
);

export default apiClient;
