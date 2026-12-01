import { Pill, AlertTriangle, TrendingUp } from "lucide-react";

export default function Dashboard() {
  const stats = [
    { title: "Total Medicines", value: "1,240", icon: <Pill color="#0ea5e9" /> },
    { title: "Low Stock Alerts", value: "18", icon: <AlertTriangle color="#f59e0b" /> },
    { title: "Today's Sales", value: "EGP 8,450", icon: <TrendingUp color="#10b981" /> },
  ];

  return (
    <div>
      <h2 style={{ marginBottom: "20px", color: "#0f172a" }}>Overview</h2>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
          gap: "20px",
        }}
      >
        {stats.map((item, index) => (
          <div
            key={index}
            style={{
              backgroundColor: "#fff",
              padding: "20px",
              borderRadius: "12px",
              border: "1px solid #e2e8f0",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
            }}
          >
            <div>
              <p style={{ margin: 0, color: "#64748b", fontSize: "14px" }}>{item.title}</p>
              <h3 style={{ margin: "8px 0 0", fontSize: "24px", color: "#0f172a" }}>
                {item.value}
              </h3>
            </div>
            {item.icon}
          </div>
        ))}
      </div>
    </div>
  );
}