import { LayoutDashboard, Bell, Navigation, History, User } from "lucide-react";

const ITEMS = [
  { id: "dashboard", label: "Dashboard", icon: LayoutDashboard, enabled: true },
  { id: "routes", label: "Routes", icon: Navigation, enabled: true },
  { id: "alerts", label: "Notifications", icon: Bell, enabled: true },
  { id: "history", label: "AQI History", icon: History, enabled: true },
  { id: "profile", label: "Profile", icon: User, enabled: true },
];

function BottomNav({ page, onNavigate, unread = 0 }) {
  return (
    <nav className="bottom-nav" aria-label="Main navigation">
      {ITEMS.map((item) => {
        const Icon = item.icon;
        return (
          <button
            key={item.id}
            className={"bn-item" + (page === item.id ? " active" : "")}
            disabled={!item.enabled}
            title={item.enabled ? item.label : "Coming in a later milestone"}
            onClick={() => item.enabled && onNavigate(item.id)}
          >
            <Icon size={22} />
            {item.id === "alerts" && unread > 0 && (
              <span className="nav-badge">{unread > 99 ? "99+" : unread}</span>
            )}
            <span className="bn-label">{item.label}</span>
          </button>
        );
      })}
    </nav>
  );
}

export default BottomNav;