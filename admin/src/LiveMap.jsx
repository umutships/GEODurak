import { useEffect, useRef, useState } from 'react';

// Leaflet is loaded from a CDN at runtime, so the admin panel needs no extra npm dependency.
const LEAFLET = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet';
let loading = null;

function loadLeaflet() {
  if (window.L) return Promise.resolve(window.L);
  if (!loading) {
    loading = new Promise((resolve, reject) => {
      const css = document.createElement('link');
      css.rel = 'stylesheet';
      css.href = `${LEAFLET}.css`;
      document.head.appendChild(css);
      const script = document.createElement('script');
      script.src = `${LEAFLET}.js`;
      script.onload = () => resolve(window.L);
      script.onerror = () => { loading = null; reject(new Error('Harita yüklenemedi (internet bağlantısını kontrol edin).')); };
      document.head.appendChild(script);
    });
  }
  return loading;
}

const DRIVER_COLORS = { available: '#1b7f3b', busy: '#c62828', offline: '#8a93a8' };
const DRIVER_LABELS = { available: 'Müsait', busy: 'Meşgul', offline: 'Çevrimdışı' };
const TRIP_COLORS = { pending: '#b45309', assigned: '#b45309', accepted: '#1f4bb8', in_progress: '#14285a' };
const TRIP_LABELS = { pending: 'Bekliyor', assigned: 'Atandı', accepted: 'Kabul edildi', in_progress: 'Yolda' };
const OPEN = Object.keys(TRIP_COLORS);

const valid = (lat, lng) => typeof lat === 'number' && typeof lng === 'number' && Number.isFinite(lat) && Number.isFinite(lng);

// Tooltips are built from text nodes: driver and customer names are user supplied.
const tip = (lines) => {
  const box = document.createElement('div');
  lines.forEach((line, i) => {
    const row = document.createElement(i === 0 ? 'strong' : 'div');
    row.textContent = line;
    box.appendChild(row);
  });
  return box;
};

export default function LiveMap({ stations, drivers, trips, queues }) {
  const container = useRef(null);
  const mapRef = useRef(null);
  const layerRef = useRef(null);
  const fitted = useRef(false);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let disposed = false;
    loadLeaflet().then((L) => {
      if (disposed || !container.current) return;
      const map = L.map(container.current).setView([41.0369, 28.985], 12);
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '© OpenStreetMap contributors' }).addTo(map);
      layerRef.current = L.layerGroup().addTo(map);
      mapRef.current = map;
      setReady(true);
    }).catch((e) => setError(e.message));
    return () => { disposed = true; mapRef.current?.remove(); mapRef.current = null; layerRef.current = null; };
  }, []);

  const bounds = () => {
    const L = window.L;
    const points = [];
    stations.forEach((s) => valid(s.centerLat, s.centerLng) && points.push([s.centerLat, s.centerLng]));
    drivers.forEach((d) => valid(d.latitude, d.longitude) && points.push([d.latitude, d.longitude]));
    trips.filter((t) => OPEN.includes(t.status)).forEach((t) => {
      if (valid(t.pickupLatitude, t.pickupLongitude)) points.push([t.pickupLatitude, t.pickupLongitude]);
      if (valid(t.destinationLatitude, t.destinationLongitude)) points.push([t.destinationLatitude, t.destinationLongitude]);
    });
    return points.length ? L.latLngBounds(points) : null;
  };

  const fit = () => {
    const b = bounds();
    if (b && mapRef.current) mapRef.current.fitBounds(b, { padding: [40, 40], maxZoom: 15 });
  };

  useEffect(() => {
    if (!ready || !layerRef.current) return;
    const L = window.L;
    const group = layerRef.current;
    group.clearLayers();

    stations.forEach((s) => {
      if (!valid(s.centerLat, s.centerLng)) return;
      L.circle([s.centerLat, s.centerLng], { radius: s.radiusMeters || 100, color: '#14285a', weight: 2, fillColor: '#14285a', fillOpacity: 0.08 })
        .bindTooltip(tip([s.name, `Yarıçap: ${s.radiusMeters} m`, `Sırada: ${queues[s.id]?.length || 0}`]))
        .addTo(group);
    });

    trips.filter((t) => OPEN.includes(t.status)).forEach((t) => {
      const color = TRIP_COLORS[t.status];
      const hasPickup = valid(t.pickupLatitude, t.pickupLongitude);
      const hasDest = valid(t.destinationLatitude, t.destinationLongitude);
      if (hasPickup && hasDest) L.polyline([[t.pickupLatitude, t.pickupLongitude], [t.destinationLatitude, t.destinationLongitude]], { color, weight: 3, dashArray: '6 8' }).addTo(group);
      if (hasPickup) L.circleMarker([t.pickupLatitude, t.pickupLongitude], { radius: 6, color: '#fff', weight: 2, fillColor: color, fillOpacity: 1 })
        .bindTooltip(tip([`Yolcu: ${t.customerName || 'Yolcu'}`, `Durum: ${TRIP_LABELS[t.status]}`, t.pickupAddress || '']))
        .addTo(group);
      if (hasDest) L.circleMarker([t.destinationLatitude, t.destinationLongitude], { radius: 5, color, weight: 2, fillColor: '#fff', fillOpacity: 1 })
        .bindTooltip(tip(['Varış', t.destinationAddress || t.destination || '']))
        .addTo(group);
    });

    drivers.forEach((d) => {
      if (!valid(d.latitude, d.longitude)) return;
      const position = Object.values(queues).find((q) => q.includes(d.id));
      L.circleMarker([d.latitude, d.longitude], { radius: 9, color: '#fff', weight: 2, fillColor: DRIVER_COLORS[d.status] || '#8a93a8', fillOpacity: 1 })
        .bindTooltip(tip([d.name || 'Sürücü', `Plaka: ${d.licensePlate || '-'}`, `Durum: ${DRIVER_LABELS[d.status] || d.status}`, position ? `Sıra: ${position.indexOf(d.id) + 1}` : 'Sırada değil']))
        .addTo(group);
    });

    if (!fitted.current && bounds()) { fit(); fitted.current = true; }
  }, [ready, stations, drivers, trips, queues]);

  const located = drivers.filter((d) => valid(d.latitude, d.longitude)).length;
  const openTrips = trips.filter((t) => OPEN.includes(t.status)).length;

  return (
    <div className="table-container">
      <div className="table-header">
        <h2>🗺️ Canlı Harita</h2>
        <button className="btn btn-sm" onClick={fit}>Haritayı sığdır</button>
      </div>
      {error && <p style={{ padding: 16, color: 'var(--danger)' }}>{error}</p>}
      <div className="live-map" ref={container} />
      <div className="map-legend">
        {Object.keys(DRIVER_COLORS).map((k) => (
          <span key={k}><i style={{ background: DRIVER_COLORS[k] }} />{DRIVER_LABELS[k]} sürücü</span>
        ))}
        <span><i className="ring" />Durak sınırı</span>
        <span><i style={{ background: TRIP_COLORS.pending }} />Açık yolculuk (kesikli çizgi: alış → varış)</span>
        <span className="legend-note">{located} sürücü konumda · {openTrips} açık yolculuk</span>
      </div>
    </div>
  );
}
