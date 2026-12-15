import { Moon, Sun, User } from "lucide-react";
import Logo from "./Logo";
import { switchTheme } from "../utils/themeTransition";

function Header({ userName, theme, onTheme, onNavigate }) {
  const initial = (userName || "").trim().charAt(0).toUpperCase();

  const change = (next, e) => {
    if (next === theme) return;
    switchTheme(() => onTheme(next), e);
  };

  return (
    <header className="topbar">
      <button type="button" className="logo-btn" onClick={() => onNavigate("dashboard")} aria-label="Home">
        <Logo className="topbar-logo" />
      </button>

      <div className="topbar-right">
        <div className="theme-toggle" role="group" aria-label="Colour theme">
          <button type="button" className={theme === "light" ? "on" : ""} onClick={(e) => change("light", e)} aria-pressed={theme === "light"} title="Light mode">
            <Sun size={16} />
          </button>
          <button type="button" className={theme === "dark" ? "on" : ""} onClick={(e) => change("dark", e)} aria-pressed={theme === "dark"} title="Dark mode">
            <Moon size={16} />
          </button>
        </div>

        <button type="button" className="avatar-btn" onClick={() => onNavigate("profile")} title="My profile" aria-label="My profile">
          {initial || <User size={18} />}
        </button>
      </div>
    </header>
  );
}

export default Header;