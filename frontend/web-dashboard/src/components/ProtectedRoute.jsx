import { Navigate, Outlet } from "react-router-dom";
import { getToken } from "../services/authStore";

export default function ProtectedRoute() {
  return getToken() ? <Outlet /> : <Navigate to="/login" replace />;
}