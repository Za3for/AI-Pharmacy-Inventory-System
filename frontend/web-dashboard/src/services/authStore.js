const STORAGE_KEY = 'pharmacy_session';

const loadSession = () => {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : { token: null, user: null };
  } catch {
    return { token: null, user: null };
  }
};

const initial = loadSession();
let accessToken = initial.token;
let user = initial.user;

export const setSession = (token, userData) => {
  accessToken = token;
  user = userData;
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ token, user: userData }));
  } catch {
    // ignore storage errors
  }
};

export const getToken = () => accessToken;
export const getUser = () => user;

export const clearSession = () => {
  accessToken = null;
  user = null;
  try {
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
};

export const canApprove = (currentUser = user) =>
  ['manager', 'admin', 'branch_manager', 'central_management', 'system_admin'].includes(currentUser?.role);

export const canManageAdmin = (currentUser = user) =>
  ['admin', 'central_management', 'system_admin'].includes(currentUser?.role);

export const ROLE_LABELS = {
  admin: 'System Admin',
  manager: 'Branch Manager',
  pharmacist: 'Pharmacist',
  inventory_staff: 'Inventory Staff',
  branch_employee: 'Branch Employee',
  branch_manager: 'Branch Manager',
  central_management: 'Central Management',
  system_admin: 'System Admin',
};
