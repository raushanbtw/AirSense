export default function AlertItem({ alert, onRead, onDismiss, onDelete }) {
  const catClass = "cat-" + alert.category.toLowerCase().replace(/\s+/g, "-");
  return (
    <div className={`alert-item ${catClass} ${alert.read ? "is-read" : "is-unread"}`}>
      <div className="alert-head">
        <strong>{alert.title}</strong>
        <span className="alert-time">{new Date(alert.createdAt).toLocaleString()}</span>
      </div>
      <p>{alert.message}</p>
      <div className="alert-meta">
        {alert.place && <span>{alert.place}</span>}
        <span>AQI {Math.round(alert.aqi)}</span>
        {alert.source === "test" && <span>Test</span>}
        {alert.pushSent && <span>Push sent</span>}
      </div>
      <div className="alert-actions">
        {onRead && !alert.read && <button className="btn-read" onClick={() => onRead(alert._id)}>Mark as read</button>}
        {onDismiss && <button className="btn-dismiss" onClick={() => onDismiss(alert._id)}>Dismiss</button>}
        {onDelete && <button className="btn-delete" onClick={() => onDelete(alert._id)}>Delete</button>}
      </div>
    </div>
  );
}
