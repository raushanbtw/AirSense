import { useCallback, useEffect, useState } from "react";
import { getAlerts, markRead, markAllRead, dismissAlert } from "../../services/alertApi";
import AlertItem from "./AlertItem";
import "./alerts.css";

export default function AlertsPanel({ userId }) {
  const [alerts, setAlerts] = useState([]);
  const [unread, setUnread] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    if (!userId) return;
    try {
      const data = await getAlerts(userId, { status: "active", limit: 50 });
      setAlerts(data.alerts);
      setUnread(data.unread);
      setError("");
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    load();
    const t = setInterval(load, 30000); // refresh every 30 seconds
    return () => clearInterval(t);
  }, [load]);

  const act = (fn) => async (...args) => {
    try { await fn(...args); await load(); } catch (e) { setError(e.message); }
  };

  if (!userId) return <div className="alerts-panel"><p>Please sign in to see your alerts.</p></div>;

  return (
    <div className="alerts-panel">
      <div className="panel-head">
        <h2>Alerts {unread > 0 && <span className="badge">{unread} new</span>}</h2>
        {unread > 0 && <button onClick={act(() => markAllRead(userId))}>Mark all as read</button>}
      </div>
      {error && <p className="panel-error">{error}</p>}
      {loading && <p>Loading alerts...</p>}
      {!loading && alerts.length === 0 && !error && (
        <p className="panel-empty">No active alerts. You will see a warning here when predicted air quality crosses your threshold.</p>
      )}
      {alerts.map((a) => (
        <AlertItem
          key={a._id}
          alert={a}
          onRead={act((id) => markRead(id, userId))}
          onDismiss={act((id) => dismissAlert(id, userId))}
        />
      ))}
    </div>
  );
}
