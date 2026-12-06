import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { PreferencesProvider } from './services/preferences';
import AppLayout from './layouts/AppLayout';
import ProtectedRoute from './components/ProtectedRoute';
import RoleGuard from './components/RoleGuard';
import Dashboard from './pages/Dashboard';
import Inventory from './pages/Inventory';
import Branches from './pages/Branches';
import Medicines from './pages/Medicines';
import Alerts from './pages/Alerts';
import Operations from './pages/Operations';
import Recommendations from './pages/Recommendations';
import Reports from './pages/Reports';
import Sales from './pages/Sales';
import Chatbot from './pages/Chatbot';
import Users from './pages/Users';
import AiMonitoringCenter from './pages/AiMonitoringCenter';
import Notifications from './pages/Notifications';
import Profile from './pages/Profile';
import AuthPage from './pages/AuthPage';

const ADMIN_ROLES = ['admin', 'central_management', 'system_admin'];
const ALL_STAFF = [...ADMIN_ROLES, 'manager', 'branch_manager', 'pharmacist', 'inventory_staff', 'branch_employee'];
const SALES_ROLES = [...ADMIN_ROLES, 'manager', 'branch_manager', 'pharmacist'];
const OPS_ROLES = [...ADMIN_ROLES, 'manager', 'branch_manager', 'inventory_staff'];

export default function App() {
  return (
    <PreferencesProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<AuthPage />} />
          <Route path="/register" element={<AuthPage />} />
          <Route element={<ProtectedRoute />}>
            <Route element={<AppLayout />}>
              <Route path="/" element={<Dashboard />} />
              <Route
                path="/branches"
                element={
                  <RoleGuard allowedRoles={ADMIN_ROLES}>
                    <Branches />
                  </RoleGuard>
                }
              />
              <Route
                path="/medicines"
                element={
                  <RoleGuard allowedRoles={ALL_STAFF}>
                    <Medicines />
                  </RoleGuard>
                }
              />
              <Route
                path="/inventory"
                element={
                  <RoleGuard allowedRoles={ALL_STAFF}>
                    <Inventory />
                  </RoleGuard>
                }
              />
              <Route
                path="/alerts"
                element={
                  <RoleGuard allowedRoles={ALL_STAFF}>
                    <Alerts />
                  </RoleGuard>
                }
              />
              <Route
                path="/operations"
                element={
                  <RoleGuard allowedRoles={OPS_ROLES}>
                    <Operations />
                  </RoleGuard>
                }
              />
              <Route
                path="/recommendations"
                element={
                  <RoleGuard allowedRoles={ALL_STAFF}>
                    <Recommendations />
                  </RoleGuard>
                }
              />
              <Route
                path="/reports"
                element={
                  <RoleGuard allowedRoles={SALES_ROLES}>
                    <Reports />
                  </RoleGuard>
                }
              />
              <Route
                path="/sales"
                element={
                  <RoleGuard allowedRoles={SALES_ROLES}>
                    <Sales />
                  </RoleGuard>
                }
              />
              <Route
                path="/chatbot"
                element={
                  <RoleGuard allowedRoles={ALL_STAFF}>
                    <Chatbot />
                  </RoleGuard>
                }
              />
              <Route
                path="/notifications"
                element={
                  <RoleGuard allowedRoles={ALL_STAFF}>
                    <Notifications />
                  </RoleGuard>
                }
              />
              <Route
                path="/profile"
                element={
                  <RoleGuard allowedRoles={ALL_STAFF}>
                    <Profile />
                  </RoleGuard>
                }
              />
              <Route
                path="/users"
                element={
                  <RoleGuard allowedRoles={ADMIN_ROLES}>
                    <Users />
                  </RoleGuard>
                }
              />
              <Route
                path="/ai-monitoring"
                element={
                  <RoleGuard allowedRoles={ADMIN_ROLES}>
                    <AiMonitoringCenter />
                  </RoleGuard>
                }
              />
            </Route>
          </Route>
        </Routes>
      </BrowserRouter>
    </PreferencesProvider>
  );
}
