import { Suspense, lazy } from 'react';
import { BrowserRouter, Link, Navigate, Routes, Route } from 'react-router-dom';
import { PreferencesProvider } from './services/preferences';
import AppLayout from './layouts/AppLayout';
import ProtectedRoute from './components/ProtectedRoute';
import RoleGuard from './components/RoleGuard';
import ErrorBoundary from './components/ErrorBoundary';
import Dashboard from './pages/Dashboard';
import AuthPage from './pages/AuthPage';

const Inventory = lazy(() => import('./pages/Inventory'));
const Branches = lazy(() => import('./pages/Branches'));
const Medicines = lazy(() => import('./pages/Medicines'));
const Alerts = lazy(() => import('./pages/Alerts'));
const Operations = lazy(() => import('./pages/Operations'));
const Suppliers = lazy(() => import('./pages/Suppliers'));
const Recommendations = lazy(() => import('./pages/Recommendations'));
const Reports = lazy(() => import('./pages/Reports'));
const Sales = lazy(() => import('./pages/Sales'));
const Chatbot = lazy(() => import('./pages/Chatbot'));
const Users = lazy(() => import('./pages/Users'));
const AiMonitoringCenter = lazy(() => import('./pages/AiMonitoringCenter'));
const Notifications = lazy(() => import('./pages/Notifications'));
const Profile = lazy(() => import('./pages/Profile'));

const ADMIN_ROLES = ['admin', 'central_management', 'system_admin'];
const ALL_STAFF = [...ADMIN_ROLES, 'manager', 'branch_manager', 'pharmacist', 'inventory_staff', 'branch_employee'];
const SALES_ROLES = [...ADMIN_ROLES, 'manager', 'branch_manager', 'pharmacist'];
const OPS_ROLES = [...ADMIN_ROLES, 'manager', 'branch_manager', 'inventory_staff'];

export default function App() {
  return (
    <PreferencesProvider>
      <BrowserRouter>
        <ErrorBoundary>
          <Suspense fallback={<div style={{ padding: '32px', textAlign: 'center', color: '#94a3b8' }}>Loading...</div>}>
            <Routes>
            <Route path="/login" element={<AuthPage />} />
            <Route path="/register" element={<Navigate to="/login" replace />} />
            <Route element={<ProtectedRoute />}>
              <Route element={<AppLayout />}>
                <Route path="/" element={<Dashboard />} />
                <Route path="/dashboard" element={<Navigate to="/" replace />} />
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
                path="/suppliers"
                element={
                  <RoleGuard allowedRoles={OPS_ROLES}>
                    <Suppliers />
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
              <Route
                path="*"
                element={
                  <div style={{ padding: '48px 24px', textAlign: 'center', maxWidth: '520px', margin: '0 auto' }}>
                    <h1 style={{ fontSize: '42px', fontWeight: 800, margin: '0 0 8px', color: 'var(--text-primary)' }}>404</h1>
                    <p style={{ color: 'var(--text-secondary)', marginBottom: '20px' }}>
                      The page you requested could not be found / الصفحة المطلوبة غير موجودة.
                    </p>
                    <Link
                      to="/"
                      style={{
                        display: 'inline-block',
                        padding: '10px 20px',
                        borderRadius: '10px',
                        background: 'var(--accent-gradient)',
                        color: '#fff',
                        fontWeight: 700,
                        textDecoration: 'none',
                      }}
                    >
                      Back to Dashboard / العودة للرئيسية
                    </Link>
                  </div>
                }
              />
            </Route>
          </Route>
            </Routes>
          </Suspense>
        </ErrorBoundary>
      </BrowserRouter>
    </PreferencesProvider>
  );
}
