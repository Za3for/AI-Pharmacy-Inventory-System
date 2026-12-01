import { useNavigate } from "react-router-dom";
import { getUser, clearSession } from "../services/authStore";

export default function Navbar() {
  const navigate = useNavigate();
  const user = getUser();

  const handleLogout = () => {
    clearSession();
    navigate("/login", { replace: true });
  };

  return (
    <header
      style={{
        height: "64px",
        backgroundColor: "#ffffff",
        borderBottom: "1px solid #e2e8f0",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        padding: "0 24px",
      }}
    >
      <h3 style={{ margin: 0, color: "#1e293b" }}>Pharmacy Inventory System</h3>

      <div style={{ display: "flex", alignItems: "center", gap: "16px" }}>
        <span style={{ fontSize: "14px", color: "#64748b" }}>
          {user ? user.name : "Admin Panel"}
        </span>
        <button
          type="button"
          onClick={handleLogout}
          style={{
            padding: "6px 14px",
            border: "1px solid #cbd5e1",
            borderRadius: "8px",
            backgroundColor: "#fff",
            color: "#0f172a",
            fontWeight: 600,
            cursor: "pointer",
          }}
        >
          Logout
        </button>
      </div>
    </header>
  );
}