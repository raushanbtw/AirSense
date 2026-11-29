import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { aqiCategory } from "../utils/aqiColors";

export default function RouteMap({ routes = [], selected = null, source = null, dest = null, height = 420 }) {
  const el = useRef(null);
  const map = useRef(null);
  const layer = useRef(null);

  useEffect(() => {
    map.current = L.map(el.current).setView([22.5, 79], 5);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "© OpenStreetMap contributors",
      maxZoom: 18,
    }).addTo(map.current);
    layer.current = L.layerGroup().addTo(map.current);
    setTimeout(() => map.current && map.current.invalidateSize(), 0);
    return () => {
      map.current.remove();
      map.current = null;
    };
  }, []);

  useEffect(() => {
    if (!map.current) return;
    layer.current.clearLayers();
    const bounds = [];
    const ordered = [...routes].sort((a, b) => (a.route_id === selected) - (b.route_id === selected));
    ordered.forEach((rt) => {
      const isSel = rt.route_id === selected;
      const first = rt.path[0];
      const last = rt.path[rt.path.length - 1];
      const pts = [
        ...(source ? [[source.lat, source.lon, first[2]]] : []),
        ...rt.path,
        ...(dest ? [[dest.lat, dest.lon, last[2]]] : []),
      ];
      for (let k = 0; k < pts.length - 1; k += 1) {
        L.polyline(
          [
            [pts[k][0], pts[k][1]],
            [pts[k + 1][0], pts[k + 1][1]],
          ],
          { color: aqiCategory(pts[k + 1][2]).color, weight: isSel ? 7 : 3, opacity: isSel ? 0.95 : 0.4 }
        ).addTo(layer.current);
      }
      pts.forEach((p) => bounds.push([p[0], p[1]]));
    });
    if (source) {
      L.circleMarker([source.lat, source.lon], { radius: 8, color: "#1d4ed8", fillColor: "#3b82f6", fillOpacity: 1 })
        .bindTooltip("Start")
        .addTo(layer.current);
      bounds.push([source.lat, source.lon]);
    }
    if (dest) {
      L.circleMarker([dest.lat, dest.lon], { radius: 8, color: "#111827", fillColor: "#f9fafb", fillOpacity: 1 })
        .bindTooltip("Destination")
        .addTo(layer.current);
      bounds.push([dest.lat, dest.lon]);
    }
    if (bounds.length >= 2) map.current.fitBounds(bounds, { padding: [24, 24] });
    else if (bounds.length === 1) map.current.setView(bounds[0], 11);
  }, [routes, selected, source, dest]);

  return <div ref={el} style={{ height, width: "100%", borderRadius: 8, margin: "8px 0" }} />;
}
