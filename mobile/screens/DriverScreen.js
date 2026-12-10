import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View, TouchableOpacity, Alert, Platform, SafeAreaView, ScrollView, StatusBar, Modal, ActivityIndicator } from 'react-native';
import { showAlert } from '../src/services/alert';
import * as Location from 'expo-location';
import { authFetch, createSocket } from '../src/services/session';
import MapView, { Marker } from 'react-native-maps';
import API_URL from '../config';
import { DEMO_MODE, DEMO_POS } from '../src/demo';

const STATUS_COLORS = { available: '#4CAF50', busy: '#F44336', offline: '#9E9E9E' };
const STATUS_LABELS = { available: 'Müsait', busy: 'Meşgul', offline: 'Çevrimdışı' };


export default function DriverScreen({ onLogout, userId }) {
  const [location, setLocation] = useState(null);
  const [isInside, setIsInside] = useState(false);
  const [queuePosition, setQueuePosition] = useState(null);
  const [queueTotal, setQueueTotal] = useState(0);
  const [socket, setSocket] = useState(null);
  const [driverStatus, setDriverStatus] = useState('available');
  const [allDrivers, setAllDrivers] = useState([]);
  const [queue, setQueue] = useState([]);
  const [activeTrip, setActiveTrip] = useState(null);
  const [tripModal, setTripModal] = useState(false);
  const [pendingTrip, setPendingTrip] = useState(null);
  const [notifications, setNotifications] = useState([]);
  const [demoOn, setDemoOn] = useState(false);
  const demoRef = useRef(false);

  // Tabs: 'dashboard' | 'queue' | 'map' | 'notifications'
  const [activeTab, setActiveTab] = useState('dashboard');
  const [stations, setStations] = useState([]);

  useEffect(() => {
    fetch(`${API_URL}/stations/istanbul`)
      .then(res => res.json())
      .then(data => setStations(data))
      .catch(e => console.log('Hata', e));

    const newSocket = createSocket();
    setSocket(newSocket);

    newSocket.on('connect', () => {
      console.log('Driver Connected');
      // The server re-sends any open offer or trip after register.
      setPendingTrip(null);
      setActiveTrip(null);
      setTripModal(false);
      newSocket.emit('register', { driverId: userId });
    });

    newSocket.on('locationUpdated', (data) => {
      setIsInside(data.isInsideGeofence);
      if (data.status) setDriverStatus(data.status);
    });

    newSocket.on('stateUpdate', (data) => {
      setAllDrivers(data.drivers || []);
      setQueue(data.queue || []);
      const pos = data.queue?.indexOf(userId);
      if (pos > -1) {
        setQueuePosition(pos + 1);
        setQueueTotal(data.queue.length);
      } else {
        setQueuePosition(null);
      }
    });

    newSocket.on('statusChanged', (data) => {
      setDriverStatus(data.status);
    });

    // Dispatch skips drivers without a live heartbeat (60 s TTL on the server).
    const sendHeartbeat = () => authFetch('/driver/heartbeat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ driverId: userId }),
    }).catch(e => console.log('Heartbeat error', e));
    sendHeartbeat();
    const heartbeat = setInterval(sendHeartbeat, 20000);

    newSocket.on('tripAssigned', (trip) => {
      setPendingTrip(trip);
      setTripModal(true);
      addNotification('🚗 Yeni yolculuk ataması!');
    });

    newSocket.on('tripAccepted', (trip) => {
      setActiveTrip(trip);
      setTripModal(false);
    });

    newSocket.on('tripStarted', (trip) => {
      setActiveTrip(trip);
      setTripModal(false);
    });

    newSocket.on('tripCompleted', () => {
      setActiveTrip(null);
      addNotification('✅ Yolculuk tamamlandı.');
    });

    newSocket.on('tripTimeout', (data) => {
      setTripModal(false);
      setPendingTrip(null);
      addNotification('⏰ ' + data.message);
    });

    newSocket.on('geofenceWarning', (data) => {
      if (data.type === 'warning') addNotification('⚠️ ' + data.message);
      else { showAlert('Uyarı', data.message); addNotification('❌ ' + data.message); }
    });

    newSocket.on('leftQueue', () => {
      setQueuePosition(null);
      addNotification('📋 Sıradan ayrıldınız.');
    });

    newSocket.on('admin:kicked', (data) => {
      showAlert('Çevrimedışı Yapıldı', data.message || 'Yönetici tarafından çevrimedışı yapıldınız.');
      setDriverStatus('offline');
      setQueuePosition(null);
      addNotification('⛔ ' + (data.message || 'Çevrimedışı yapıldınız'));
    });

    newSocket.on('tripCancelled', (data) => {
      setActiveTrip(null);
      setTripModal(false);
      setPendingTrip(null);
      addNotification('❌ Yolculuk iptal edildi.');
      showAlert('Yolculuk İptal', 'Yolculuk iptal edildi.');
    });

    newSocket.on('error', (data) => showAlert('Hata', data.message));

    return () => { clearInterval(heartbeat); newSocket.dispose(); };
  }, []);

  useEffect(() => {
    let sub;
    (async () => {
      let { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        showAlert('Hata', 'Konum izni reddedildi!');
        return;
      }
      sub = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.High, timeInterval: 5000, distanceInterval: 10 },
        (loc) => {
          if (demoRef.current) return; // demo konumu açıkken gerçek konumu yok say
          setLocation(loc.coords);
          if (socket) {
            socket.emit('updateLocation', { driverId: userId, latitude: loc.coords.latitude, longitude: loc.coords.longitude });
          }
        },
      );
    })();
    return () => { if (sub && sub.remove) { try { sub.remove(); } catch(e){} } };
  }, [socket]);

  // Demo konumu: sabit durak konumunu düzenli aralıkla sunucuya gönderir (sunucu yine sınırı kendisi hesaplar).
  useEffect(() => {
    demoRef.current = demoOn;
    if (!DEMO_MODE || !demoOn || !socket) return undefined;
    const send = () => {
      setLocation(DEMO_POS);
      socket.emit('updateLocation', { driverId: userId, latitude: DEMO_POS.latitude, longitude: DEMO_POS.longitude });
    };
    send();
    const timer = setInterval(send, 5000);
    return () => clearInterval(timer);
  }, [demoOn, socket, userId]);

  const addNotification = (msg) => setNotifications(p => [{ id: Date.now(), text: msg, time: new Date() }, ...p].slice(0, 20));
  const joinQueue = () => socket?.emit('joinQueue', { driverId: userId });
  const leaveQueue = () => socket?.emit('leaveQueue', { driverId: userId });
  const changeStatus = (status) => socket?.emit('changeStatus', { driverId: userId, status });
  const respondTrip = (accepted) => {
    if (pendingTrip) {
      socket?.emit('respondToTrip', { tripId: pendingTrip.id, driverId: userId, accepted });
      if (!accepted) { setTripModal(false); setPendingTrip(null); }
    }
  };
  const startTrip = () => activeTrip && socket?.emit('startTrip', { tripId: activeTrip.id, driverId: userId });
  const completeTrip = () => activeTrip && socket?.emit('completeTrip', { tripId: activeTrip.id, driverId: userId });

  const renderDashboard = () => (
    <ScrollView style={styles.tabContent}>
      <Text style={styles.sectionTitle}>Durumunuz</Text>
      <View style={styles.statusRow}>
        {['available', 'busy', 'offline'].map((s) => (
          <TouchableOpacity key={s} style={[styles.statusBtn, { backgroundColor: STATUS_COLORS[s] }, driverStatus === s && styles.statusBtnActive]} disabled={s === 'busy' || !!activeTrip} onPress={() => changeStatus(s)}>
            <Text style={styles.statusBtnText}>{STATUS_LABELS[s]}</Text>
          </TouchableOpacity>
        ))}
      </View>

      <View style={[styles.card, { borderLeftColor: isInside ? '#4CAF50' : '#F44336' }]}>
        <Text style={styles.cardTitle}>Durak Sınırı</Text>
        <Text style={styles.cardValue}>{isInside ? '✅ Sınır İçindesiniz' : '❌ Sınır Dışındasınız'}</Text>
      </View>

      {DEMO_MODE && (
        <TouchableOpacity style={[styles.btn, demoOn ? styles.btnDanger : styles.btnPrimary, { marginBottom: 12 }]} onPress={() => setDemoOn((v) => !v)}>
          <Text style={styles.btnText}>{demoOn ? 'Demo konumunu kapat' : 'Demo konumu: Taksim durağı'}</Text>
        </TouchableOpacity>
      )}

      <View style={[styles.card, { borderLeftColor: '#14285A' }]}>
        <Text style={styles.cardTitle}>Sıra Durumu</Text>
        {queuePosition ? (
          <>
            <Text style={styles.cardValue}>Sıranız: {queuePosition} / {queueTotal}</Text>
            <Text style={styles.cardSub}>Tahmini bekleme: ~{(queuePosition - 1) * 5} dk</Text>
            <TouchableOpacity style={[styles.btn, styles.btnDanger]} onPress={leaveQueue}>
              <Text style={styles.btnText}>Sıradan Ayrıl</Text>
            </TouchableOpacity>
          </>
        ) : (
          <>
            <Text style={styles.cardValue}>Sırada değilsiniz</Text>
            <TouchableOpacity style={[styles.btn, styles.btnPrimary, (!isInside || driverStatus !== 'available') && styles.btnDisabled]} disabled={!isInside || driverStatus !== 'available'} onPress={joinQueue}>
              <Text style={styles.btnText}>Sıraya Gir</Text>
            </TouchableOpacity>
          </>
        )}
      </View>

      {activeTrip && (
        <View style={[styles.card, { borderLeftColor: '#FF9800' }]}>
          <Text style={styles.cardTitle}>{activeTrip.status === 'in_progress' ? '🚗 Yolculuk Sürüyor' : '🚗 Yolcu Alınacak'}</Text>
          <Text style={styles.cardValue}>{activeTrip.destinationAddress || activeTrip.destination || 'Hedef belirtilmemiş'}</Text>
          {!!activeTrip.pickupAddress && <Text style={styles.cardSub}>Alınacak nokta: {activeTrip.pickupAddress}</Text>}
          <Text style={styles.cardSub}>Müşteri: {activeTrip.customerName || 'Anonim'}</Text>
          {activeTrip.status === 'in_progress' ? (
            <TouchableOpacity style={[styles.btn, { backgroundColor: '#4CAF50' }]} onPress={completeTrip}>
              <Text style={styles.btnText}>Yolculuğu Tamamla</Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity style={[styles.btn, styles.btnPrimary]} onPress={startTrip}>
              <Text style={styles.btnText}>Yolculuğu Başlat</Text>
            </TouchableOpacity>
          )}
        </View>
      )}

      <View style={{marginTop: 40, marginBottom: 60}}>
        <TouchableOpacity style={[styles.btn, styles.btnDanger]} onPress={onLogout}>
          <Text style={{color:'#fff', fontWeight: 'bold', fontSize: 16}}>Güvenli Çıkış Yap</Text>
        </TouchableOpacity>
      </View>
    </ScrollView>
  );

  const renderQueueList = () => (
    <ScrollView style={styles.tabContent}>
      <Text style={styles.sectionTitle}>Sıra Listesi ({queue.length})</Text>
      {queue.length === 0 && <Text style={styles.emptyText}>Bekleyen sürücü yok</Text>}
      {queue.map((driverId, i) => {
        const d = allDrivers.find((x) => x.id === driverId);
        return (
          <View key={driverId} style={[styles.queueItem, driverId === userId && styles.queueItemSelf]}>
            <Text style={styles.queueNum}>{i + 1}</Text>
            <View>
              <Text style={styles.queueName}>{driverId === userId ? 'Siz' : 'Sürücü'}</Text>
              <Text style={styles.queuePlate}>{d?.status ? STATUS_LABELS[d.status] : ''}</Text>
            </View>
          </View>
        );
      })}
    </ScrollView>
  );

  const [mapRegion, setMapRegion] = useState({ latitude: 41.015, longitude: 28.975, latitudeDelta: 0.1, longitudeDelta: 0.1 });

  const renderMap = () => {
    if (Platform.OS === 'web') return <View style={styles.center}><Text style={styles.emptyText}>Harita web'de kullanılamaz</Text></View>;
    if (!location) return <View style={styles.center}><ActivityIndicator color="#14285A" /><Text style={{color:'#5B6685', marginTop:8}}>Konum aranıyor...</Text></View>;

    const visibleStations = stations.filter(s => {
      const latDiff = Math.abs(s.latitude - mapRegion.latitude);
      const lngDiff = Math.abs(s.longitude - mapRegion.longitude);
      return latDiff <= mapRegion.latitudeDelta * 1.5 && lngDiff <= mapRegion.longitudeDelta * 1.5;
    });

    return (
      <MapView 
        style={{flex:1}} 
        initialRegion={{ latitude: location.latitude, longitude: location.longitude, latitudeDelta: 0.1, longitudeDelta: 0.1 }} 
        onRegionChangeComplete={setMapRegion}
        showsUserLocation
      >
        {visibleStations.map(s => (
          <Marker key={`st-${s.id}`} coordinate={{ latitude: s.latitude, longitude: s.longitude }} pinColor="blue" title={s.name} description="Taksi Durağı" />
        ))}
        {allDrivers.filter((d) => d.latitude != null && d.longitude != null).map((d) => (
          <Marker key={d.id} coordinate={{ latitude: d.latitude, longitude: d.longitude }} pinColor={queue.includes(d.id)?'#14285A':STATUS_COLORS[d.status]||'#9E9E9E'} title={d.name} description={`${STATUS_LABELS[d.status]} | ${d.licensePlate}`} />
        ))}
      </MapView>
    );
  };

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#14285A" />
      <View style={styles.header}>
        <View style={{flexDirection:'row', alignItems:'center'}}>
          <Text style={styles.headerTitle}>🚕 Sürücü Paneli</Text>
          <View style={[styles.statusDot, { backgroundColor: STATUS_COLORS[driverStatus] }]} />
        </View>
      </View>

      <View style={styles.tabsRow}>
        {[
          { key: 'dashboard', label: 'Ana Panel' },
          { key: 'queue', label: 'Sıra' },
          { key: 'map', label: 'Harita' },
          { key: 'notifications', label: 'Bildirim' }
        ].map(t => (
          <TouchableOpacity key={t.key} style={[styles.topTab, activeTab===t.key && styles.topTabActive]} onPress={() => setActiveTab(t.key)}>
            <Text style={[styles.topTabText, activeTab===t.key && styles.topTabTextActive]}>{t.label}</Text>
          </TouchableOpacity>
        ))}
      </View>

      <View style={{flex:1}}>
        {activeTab === 'dashboard' && renderDashboard()}
        {activeTab === 'queue' && renderQueueList()}
        {activeTab === 'map' && renderMap()}
        {activeTab === 'notifications' && (
          <ScrollView style={styles.tabContent}>
            {notifications.length === 0 ? <Text style={styles.emptyText}>Bildirim yok</Text> : notifications.map(n => (
              <View key={n.id} style={styles.notifItem}><Text style={styles.notifText}>{n.text}</Text><Text style={styles.notifTime}>{n.time.toLocaleTimeString('tr-TR')}</Text></View>
            ))}
          </ScrollView>
        )}
      </View>

      <Modal visible={tripModal} transparent animationType="slide">
        <View style={styles.modalBg}>
          <View style={styles.modalContent}>
            <Text style={styles.modalTitle}>🚕 Yeni Yolculuk</Text>
            {pendingTrip && (
              <>
                <Text style={styles.modalText}>Müşteri: {pendingTrip.customerName || 'Anonim'}</Text>
                <Text style={styles.modalText}>Telefon: {pendingTrip.customerPhone || '-'}</Text>
                <Text style={styles.modalText}>Alınacak nokta: {pendingTrip.pickupAddress || '-'}</Text>
                <Text style={styles.modalText}>Hedef: {pendingTrip.destinationAddress || pendingTrip.destination || 'Belirtilmedi'}</Text>
              </>
            )}
             <Text style={styles.modalWarn}>30 saniye içinde yanıtlamazsanız başka sürücüye atanır!</Text>
            <View style={{flexDirection:'row', gap:10}}>
              <TouchableOpacity style={[styles.btn, styles.btnPrimary, {flex:1}]} onPress={() => respondTrip(true)}><Text style={styles.btnText}>Kabul Et</Text></TouchableOpacity>
              <TouchableOpacity style={[styles.btn, styles.btnDanger, {flex:1}]} onPress={() => respondTrip(false)}><Text style={styles.btnText}>Reddet</Text></TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F4F6FB' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 16, backgroundColor: '#14285A' },
  headerTitle: { fontSize: 20, fontWeight: 'bold', color: '#FFFFFF' },
  statusDot: { width: 12, height: 12, borderRadius: 6, marginLeft: 8 },
  tabsRow: { flexDirection: 'row', backgroundColor: '#14285A', paddingHorizontal: 10, paddingBottom: 10 },
  topTab: { flex: 1, paddingVertical: 10, alignItems: 'center', borderBottomWidth: 2, borderBottomColor: 'transparent' },
  topTabActive: { borderBottomColor: '#FFFFFF' },
  topTabText: { color: '#B8C2E0', fontSize: 13 },
  topTabTextActive: { color: '#FFFFFF', fontWeight: 'bold' },
  tabContent: { flex: 1, padding: 16 },
  sectionTitle: { fontSize: 18, fontWeight: 'bold', color: '#101B3D', marginBottom: 12, marginTop: 10 },
  statusRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 16 },
  statusBtn: { flex: 1, padding: 12, borderRadius: 8, marginHorizontal: 4, alignItems: 'center', opacity: 0.5 },
  statusBtnActive: { opacity: 1, borderWidth: 2, borderColor: '#101B3D' },
  statusBtnText: { color: '#fff', fontWeight: 'bold', fontSize: 12 },
  card: { backgroundColor: '#FFFFFF', padding: 16, borderRadius: 12, marginBottom: 16, borderLeftWidth: 4 },
  cardTitle: { fontSize: 14, color: '#5B6685', marginBottom: 4 },
  cardValue: { fontSize: 18, color: '#101B3D', fontWeight: 'bold', marginBottom: 8 },
  cardSub: { fontSize: 13, color: '#5B6685', marginBottom: 12 },
  btn: { padding: 14, borderRadius: 8, alignItems: 'center', marginTop: 8 },
  btnPrimary: { backgroundColor: '#14285A' },
  btnDanger: { backgroundColor: '#F44336' },
  btnDisabled: { opacity: 0.5 },
  btnText: { color: '#FFFFFF', fontWeight: 'bold', fontSize: 16 },
  queueItem: { flexDirection: 'row', alignItems: 'center', padding: 16, backgroundColor: '#FFFFFF', borderRadius: 8, marginBottom: 8 },
  queueItemSelf: { borderColor: '#14285A', borderWidth: 1 },
  queueNum: { fontSize: 24, fontWeight: 'bold', color: '#14285A', marginRight: 16, width: 30 },
  queueName: { fontSize: 16, color: '#101B3D', fontWeight: '500' },
  queuePlate: { fontSize: 14, color: '#5B6685' },
  notifItem: { backgroundColor: '#FFFFFF', padding: 16, borderRadius: 8, marginBottom: 8 },
  notifText: { color: '#101B3D', fontSize: 14 },
  notifTime: { color: '#5B6685', fontSize: 12, marginTop: 4, alignSelf: 'flex-end' },
  emptyText: { color: '#5B6685', textAlign: 'center', marginTop: 20, fontSize: 16 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#F4F6FB' },
  modalBg: { flex: 1, backgroundColor: 'rgba(0,0,0,0.7)', justifyContent: 'center', padding: 20 },
  modalContent: { backgroundColor: '#F4F6FB', padding: 24, borderRadius: 16, borderWidth: 1, borderColor: '#D8DEEB' },
  modalTitle: { fontSize: 24, fontWeight: 'bold', color: '#14285A', marginBottom: 16, textAlign: 'center' },
  modalText: { fontSize: 16, color: '#101B3D', marginBottom: 8 },
  modalWarn: { color: '#F44336', marginVertical: 16, textAlign: 'center', fontSize: 13 }
});
