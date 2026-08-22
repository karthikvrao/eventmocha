/**
 * Shared API utilities for authenticated requests to the EventMocha backend service.
 *
 * Uses Firebase Auth to retrieve the active user's ID token and injects it
 * as a Bearer token in the Authorization header.
 */
import { auth } from './firebase';

const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:8000';

/**
 * Get the Firebase ID token for the currently signed-in user.
 * Throws an error if no user session is active.
 */
export async function getAuthToken(): Promise<string> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('User not authenticated');
  }
  return currentUser.getIdToken();
}

/**
 * Authenticated fetch wrapper that injects the Authorization header automatically.
 * Rejects with a descriptive error on non-2xx responses.
 */
export async function apiFetch<T = unknown>(
  endpointPath: string,
  fetchOptions: RequestInit = {},
): Promise<T> {
  let authToken = '';
  try {
    authToken = await getAuthToken();
  } catch {
    // If no user is logged in, attempt request without token (e.g. public endpoints or local dev)
    authToken = '';
  }

  const requestHeaders: HeadersInit = {
    'Content-Type': 'application/json',
    ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
    ...fetchOptions.headers,
  };

  const response = await fetch(`${API_BASE_URL}${endpointPath}`, {
    ...fetchOptions,
    headers: requestHeaders,
  });

  if (!response.ok) {
    // Try to extract a backend detail message, fall back to status text
    let errorDetail = response.statusText;
    try {
      const responseBody = await response.json();
      errorDetail = responseBody.detail || JSON.stringify(responseBody);
    } catch {
      // Non-JSON response fallback
    }
    throw new Error(`API error ${response.status}: ${errorDetail}`);
  }

  return response.json() as Promise<T>;
}

/**
 * Shorthand for authenticated POST requests with JSON payload.
 */
export async function apiPost<T = unknown>(
  endpointPath: string,
  requestPayload: Record<string, unknown>,
): Promise<T> {
  return apiFetch<T>(endpointPath, {
    method: 'POST',
    body: JSON.stringify(requestPayload),
  });
}

/**
 * Gets the Google Workspace connection status for the current user.
 */
export async function getWorkspaceStatus(): Promise<{ hasConsent: boolean }> {
  return apiFetch<{ hasConsent: boolean }>('/api/user/workspace-status');
}

/**
 * Builds the URL to initiate the Workspace OAuth flow.
 * Since this is used in window.open(), we return the full URL with the token.
 */
export async function getWorkspaceAuthUrl(): Promise<string> {
  const token = await getAuthToken();
  return `${API_BASE_URL}/api/auth/workspace/initiate?token=${encodeURIComponent(token)}`;
}

/**
 * Revokes Google Workspace access for the current user.
 */
export async function revokeWorkspaceConsent(): Promise<{ status: string }> {
  return apiPost<{ status: string }>('/api/auth/workspace/revoke', {});
}
