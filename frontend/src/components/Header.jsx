import { Moon, Sun, User } from "lucide-react";
import Logo from "./Logo";

function Header({ status, userName, theme, onTheme }) {
  const name = userName || "Guest";

  return (
    <header className="topbar">
      <Logo className="topbar-logo" />

      <div className="topbar-right">
        <div className="theme-toggle" role="group" aria-label="Colour theme">
          <button
            type="button"
            className={theme === "light" ? "on" : ""}
            onClick={() => onTheme("light")}
            aria-pressed={theme === "light"}
            title="Light mode"
          >
            <Sun size={16} />
          </button>
          <button
            type="button"
            className={theme === "dark" ? "on" : ""}
            onClick={() => onTheme("dark")}
            aria-pressed={theme === "dark"}
            title="Dark mode"
          >
            <Moon size={16} />
          </button>
        </div>

        <span className="chip" title={name}>
          <User size={14} className="chip-icon" />
          <span className="avatar">{name.charAt(0).toUpperCase()}</span>
          <span className="chip-name">{name}</span>
        </span>
      </div>
    </header>
  );
}

export default Header;