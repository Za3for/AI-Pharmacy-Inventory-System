export default function Navbar() {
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
      <span style={{ fontSize: "14px", color: "#64748b" }}>Admin Panel</span>
    </header>
  );
}