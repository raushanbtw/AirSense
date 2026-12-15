import { useState } from "react";
import Header from "./components/Header";
import Sidebar from "./components/Sidebar";
import BottomNav from "./components/BottomNav";
import Dashboard from "./pages/Dashboard";
import Profile from "./pages/Profile";
import RoutesPage from "./pages/RoutesPage";
import History from "./pages/History";
import AlertsPanel from "./components/alerts/AlertsPanel";
import SettingsPanel from "./components/alerts/SettingsPanel";
import useUnreadCount from "./components/alerts/useUnreadCount";
import useUserProfile from "./hooks/useUserProfile";
import useTheme from "./hooks/useTheme";
import useIsMobile from "./hooks/useIsMobile";

const SIDEBAR_KEY = "airsense_sidebar";

function readCollapsed() {
  try {
    return localStorage.getItem(SIDEBAR_KEY) === "collapsed";
  } catch {
    return false;
  }
}

function App() {
  const [page, setPage] = useState("dashboard");
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const profile = useUserProfile();
  const isMobile = useIsMobile();
  const activePage = isMobile && page === "settings" ? "profile" : page;
  const unread = useUnreadCount(profile.user?._id);
  const { theme, setTheme } = useTheme();

  const toggleSidebar = () => {
    const next = !collapsed;
    setCollapsed(next);
    try {
      localStorage.setItem(SIDEBAR_KEY, next ? "collapsed" : "open");
    } catch {
      // the choice just won't survive a reload
    }
  };

  return (
    <div className="app">
      <Sidebar
        page={page}
        onNavigate={setPage}
        collapsed={collapsed}
        onToggle={toggleSidebar}
        unread={unread}
        user={profile.user}
        onSignOut={profile.forget}
      />

      <div className="main">
        <Header
          userName={profile.user?.name}
          theme={theme}
          onTheme={setTheme}
          onNavigate={setPage}
        />

        <div className="content">
          <div hidden={activePage !== "dashboard"}>
            <Dashboard user={profile.user} onNavigate={setPage} />
          </div>
          <div hidden={activePage !== "profile"}>
            <Profile profile={profile} />
            {isMobile && (
              <SettingsPanel userId={profile.user?._id} onSignOut={profile.forget} />
            )}
          </div>
          {activePage === "routes" && <RoutesPage />}
          {activePage === "alerts" && <AlertsPanel userId={profile.user?._id} />}
          {activePage === "history" && <History />}
          {activePage === "settings" && !isMobile && (
            <SettingsPanel userId={profile.user?._id} onSignOut={profile.forget} />
          )}
        </div>
      </div>

      <BottomNav page={page} onNavigate={setPage} unread={unread} />
    </div>
  );
}

export default App;