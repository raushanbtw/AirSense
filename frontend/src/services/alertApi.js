const API = import.meta.env.VITE_API_URL || "http://localhost:5000/api";

async function request(path, options = {}) {
  const res = await fetch(`${API}${path}`, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

const body = (obj) => JSON.stringify(obj);

export const getAlerts = (userId, { status = "active", category = "", page = 1, limit = 20 } = {}) =>
  request(`/alerts?${new URLSearchParams({ userId, status, category, page, limit })}`);

export const getUnreadCount = (userId) => request(`/alerts/unread-count?userId=${userId}`);
export const markRead = (id, userId) => request(`/alerts/${id}/read`, { method: "PATCH", body: body({ userId }) });
export const markAllRead = (userId) => request(`/alerts/read-all`, { method: "PATCH", body: body({ userId }) });
export const dismissAlert = (id, userId) => request(`/alerts/${id}/dismiss`, { method: "PATCH", body: body({ userId }) });
export const deleteAlert = (id, userId) => request(`/alerts/${id}?userId=${userId}`, { method: "DELETE" });
export const clearHistory = (userId) => request(`/alerts/history?userId=${userId}`, { method: "DELETE" });
export const sendTestAlert = (userId) => request(`/alerts/test`, { method: "POST", body: body({ userId }) });
export const checkAlert = (userId, aqi, context = {}) =>
  request(`/alerts/check`, { method: "POST", body: body({ userId, aqi, ...context }) });

export const getSettings = (userId) => request(`/settings/${userId}`);
export const saveSettings = (userId, settings) =>
  request(`/settings/${userId}`, { method: "PUT", body: body(settings) });
