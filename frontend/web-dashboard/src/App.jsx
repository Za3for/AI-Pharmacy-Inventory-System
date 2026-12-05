import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { PreferencesProvider } from './services/preferences';
import AppLayout from './layouts/AppLayout';
import ProtectedRoute from './components/ProtectedRoute';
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
import AuthPage from './pages/AuthPage';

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
              <Route path="/branches" element={<Branches />} />
              <Route path="/medicines" element={<Medicines />} />
              <Route path="/inventory" element={<Inventory />} />
              <Route path="/alerts" element={<Alerts />} />
              <Route path="/operations" element={<Operations />} />
              <Route path="/recommendations" element={<Recommendations />} />
              <Route path="/reports" element={<Reports />} />
              <Route path="/sales" element={<Sales />} />
              <Route path="/chatbot" element={<Chatbot />} />
              <Route path="/users" element={<Users />} />
              <Route path="/ai-monitoring" element={<AiMonitoringCenter />} />
            </Route>
          </Route>
        </Routes>
      </BrowserRouter>
    </PreferencesProvider>
  );
}
