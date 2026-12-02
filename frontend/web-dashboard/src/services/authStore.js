let accessToken = null;
let user = null;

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

function normalizeUser(userData) {
  if (!userData) return null;
  const role = userData.role_name || userData.role || 'pharmacist';
  const name = userData.full_name || userData.name || 'User';
  const branchId = userData.branch_id ?? userData.branchId ?? null;
  const id = userData.user_id ?? userData.id;
  return {
    ...userData,
    id,
    name,
    role,
    branchId,
  };
}

export const setSession = (token, userData) => {
  accessToken = token;
  user = normalizeUser(userData);
};

export const getToken = () => accessToken;
export const getUser = () => user;

export const clearSession = () => {
  accessToken = null;
  user = null;
};

export const canApprove = (currentUser = user) =>
  ['admin', 'manager', 'branch_manager', 'central_management', 'system_admin'].includes(currentUser?.role);

export const canManageAdmin = (currentUser = user) =>
  ['admin', 'system_admin', 'central_management'].includes(currentUser?.role);
