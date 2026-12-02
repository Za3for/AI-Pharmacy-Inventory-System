import { apiRequest } from './apiClient';

export const login = async (email, password) => {
  const data = await apiRequest('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
  return {
    accessToken: data.token || data.accessToken,
    user: data.user,
  };
};

export const getSetupStatus = () => apiRequest('/auth/setup-status');

export const setupAdmin = async (payload) => {
  const data = await apiRequest('/auth/setup-admin', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return {
    accessToken: data.token || data.accessToken,
    user: data.user,
  };
};

export const register = (name, email, password) =>
  apiRequest('/auth/register', {
    method: 'POST',
    body: JSON.stringify({ full_name: name, email, password }),
  });
