const KEY = "airsense_location";

export function saveLocation(loc) {
  try { localStorage.setItem(KEY, JSON.stringify(loc)); } catch {}
}

export function loadLocation() {
  try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; }
}
