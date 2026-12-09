import { useEffect, useState } from "react";
import { getSettings, saveSettings, sendTestAlert } from "../../services/alertApi";
import { enablePush, disablePush, getPushState } from "../../utils/push";
import "./alerts.css";

const PUSH_TEXT = {
  unsupported: "This browser does not support push notifications.",
  denied: "Notifications are blocked for this site. Allow them in your browser's site settings.",
  subscribed: "This browser will receive push notifications.",
  off: "This browser is not registered for push notifications.",
};

export default function SettingsPanel({ userId }) {
  const [form, setForm] = useState(null);
  const [pushState, setPushState] = useState("off");
  const [msg, setMsg] = useState(null); // { type: "ok" | "error", text }
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!userId) return;
    getSettings(userId).then(setForm).catch((e) => setMsg({ type: "error", text: e.message }));
    getPushState().then(setPushState);
  }, [userId]);

  if (!userId) return <div className="alerts-panel"><p>Please sign in to change your settings.</p></div>;
  if (!form) return <div className="alerts-panel">{msg ? <p className="panel-error">{msg.text}</p> : <p>Loading settings...</p>}</div>;

  const prefs = form.alertPreferences || {};
  const health = form.healthProfile || {};
  const setField = (key, value) => setForm((f) => ({ ...f, [key]: value }));
  const setPref = (key, value) => setForm((f) => ({ ...f, alertPreferences: { ...f.alertPreferences, [key]: value } }));
  const setHealth = (key, value) => setForm((f) => ({ ...f, healthProfile: { ...f.healthProfile, [key]: value } }));

  const run = async (fn, okText) => {
    setBusy(true);
    setMsg(null);
    try {
      const out = await fn();
      setMsg({ type: "ok", text: typeof okText === "function" ? okText(out) : okText });
    } catch (e) {
      setMsg({ type: "error", text: e.message });
    } finally {
      setBusy(false);
    }
  };

  const save = () =>
    run(async () => {
      const saved = await saveSettings(userId, {
        name: form.name, age: form.age, healthProfile: health, alertPreferences: prefs,
      });
      setForm(saved);
    }, "Settings saved.");

  const togglePush = () =>
    run(async () => {
      if (pushState === "subscribed") await disablePush(userId);
      else await enablePush(userId);
      setPushState(await getPushState());
    }, pushState === "subscribed" ? "Push turned off for this browser." : "Push turned on for this browser.");

  const testAlert = () =>
    run(() => sendTestAlert(userId), (out) =>
      out.push?.sent > 0
        ? "Test alert created and a push notification was sent."
        : `Test alert created. No push sent: ${out.push?.skipped || "unknown reason"}.`);

  return (
    <div className="alerts-panel">
      <h2>Settings</h2>
      {msg && <p className={msg.type === "ok" ? "panel-ok" : "panel-error"}>{msg.text}</p>}

      <section className="settings-block">
        <h3>Alerts</h3>
        <label className="check">
          <input type="checkbox" checked={prefs.enabled !== false} onChange={(e) => setPref("enabled", e.target.checked)} />
          Turn on air quality alerts
        </label>
        <label>
          Alert me when predicted AQI reaches: <strong>{prefs.aqiThreshold ?? 100}</strong>
          <input type="range" min="0" max="500" step="10" value={prefs.aqiThreshold ?? 100}
            onChange={(e) => setPref("aqiThreshold", Number(e.target.value))} />
        </label>
        <div className="presets">
          {[100, 150, 200, 300].map((n) => (
            <button key={n} type="button" onClick={() => setPref("aqiThreshold", n)}>{n}</button>
          ))}
        </div>
        <label className="check">
          <input type="checkbox" checked={prefs.pushEnabled !== false} onChange={(e) => setPref("pushEnabled", e.target.checked)} />
          Send push notifications (browser pop-ups)
        </label>
      </section>

      <section className="settings-block">
        <h3>Push notifications on this browser</h3>
        <p>{PUSH_TEXT[pushState]}</p>
        <button disabled={busy || pushState === "unsupported" || pushState === "denied"} onClick={togglePush}>
          {pushState === "subscribed" ? "Turn off for this browser" : "Turn on for this browser"}
        </button>
      </section>

      <section className="settings-block">
        <h3>Health profile</h3>
        <p>Your advice is adjusted to these.</p>
        <label className="check"><input type="checkbox" checked={!!health.asthma} onChange={(e) => setHealth("asthma", e.target.checked)} /> I have asthma</label>
        <label className="check"><input type="checkbox" checked={!!health.elderly} onChange={(e) => setHealth("elderly", e.target.checked)} /> Elderly (60+)</label>
        <label className="check"><input type="checkbox" checked={!!health.children} onChange={(e) => setHealth("children", e.target.checked)} /> Children in my household</label>
      </section>

      <section className="settings-block">
        <h3>Profile</h3>
        <label>Name <input value={form.name || ""} onChange={(e) => setField("name", e.target.value)} /></label>
        <label>Age <input type="number" min="1" max="120" value={form.age ?? ""} onChange={(e) => setField("age", e.target.value)} /></label>
      </section>

      <div className="settings-actions">
        <button disabled={busy} onClick={save}>Save settings</button>
        <button disabled={busy} onClick={testAlert}>Send test alert</button>
      </div>
    </div>
  );
}
