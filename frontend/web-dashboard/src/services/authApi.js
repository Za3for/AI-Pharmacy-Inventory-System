import { apiRequest } from './apiClient';

const USE_MOCK = import.meta.env.VITE_USE_MOCK === 'true';

const normalizeSession = (data) => {
  const rawUser = data?.user || {};
  return {
    accessToken: data?.accessToken || data?.token,
    user: {
      ...rawUser,
      id: rawUser.id ?? rawUser.userId ?? rawUser.user_id,
      name: rawUser.name ?? rawUser.fullName ?? rawUser.full_name ?? rawUser.email,
      role: rawUser.role ?? rawUser.roleName ?? rawUser.role_name,
      branchId: rawUser.branchId ?? rawUser.branch_id ?? null,
    },
  };
};

export const login = async (email, password) => {
  const data = await apiRequest('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
  return USE_MOCK ? data : normalizeSession(data);
};

export const logout = () =>
  apiRequest('/auth/logout', {
    method: 'POST',
  });

export const getSetupStatus = async () => {
  if (USE_MOCK) return { setupRequired: false };
  return apiRequest('/auth/setup-status');
};

export const setupAdmin = async (payload) => {
  const data = await apiRequest('/auth/setup-admin', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return normalizeSession(data);
};

export const changePassword = (current_password, new_password) =>
  apiRequest('/auth/change-password', {
    method: 'PATCH',
    body: JSON.stringify({ current_password, new_password }),
  });

export const forgotPassword = (email) =>
  apiRequest('/auth/forgot-password', {
    method: 'POST',
    body: JSON.stringify({ email }),
  });

export const resetPassword = (token, new_password) =>
  apiRequest('/auth/reset-password', {
    method: 'POST',
    body: JSON.stringify({ token, new_password }),
  });

export const register = (name, email, password) =>
  apiRequest('/auth/register', {
    method: 'POST',
    body: JSON.stringify({ name, email, password }),
  });
