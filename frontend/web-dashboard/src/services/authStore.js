let accessToken = null;
let user = null;

export const setSession = (token, userData) => {
  accessToken = token;
  user = userData;
};

export const getToken = () => accessToken;
export const getUser = () => user;

export const clearSession = () => {
  accessToken = null;
  user = null;
};

export const canApprove = (currentUser = user) =>
  ['branch_manager', 'central_management', 'system_admin'].includes(currentUser?.role);

export const canManageAdmin = (currentUser = user) =>
  ['central_management', 'system_admin'].includes(currentUser?.role);

export const ROLE_LABELS = {
  branch_employee: 'Branch Employee',
  branch_manager: 'Branch Manager',
  central_management: 'Central Management',
  system_admin: 'System Admin',
};
