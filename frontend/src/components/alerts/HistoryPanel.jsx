import { useCallback, useEffect, useState } from "react";
import { getAlerts, deleteAlert, clearHistory } from "../../services/alertApi";
import AlertItem from "./AlertItem";
import "./alerts.css";

const CATEGORIES = ["Good", "Satisfactory", "Moderate", "Poor", "Very Poor", "Severe"];

export default function HistoryPanel({ userId }) {
  const [data, setData] = useState({ alerts: [], total: 0, page: 1, pages: 1 });
  const [category, setCategory] = useState("");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    if (!userId) return;
    try {
      setData(await getAlerts(userId, { status: "history", category, page, limit: 10 }));
      setError("");
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [userId, category, page]);

  useEffect(() => { load(); }, [load]);

  const remove = async (id) => {
    try { await deleteAlert(id, userId); await load(); } catch (e) { setError(e.message); }
  };

  const clearAll = async () => {
    if (!window.confirm("Delete your entire alert history? This cannot be undone.")) return;
    try { await clearHistory(userId); setPage(1); await load(); } catch (e) { setError(e.message); }
  };

  if (!userId) return <div className="alerts-panel"><p>Please sign in to see your history.</p></div>;

  return (
    <div className="alerts-panel">
      <div className="panel-head">
        <h2>Alert history <span className="badge">{data.total}</span></h2>
        <div className="panel-tools">
          <select value={category} onChange={(e) => { setCategory(e.target.value); setPage(1); }}>
            <option value="">All categories</option>
            {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          {data.total > 0 && <button onClick={clearAll}>Clear history</button>}
        </div>
      </div>
      {error && <p className="panel-error">{error}</p>}
      {loading && <p>Loading history...</p>}
      {!loading && data.alerts.length === 0 && !error && <p className="panel-empty">No alerts in your history yet.</p>}
      {data.alerts.map((a) => <AlertItem key={a._id} alert={a} onDelete={remove} />)}
      {data.pages > 1 && (
        <div className="pager">
          <button disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
          <span>Page {data.page} of {data.pages}</span>
          <button disabled={page >= data.pages} onClick={() => setPage(page + 1)}>Next</button>
        </div>
      )}
    </div>
  );
}
