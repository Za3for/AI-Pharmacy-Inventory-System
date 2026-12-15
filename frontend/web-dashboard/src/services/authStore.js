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
  const prevUserId = user?.id || user?.userId;
  accessToken = null;
  user = null;
  try {
    sessionStorage.removeItem(STORAGE_KEY);
    if (prevUserId) {
      sessionStorage.removeItem(`pharmacy_chatbot_threads_${prevUserId}`);
      localStorage.removeItem(`pharmacy_chatbot_threads_${prevUserId}`);
    }
    sessionStorage.removeItem('pharmacy_chatbot_threads_guest');
    localStorage.removeItem('pharmacy_chatbot_threads_guest');
    sessionStorage.removeItem('ai_monitoring_admin_audit');
    sessionStorage.removeItem('ai_monitoring_agent_overrides');
    localStorage.removeItem('ai_monitoring_admin_audit');
    localStorage.removeItem('ai_monitoring_agent_overrides');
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

export const ROLE_LABELS_AR = {
  admin: 'مدير النظام',
  manager: 'مدير فرع',
  pharmacist: 'صيدلي',
  inventory_staff: 'مسؤول مخزون',
  branch_employee: 'موظف فرع',
  branch_manager: 'مدير فرع',
  central_management: 'الإدارة المركزية',
  system_admin: 'مدير النظام',
};

export const getRoleLabel = (role, isRtl = false) => {
  if (!role) return isRtl ? 'موظف' : 'Staff';
  return isRtl
    ? ROLE_LABELS_AR[role] || ROLE_LABELS[role] || role
    : ROLE_LABELS[role] || role;
};
