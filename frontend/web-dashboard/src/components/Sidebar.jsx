import { NavLink } from "react-router-dom";
import { LayoutDashboard, Pill } from "lucide-react";

export default function Sidebar() {
  const linkStyle = ({ isActive }) => ({
    display: "flex",
    alignItems: "center",
    gap: "10px",
    padding: "12px 16px",
    borderRadius: "8px",
    textDecoration: "none",
    color: isActive ? "#fff" : "#cbd5e1",
    backgroundColor: isActive ? "#0ea5e9" : "transparent",
    marginBottom: "8px",
    fontWeight: "500",
  });

  return (
    <aside
      style={{
        width: "240px",
        backgroundColor: "#0f172a",
        color: "#fff",
        padding: "24px 16px",
        minHeight: "100vh",
      }}
    >
      <h2 style={{ fontSize: "20px", marginBottom: "28px", paddingLeft: "8px" }}>
        AI Pharmacy
      </h2>
      <nav>
        <NavLink to="/" style={linkStyle}>
          <LayoutDashboard size={20} />
          <span>Dashboard</span>
        </NavLink>
        <NavLink to="/inventory" style={linkStyle}>
          <Pill size={20} />
          <span>Inventory</span>
        </NavLink>
      </nav>
    </aside>
  );
}