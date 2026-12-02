import { apiRequest } from './apiClient';

export const getDashboardSummary = () => apiRequest('/dashboard/summary');
export const getBranches = () => apiRequest('/branches');
export const createBranch = (payload) =>
  apiRequest('/branches', { method: 'POST', body: JSON.stringify(payload) });

export const getMedicines = (params = {}) => {
  const query = new URLSearchParams(params).toString();
  return apiRequest(`/medicines${query ? `?${query}` : ''}`);
};
export const createMedicine = (payload) =>
  apiRequest('/medicines', { method: 'POST', body: JSON.stringify(payload) });

export const getAlerts = () => apiRequest('/alerts');

export const getTransfers = () => apiRequest('/transfers');
export const createTransfer = (payload) =>
  apiRequest('/transfers', { method: 'POST', body: JSON.stringify(payload) });
export const decideTransfer = (id, action, actor) =>
  apiRequest(`/transfers/${id}/decision`, {
    method: 'PATCH',
    body: JSON.stringify({ action, actor }),
  });

export const getPurchases = () => apiRequest('/purchases');
export const createPurchase = (payload) =>
  apiRequest('/purchases', { method: 'POST', body: JSON.stringify(payload) });
export const decidePurchase = (id, action, actor) =>
  apiRequest(`/purchases/${id}/decision`, {
    method: 'PATCH',
    body: JSON.stringify({ action, actor }),
  });

export const getRecommendations = () => apiRequest('/recommendations');
export const decideRecommendation = (id, action, actor) =>
  apiRequest(`/recommendations/${id}/decision`, {
    method: 'POST',
    body: JSON.stringify({ action, actor }),
  });

export const getReportsOverview = () => apiRequest('/reports/overview');

export const askChatbot = (question) =>
  apiRequest('/chat/ask', {
    method: 'POST',
    body: JSON.stringify({ question }),
  });
