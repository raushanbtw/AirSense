import { Moon, Sun, User } from "lucide-react";
import Logo from "./Logo";
import { switchTheme } from "../utils/themeTransition";

function Header({ status, userName, theme, onTheme }) {
  const name = userName || "Guest";

  const change = (next, e) => {
    if (next === theme) return; // already on this theme
    switchTheme(() => onTheme(next), e);
  };

  return (
    <header className="topbar">
      <Logo className="topbar-logo" />

      <div className="topbar-right">
        <div className="theme-toggle" role="group" aria-label="Colour theme">
          <button
            type="button"
            className={theme === "light" ? "on" : ""}
            onClick={(e) => change("light", e)}
            aria-pressed={theme === "light"}
            title="Light mode"
          >
            <Sun size={16} />
          </button>
          <button
            type="button"
            className={theme === "dark" ? "on" : ""}
            onClick={(e) => change("dark", e)}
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