import { apiRequest } from './apiClient';

export const getInventory = (params = {}) => {
  const query = new URLSearchParams(params).toString();
  return apiRequest(`/inventory${query ? `?${query}` : ''}`);
};