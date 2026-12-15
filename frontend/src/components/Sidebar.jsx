import {
  LayoutDashboard, Bell, HeartPulse, History, Settings,
  ChevronsLeft, ChevronsRight, Navigation, LogIn, LogOut,
} from "lucide-react";
import Logo from "./Logo";

const ITEMS = [
  { id: "dashboard", label: "Dashboard", icon: LayoutDashboard, enabled: true },
  { id: "routes", label: "Map & Routes", icon: Navigation, enabled: true },
  { id: "alerts", label: "Notifications", icon: Bell, enabled: true },
  { id: "profile", label: "My Health Profile", icon: HeartPulse, enabled: true },
  { id: "history", label: "AQI History", icon: History, enabled: true },
  { id: "settings", label: "Settings", icon: Settings, enabled: true },
];

function Sidebar({ page, onNavigate, collapsed, onToggle, unread = 0, user, onSignOut }) {
  const ToggleIcon = collapsed ? ChevronsRight : ChevronsLeft;

  return (
    <nav className={"sidebar" + (collapsed ? " collapsed" : "")}>
      <div className="brand-row">
        <Logo className="brand-logo" />
        <button className="collapse-btn" onClick={onToggle} title={collapsed ? "Show sidebar" : "Hide sidebar"} aria-label={collapsed ? "Show sidebar" : "Hide sidebar"}>
          <ToggleIcon size={18} />
        </button>
      </div>

      <ul>
        {ITEMS.map((item) => {
          const Icon = item.icon;
          return (
            <li key={item.id} className={page === item.id ? "active" : ""}>
              <button
                className="nav-btn"
                disabled={!item.enabled}
                title={item.label}
                onClick={() => item.enabled && onNavigate(item.id)}
              >
                <Icon size={20} />
                <span className="nav-label">{item.label}</span>
                {item.id === "alerts" && unread > 0 && (
                  <span className="nav-badge">{unread > 99 ? "99+" : unread}</span>
                )}
              </button>
            </li>
          );
        })}
      </ul>

      <div className="side-auth">
        {user ? (
          <button className="nav-btn" onClick={onSignOut} title="Sign out">
            <LogOut size={20} />
            <span className="nav-label">Sign out</span>
          </button>
        ) : (
          <button className="nav-btn" onClick={() => onNavigate("profile")} title="Log in">
            <LogIn size={20} />
            <span className="nav-label">Log in</span>
          </button>
        )}
      </div>
    </nav>
  );
}

export default Sidebar;