import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet, View, Text, TextInput, TouchableOpacity, Modal, SafeAreaView, ScrollView, ActivityIndicator, StatusBar } from 'react-native';
import * as Location from 'expo-location';
import MapView, { Marker, Polyline } from 'react-native-maps';
import API_URL from '../config';
import { authFetch } from '../src/services/session';
import { showAlert, confirmAction } from '../src/services/alert';
import { useTheme } from '../src/theme';
import { etaMinutes } from '../src/geo';
import { DEMO_MODE, DEMO_POS } from '../src/demo';

const ACTIVE = ['pending', 'assigned', 'accepted', 'in_progress'];
const STATUS_LABELS = {
  pending: 'Sürücü aranıyor',
  assigned: 'Sürücünün onayı bekleniyor',
  accepted: 'Sürücü bulundu',
  in_progress: 'Yolculuk sürüyor',
  completed: 'Yolculuk tamamlandı',
  cancelled: 'İptal edildi',
};
const EMPTY = { latitude: '', longitude: '', address: '' };
const DEFAULT_CENTER = { latitude: 41.0369, longitude: 28.985 };

const toNumber = (text) => (String(text).trim() === '' ? NaN : Number(String(text).replace(',', '.')));
const asPoint = (point) => ({ latitude: toNumber(point.latitude), longitude: toNumber(point.longitude) });
const hasPoint = (point) => !Number.isNaN(toNumber(point.latitude)) && !Number.isNaN(toNumber(point.longitude));

export default function PassengerScreen({ onLogout }) {
  const { mode, colors, toggle } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  const [pickup, setPickup] = useState(EMPTY);
  const [destination, setDestination] = useState(EMPTY);
  const [selecting, setSelecting] = useState(null); // 'pickup' | 'destination' while picking on the map
  const [picker, setPicker] = useState(null); // 'pickup' | 'destination' while the search screen is open
  const [query, setQuery] = useState('');
  const [places, setPlaces] = useState([]);
  const [searching, setSearching] = useState(false);
  const [stations, setStations] = useState([]);
  const [trips, setTrips] = useState([]);
  const [taxis, setTaxis] = useState([]);
  const [sending, setSending] = useState(false);
  const [offline, setOffline] = useState(false);
  const [locating, setLocating] = useState(false);

  const loadTrips = useCallback(async () => {
    try {
      const res = await authFetch('/passenger/trips');
      if (res.ok) setTrips(await res.json());
      setOffline(!res.ok);
    } catch (e) {
      setOffline(true);
    }
  }, []);

  useEffect(() => {
    fetch(`${API_URL}/stations`)
      .then(res => res.json())
      .then(data => Array.isArray(data) && setStations(data))
      .catch(e => console.log('Station fetch error', e));
    loadTrips();
    // The backend sends no socket events to passengers, so poll.
    const timer = setInterval(loadTrips, 4000);
    return () => clearInterval(timer);
  }, [loadTrips]);

  const active = trips.find(t => ACTIVE.includes(t.status));
  const center = hasPoint(pickup) ? asPoint(pickup) : DEFAULT_CENTER;

  // Anonymous nearby taxis, refreshed while the passenger is choosing a ride.
  useEffect(() => {
    if (active) { setTaxis([]); return undefined; }
    let cancelled = false;
    const load = async () => {
      try {
        const res = await authFetch(`/passenger/trips/nearby-drivers?lat=${center.latitude}&lng=${center.longitude}`);
        if (res.ok && !cancelled) setTaxis(await res.json());
      } catch (e) {
        // Taxis on the map are optional; ignore failures.
      }
    };
    load();
    const timer = setInterval(load, 8000);
    return () => { cancelled = true; clearInterval(timer); };
  }, [!!active, center.latitude, center.longitude]);

  // Recently used places come from the passenger's own trips, so nothing extra is stored.
  const recent = useMemo(() => {
    const seen = new Set();
    const list = [];
    trips.forEach((t) => {
      const key = `${t.destinationLatitude},${t.destinationLongitude}`;
      if (!t.destinationAddress || seen.has(key)) return;
      seen.add(key);
      list.push({ address: t.destinationAddress, latitude: t.destinationLatitude, longitude: t.destinationLongitude });
    });
    return list.slice(0, 4);
  }, [trips]);

  // Replace the coordinate label with a street address, unless the user changed it meanwhile.
  const describePoint = async (point, setPoint) => {
    try {
      const res = await authFetch(`/geocode/reverse?lat=${point.latitude}&lng=${point.longitude}`);
      if (!res.ok) return;
      const { place } = await res.json();
      if (place) setPoint(current => (current.address === point.address && current.latitude === point.latitude ? { ...current, address: place.address } : current));
    } catch (e) {
      console.log('Reverse geocode error', e);
    }
  };

  const setFromCoords = (key, latitude, longitude) => {
    const point = { latitude: latitude.toFixed(6), longitude: longitude.toFixed(6), address: `${latitude.toFixed(5)}, ${longitude.toFixed(5)}` };
    const setPoint = key === 'pickup' ? setPickup : setDestination;
    setPoint(point);
    describePoint(point, setPoint);
  };

  const selectOnMap = (event) => {
    if (!selecting) return;
    const { latitude, longitude } = event.nativeEvent.coordinate;
    setFromCoords(selecting, latitude, longitude);
    setSelecting(null);
  };

  const useMyLocation = async () => {
    setLocating(true);
    try {
      let coords = DEMO_POS;
      if (!DEMO_MODE) {
        const { status } = await Location.requestForegroundPermissionsAsync();
        if (status !== 'granted') throw new Error('Konum izni verilmedi. Haritadan veya adresle seçebilirsiniz.');
        coords = (await Location.getCurrentPositionAsync({})).coords;
      }
      setFromCoords('pickup', coords.latitude, coords.longitude);
      setPicker(null);
    } catch (e) {
      showAlert('Konum', e.message || 'Konum alınamadı.');
    } finally {
      setLocating(false);
    }
  };

  const openPicker = (key) => {
    setQuery('');
    setPlaces([]);
    setPicker(key);
  };

  // Runs only on an explicit press: the geocoder forbids search-as-you-type.
  const searchAddress = async () => {
    if (query.trim().length < 3) return showAlert('Adres Arama', 'En az 3 karakter yazın.');
    setSearching(true);
    try {
      const res = await authFetch(`/geocode/search?q=${encodeURIComponent(query.trim())}`);
      if (!res.ok) throw new Error('Adres araması şu an yapılamıyor.');
      const found = await res.json();
      if (!found.length) showAlert('Adres Arama', 'Sonuç bulunamadı.');
      setPlaces(found);
    } catch (e) {
      showAlert('Adres Arama', e.message);
    } finally {
      setSearching(false);
    }
  };

  const choosePlace = (place) => {
    const point = { address: place.address, latitude: Number(place.latitude).toFixed(6), longitude: Number(place.longitude).toFixed(6) };
    (picker === 'pickup' ? setPickup : setDestination)(point);
    setPicker(null);
  };

  const pickOnMap = () => {
    setSelecting(picker);
    setPicker(null);
  };

  const requestTaxi = async () => {
    const body = {
      pickupLatitude: toNumber(pickup.latitude),
      pickupLongitude: toNumber(pickup.longitude),
      destinationLatitude: toNumber(destination.latitude),
      destinationLongitude: toNumber(destination.longitude),
      pickupAddress: pickup.address.trim(),
      destinationAddress: destination.address.trim(),
    };
    if (Object.values(body).some(v => v === '' || Number.isNaN(v))) {
      return showAlert('Eksik Bilgi', 'Başlangıç ve varış noktasını seçin.');
    }
    setSending(true);
    try {
      const res = await authFetch('/passenger/trips', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Talep oluşturulamadı');
      setPickup(EMPTY);
      setDestination(EMPTY);
      setSelecting(null);
    } catch (e) {
      showAlert('Talep Başarısız', e.message);
    } finally {
      setSending(false);
      loadTrips();
    }
  };

  const cancelTrip = (id) => confirmAction('Talebi iptal et', 'Taksi talebiniz iptal edilsin mi?', async () => {
    try {
      const res = await authFetch(`/passenger/trips/${id}/cancel`, { method: 'POST' });
      if (!res.ok) showAlert('İptal Edilemedi', (await res.json()).message || 'Talep iptal edilemedi');
    } catch (e) {
      showAlert('İptal Edilemedi', e.message);
    }
    loadTrips();
  });

  const marker = (point, title, color) => (hasPoint(point)
    ? <Marker coordinate={asPoint(point)} title={title} pinColor={color} />
    : null);

  const driverPos = active?.driver?.latitude != null ? { latitude: active.driver.latitude, longitude: active.driver.longitude } : null;
  const pickupPos = active ? { latitude: active.pickupLatitude, longitude: active.pickupLongitude } : null;
  const destPos = active ? { latitude: active.destinationLatitude, longitude: active.destinationLongitude } : null;
  const eta = active && driverPos ? etaMinutes(driverPos, active.status === 'in_progress' ? destPos : pickupPos) : null;

  const renderSteps = () => {
    const waiting = active.status === 'assigned';
    const steps = [
      { label: 'Konumunuz alındı', done: true },
      { label: 'Uygun duraklar değerlendiriliyor', done: true },
      { label: waiting ? 'Sürücünün onayı bekleniyor' : 'Müsait sürücü aranıyor', done: false },
    ];
    return steps.map((s) => (
      <View key={s.label} style={styles.step}>
        {s.done ? <Text style={styles.stepDone}>✓</Text> : <ActivityIndicator size="small" color={colors.accent} />}
        <Text style={styles.stepText}>{s.label}</Text>
      </View>
    ));
  };

  const renderActive = () => {
    const found = active.status === 'accepted' || active.status === 'in_progress';
    return (
      <View>
        <Text style={styles.title}>{found ? (active.status === 'in_progress' ? 'Yolculuk sürüyor' : '✓ Sürücü bulundu!') : 'Sürücü aranıyor…'}</Text>
        {found && active.driver ? (
          <View style={styles.driverRow}>
            <View style={styles.avatar}><Text style={styles.avatarText}>{(active.driver.name || '?').trim().charAt(0).toUpperCase()}</Text></View>
            <View style={{ flex: 1 }}>
              <Text style={styles.strong}>{active.driver.name}</Text>
              <Text style={styles.sub}>{active.status === 'in_progress' ? 'Yolculuğunuz devam ediyor' : 'Sürücünüz konumunuza geliyor'}</Text>
            </View>
            <View style={styles.plate}><Text style={styles.plateText}>{active.driver.licensePlate}</Text></View>
          </View>
        ) : renderSteps()}
        {found && (
          <View style={styles.etaRow}>
            <Text style={styles.sub}>{active.status === 'in_progress' ? 'Tahmini varış süresi' : 'Taksinin tahmini gelişi'}</Text>
            <Text style={styles.eta}>{eta ? `~${eta} dk` : '—'}</Text>
          </View>
        )}
        <Text style={styles.sub}>Nereden: {active.pickupAddress}</Text>
        <Text style={[styles.sub, { marginBottom: 12 }]}>Nereye: {active.destinationAddress}</Text>
        {active.status !== 'in_progress' && (
          <TouchableOpacity style={styles.cancelBtn} onPress={() => cancelTrip(active.id)}>
            <Text style={styles.cancelText}>✕ İptal Et</Text>
          </TouchableOpacity>
        )}
        {found && <Text style={styles.hint}>Süre, düz mesafe ve ortalama şehir hızıyla yapılan bir tahmindir.</Text>}
      </View>
    );
  };

  const renderRequest = () => (
    <View>
      <TouchableOpacity style={styles.field} onPress={() => openPicker('pickup')}>
        <Text style={styles.fieldIcon}>📍</Text>
        <View style={{ flex: 1 }}>
          <Text style={styles.fieldLabel}>Nereden alınacaksınız?</Text>
          <Text style={[styles.fieldValue, !pickup.address && styles.placeholder]} numberOfLines={1}>{pickup.address || 'Konum seçin'}</Text>
        </View>
      </TouchableOpacity>
      <TouchableOpacity style={styles.field} onPress={() => openPicker('destination')}>
        <Text style={styles.fieldIcon}>🏁</Text>
        <View style={{ flex: 1 }}>
          <Text style={styles.fieldLabel}>Nereye gitmek istiyorsunuz?</Text>
          <Text style={[styles.fieldValue, !destination.address && styles.placeholder]} numberOfLines={1}>{destination.address || 'Varış noktası seçin'}</Text>
        </View>
      </TouchableOpacity>
      <TouchableOpacity style={[styles.btn, sending && { opacity: 0.6 }]} onPress={requestTaxi} disabled={sending}>
        {sending ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.btnText}>🚕 Taksi Çağır</Text>}
      </TouchableOpacity>
      <Text style={styles.hint}>⚡ En uygun durak otomatik seçilecek · {taxis.length ? `${taxis.length} müsait taksi yakında` : 'Yakında müsait taksi görünmüyor'}</Text>
      <Text style={styles.hint}>Adres verisi © OpenStreetMap katkıcıları</Text>
    </View>
  );

  const history = trips.filter(t => !ACTIVE.includes(t.status)).slice(0, 5);

  return (
    <View style={styles.container}>
      <StatusBar barStyle={colors.statusBar} backgroundColor="transparent" translucent />
      <MapView
        key={active ? `trip-${active.id}` : 'free'}
        style={StyleSheet.absoluteFill}
        onPress={selectOnMap}
        initialRegion={{ latitude: (pickupPos || center).latitude, longitude: (pickupPos || center).longitude, latitudeDelta: 0.03, longitudeDelta: 0.03 }}
      >
        {!active && stations.map(s => <Marker key={s.id} coordinate={{ latitude: s.latitude, longitude: s.longitude }} title={s.name} pinColor="#2E6BFF" />)}
        {!active && taxis.map((t, i) => <Marker key={`taxi-${i}`} coordinate={t} title="Müsait taksi" pinColor="orange" />)}
        {!active && marker(pickup, 'Başlangıç', 'green')}
        {!active && marker(destination, 'Varış', 'red')}
        {active && <Marker coordinate={pickupPos} title="Başlangıç" pinColor="green" />}
        {active && <Marker coordinate={destPos} title="Varış" pinColor="red" />}
        {active && driverPos && <Marker coordinate={driverPos} title={`Taksi ${active.driver.licensePlate}`} pinColor="orange" />}
        {active && driverPos && <Polyline coordinates={[driverPos, active.status === 'in_progress' ? destPos : pickupPos]} strokeColor={colors.accent} dashed />}
      </MapView>

      <SafeAreaView pointerEvents="box-none" style={styles.top}>
        <View style={styles.topBar}>
          <Text style={styles.brand}>🚕 GeoDurak</Text>
          <View style={styles.topActions}>
            <TouchableOpacity style={styles.chip} onPress={toggle}><Text style={styles.chipText}>{mode === 'dark' ? '☀️ Açık' : '🌙 Koyu'}</Text></TouchableOpacity>
            <TouchableOpacity style={styles.chip} onPress={onLogout}><Text style={[styles.chipText, { color: colors.danger }]}>Çıkış</Text></TouchableOpacity>
          </View>
        </View>
        {offline && <Text style={styles.warn}>Sunucuya ulaşılamıyor.</Text>}
        {selecting && (
          <View style={styles.banner}>
            <Text style={styles.bannerText}>{selecting === 'pickup' ? 'Alınacağınız yere' : 'Gideceğiniz yere'} haritadan dokunun</Text>
            <TouchableOpacity onPress={() => setSelecting(null)}><Text style={styles.link}>Vazgeç</Text></TouchableOpacity>
          </View>
        )}
      </SafeAreaView>

      {!selecting && (
        <View style={styles.sheet}>
          <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            {active ? renderActive() : renderRequest()}
            {!active && history.length > 0 && (
              <View style={{ marginTop: 14 }}>
                <Text style={styles.section}>Geçmiş yolculuklar</Text>
                {history.map(t => (
                  <View key={t.id} style={styles.historyItem}>
                    <Text style={styles.strong}>{STATUS_LABELS[t.status] || t.status}</Text>
                    <Text style={styles.sub} numberOfLines={2}>{t.pickupAddress} → {t.destinationAddress}</Text>
                    {t.driver && <Text style={styles.sub}>{t.driver.name} ({t.driver.licensePlate})</Text>}
                  </View>
                ))}
              </View>
            )}
          </ScrollView>
        </View>
      )}

      <Modal visible={!!picker} animationType="slide" onRequestClose={() => setPicker(null)}>
        <SafeAreaView style={styles.modal}>
          <View style={styles.modalHeader}>
            <TouchableOpacity onPress={() => setPicker(null)}><Text style={styles.back}>←</Text></TouchableOpacity>
            <Text style={styles.modalTitle}>{picker === 'pickup' ? 'Alınış Noktası' : 'Varış Noktası'}</Text>
          </View>
          <View style={styles.searchRow}>
            <TextInput
              style={[styles.input, { flex: 1 }]}
              placeholder="Adres veya konum arayın"
              placeholderTextColor={colors.sub}
              maxLength={255}
              value={query}
              onChangeText={setQuery}
              onSubmitEditing={searchAddress}
              returnKeyType="search"
            />
            <TouchableOpacity style={styles.searchBtn} onPress={searchAddress} disabled={searching}>
              {searching ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.btnText}>Ara</Text>}
            </TouchableOpacity>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled">
            {picker === 'pickup' && (
              <TouchableOpacity style={styles.option} onPress={useMyLocation} disabled={locating}>
                <Text style={styles.optionIcon}>🎯</Text>
                <Text style={styles.optionText}>{locating ? 'Konum alınıyor…' : (DEMO_MODE ? 'Mevcut konum (demo: Taksim)' : 'Mevcut konumum')}</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity style={styles.option} onPress={pickOnMap}>
              <Text style={styles.optionIcon}>🗺️</Text>
              <Text style={styles.optionText}>Haritadan konum seç</Text>
              <Text style={styles.sub}>›</Text>
            </TouchableOpacity>
            {places.length > 0 && <Text style={styles.section}>Sonuçlar</Text>}
            {places.map((p, i) => (
              <TouchableOpacity key={`r-${i}`} style={styles.option} onPress={() => choosePlace(p)}>
                <Text style={styles.optionIcon}>📌</Text>
                <Text style={styles.optionText}>{p.address}</Text>
              </TouchableOpacity>
            ))}
            {recent.length > 0 && <Text style={styles.section}>Son kullanılanlar</Text>}
            {recent.map((p, i) => (
              <TouchableOpacity key={`h-${i}`} style={styles.option} onPress={() => choosePlace(p)}>
                <Text style={styles.optionIcon}>🕘</Text>
                <Text style={styles.optionText}>{p.address}</Text>
              </TouchableOpacity>
            ))}
            <Text style={[styles.hint, { padding: 16 }]}>Adres verisi © OpenStreetMap katkıcıları</Text>
          </ScrollView>
        </SafeAreaView>
      </Modal>
    </View>
  );
}

const makeStyles = (c) => StyleSheet.create({
  container: { flex: 1, backgroundColor: c.bg },
  top: { position: 'absolute', top: 0, left: 0, right: 0, paddingTop: StatusBar.currentHeight || 0 },
  topBar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', margin: 12, padding: 10, paddingHorizontal: 14, borderRadius: 14, backgroundColor: c.card, borderWidth: 1, borderColor: c.border },
  brand: { color: c.text, fontSize: 18, fontWeight: 'bold' },
  topActions: { flexDirection: 'row', gap: 8 },
  chip: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 16, backgroundColor: c.input, borderWidth: 1, borderColor: c.border },
  chipText: { color: c.text, fontWeight: '600', fontSize: 13 },
  warn: { color: c.danger, textAlign: 'center', padding: 6, marginHorizontal: 12, borderRadius: 10, backgroundColor: c.card },
  banner: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginHorizontal: 12, padding: 12, borderRadius: 12, backgroundColor: c.primary },
  bannerText: { color: c.onPrimary, fontWeight: '600', flex: 1 },
  link: { color: '#FFB4AB', fontWeight: 'bold', marginLeft: 12 },
  sheet: { position: 'absolute', left: 0, right: 0, bottom: 0, maxHeight: '62%', backgroundColor: c.card, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 16, paddingBottom: 24, borderWidth: 1, borderColor: c.border },
  title: { color: c.text, fontSize: 20, fontWeight: 'bold', marginBottom: 12 },
  strong: { color: c.text, fontWeight: '700', fontSize: 15 },
  sub: { color: c.sub, fontSize: 13, marginBottom: 4 },
  hint: { color: c.sub, fontSize: 12, marginTop: 8 },
  section: { color: c.sub, fontSize: 12, fontWeight: '700', textTransform: 'uppercase', marginTop: 12, marginBottom: 6, paddingHorizontal: 4 },
  field: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 12, backgroundColor: c.input, borderWidth: 1, borderColor: c.border, marginBottom: 10 },
  fieldIcon: { fontSize: 20 },
  fieldLabel: { color: c.sub, fontSize: 12 },
  fieldValue: { color: c.text, fontSize: 15, fontWeight: '600' },
  placeholder: { color: c.sub, fontWeight: '400' },
  btn: { backgroundColor: c.primary, padding: 16, borderRadius: 12, alignItems: 'center', marginTop: 4 },
  btnText: { color: c.onPrimary, fontWeight: 'bold', fontSize: 16 },
  cancelBtn: { padding: 14, borderRadius: 12, borderWidth: 1, borderColor: c.danger, alignItems: 'center' },
  cancelText: { color: c.danger, fontWeight: 'bold' },
  step: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 },
  stepDone: { color: c.success, fontWeight: 'bold', width: 20, textAlign: 'center' },
  stepText: { color: c.text, fontSize: 15 },
  driverRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 12 },
  avatar: { width: 44, height: 44, borderRadius: 22, backgroundColor: c.primary, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: c.onPrimary, fontWeight: 'bold', fontSize: 18 },
  plate: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, borderWidth: 1, borderColor: c.border, backgroundColor: c.input },
  plateText: { color: c.text, fontWeight: 'bold' },
  etaRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 12, borderRadius: 12, backgroundColor: c.input, marginBottom: 10 },
  eta: { color: c.accent, fontSize: 20, fontWeight: 'bold' },
  historyItem: { paddingVertical: 8, borderTopWidth: 1, borderColor: c.border },
  modal: { flex: 1, backgroundColor: c.bg, paddingTop: StatusBar.currentHeight || 0 },
  modalHeader: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16 },
  back: { color: c.text, fontSize: 26 },
  modalTitle: { color: c.text, fontSize: 18, fontWeight: 'bold' },
  searchRow: { flexDirection: 'row', gap: 8, paddingHorizontal: 16, marginBottom: 8 },
  input: { backgroundColor: c.input, color: c.text, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: c.border },
  searchBtn: { backgroundColor: c.primary, paddingHorizontal: 18, borderRadius: 12, justifyContent: 'center' },
  option: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, paddingHorizontal: 16, borderBottomWidth: 1, borderColor: c.border },
  optionIcon: { fontSize: 18 },
  optionText: { color: c.text, fontSize: 15, flex: 1 },
});
