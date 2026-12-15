import { api } from "../api";

export async function createUser(data) {
  const res = await api.post("/users", data);
  return res.data;
}

export async function getUser(id) {
  const res = await api.get(`/users/${id}`);
  return res.data;
}

export async function updateUser(id, data) {
  const res = await api.put(`/users/${id}`, data);
  return res.data;
}

export async function loginUser(email, password) {
  const res = await api.post("/users/login", { email, password });
  return res.data;
}

export async function changePassword(id, currentPassword, newPassword) {
  const res = await api.put(`/users/${id}/password`, { currentPassword, newPassword });
  return res.data;
}