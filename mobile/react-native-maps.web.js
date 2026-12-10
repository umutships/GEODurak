// Web replacement for react-native-maps, backed by Leaflet and OpenStreetMap tiles.
// Supports only what this app uses: initialRegion, onPress, Marker, Polyline.
import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';

const LEAFLET = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet';
const MapContext = createContext(null);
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
      script.onerror = () => { loading = null; reject(new Error('Map failed to load')); };
      document.head.appendChild(script);
    });
  }
  return loading;
}

export default function MapView({ style, initialRegion, onPress, children }) {
  const container = useRef(null);
  const press = useRef(onPress);
  const [map, setMap] = useState(null);
  press.current = onPress;

  useEffect(() => {
    let instance;
    let disposed = false;
    loadLeaflet().then((L) => {
      if (disposed || !container.current) return;
      const center = initialRegion || { latitude: 41.0369, longitude: 28.985 };
      instance = L.map(container.current).setView([center.latitude, center.longitude], 14);
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '© OpenStreetMap contributors' }).addTo(instance);
      instance.on('click', (e) => press.current?.({ nativeEvent: { coordinate: { latitude: e.latlng.lat, longitude: e.latlng.lng } } }));
      setMap(instance);
    }).catch((e) => console.log(e.message));
    return () => { disposed = true; instance?.remove(); };
  }, []);

  return (
    <View style={style}>
      <div ref={container} style={{ width: '100%', height: '100%', minHeight: 200 }} />
      <MapContext.Provider value={map}>{children}</MapContext.Provider>
    </View>
  );
}

export function Marker({ coordinate, title, pinColor }) {
  const map = useContext(MapContext);
  const marker = useRef(null);
  const { latitude, longitude } = coordinate;

  useEffect(() => {
    if (!map) return undefined;
    marker.current = window.L.circleMarker([latitude, longitude], { radius: 9, color: '#ffffff', weight: 2, fillColor: pinColor || '#14285A', fillOpacity: 1 }).addTo(map);
    if (title) {
      const label = document.createElement('span');
      label.textContent = title; // never interpret names as HTML
      marker.current.bindTooltip(label);
    }
    return () => { marker.current?.remove(); marker.current = null; };
  }, [map, title, pinColor]);

  useEffect(() => { marker.current?.setLatLng([latitude, longitude]); }, [latitude, longitude]);
  return null;
}

export function Polyline({ coordinates, strokeColor, dashed }) {
  const map = useContext(MapContext);
  const key = (coordinates || []).map((c) => `${c.latitude},${c.longitude}`).join(';');
  useEffect(() => {
    if (!map || !coordinates || coordinates.length < 2) return undefined;
    const line = window.L.polyline(coordinates.map((c) => [c.latitude, c.longitude]), { color: strokeColor || '#2E6BFF', weight: 4, dashArray: dashed ? '8 8' : null }).addTo(map);
    return () => { line.remove(); };
  }, [map, key, strokeColor, dashed]);
  return null;
}

export const Polygon = () => null;
