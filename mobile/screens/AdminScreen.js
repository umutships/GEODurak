import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View, TouchableOpacity, Alert, Platform, SafeAreaView, ScrollView, StatusBar, TextInput, Modal, ActivityIndicator } from 'react-native';
import { showAlert } from '../src/services/alert';
import API_URL from '../config';
import { authFetch, createSocket } from '../src/services/session';
import MapView, { Marker } from 'react-native-maps';

const TRIP_LABELS = { pending: 'Bekliyor', assigned: 'Atandı', accepted: 'Kabul edildi', in_progress: 'Yolda', completed: 'Tamamlandı', cancelled: 'İptal' };
const STATUS_COLORS = { available: '#4CAF50', busy: '#F44336', offline: '#9E9E9E' };

export default function AdminScreen({ onLogout }) {
  const [socket, setSocket] = useState(null);
  const [connected, setConnected] = useState(false);
  const [drivers, setDrivers] = useState([]);
  const [queues, setQueues] = useState({});
  const [stationId, setStationId] = useState('');
  const queue = Object.values(queues).flat();
  const [trips, setTrips] = useState([]);
  const [hourlyStats, setHourlyStats] = useState([]);
  const [activeTab, setActiveTab] = useState('dashboard');
  
  const [tripModal, setTripModal] = useState(false);
  const [tripForm, setTripForm] = useState({ customerName: '', customerPhone: '', destination: '' });

  useEffect(() => {
    const s = createSocket();
    setSocket(s);
    
    s.on('connect', () => { setConnected(true); s.emit('getState'); });
    s.on('error', (data) => showAlert('Hata', data.message));
    s.on('disconnect', () => setConnected(false));

    s.on('stateUpdate', (data) => {
      setDrivers(data.drivers || []);
      setQueues(data.queue || {});
    });

    s.on('admin:tripCreated', () => {
      fetchTrips();
      setTripModal(false);
    });

    fetchTrips();
    fetchHourlyStats();
    fetchStations();

    const interval = setInterval(() => { fetchTrips(); fetchHourlyStats(); }, 30000);
    return () => { s.dispose(); clearInterval(interval); };
  }, []);

  const [stations, setStations] = useState([]);
  const fetchStations = async () => {
    try {
      const res = await fetch(`${API_URL}/stations/istanbul`);
      const data = await res.json();
      setStations(data);
    } catch (e) { console.log('Station fetch error', e) }
  };

  const fetchTrips = async () => {
    try {
      const res = await authFetch('/admin/trips/today');
      if (res.ok) setTrips(await res.json());
    } catch (e) { console.error(e); }
  };

  const fetchHourlyStats = async () => {
    try {
      const res = await authFetch('/admin/trips/hourly');
      if (res.ok) setHourlyStats(await res.json());
    } catch (e) { console.error(e); }
  };

  const removeFromQueue = (driverId) => socket?.emit('admin:removeFromQueue', { driverId });
  const reorderQueue = (sid, fromIdx, toIdx) => {
    const newQ = [...queues[sid]];
    const [moved] = newQ.splice(fromIdx, 1);
    newQ.splice(toIdx, 0, moved);
    socket?.emit('admin:reorderQueue', { stationId: sid, queue: newQ });
  };
  const createTrip = () => {
    const selected = stationId || stations[0]?.id;
    if (!selected) return showAlert('Hata', 'Önce bir durak tanımlanmalı.');
    socket?.emit('admin:createTrip', { stationId: selected, ...tripForm });
    setTripForm({ customerName: '', customerPhone: '', destination: '' });
  };
  const manualAssign = (tripId, driverId) => socket?.emit('admin:manualAssign', { tripId, driverId });

  const availableCount = drivers.filter(d => d.status === 'available').length;
  const busyCount = drivers.filter(d => d.status === 'busy').length;

  const renderDashboard = () => (
    <ScrollView style={styles.tabContent}>
      <View style={styles.statsRow}>
        <View style={[styles.statCard, { borderBottomColor: '#4CAF50' }]}><Text style={styles.statLabel}>Müsait</Text><Text style={styles.statValue}>{availableCount}</Text></View>
        <View style={[styles.statCard, { borderBottomColor: '#F44336' }]}><Text style={styles.statLabel}>Meşgul</Text><Text style={styles.statValue}>{busyCount}</Text></View>
        <View style={[styles.statCard, { borderBottomColor: '#14285A' }]}><Text style={styles.statLabel}>Sırada</Text><Text style={styles.statValue}>{queue.length}</Text></View>
        <View style={[styles.statCard, { borderBottomColor: '#14285A' }]}><Text style={styles.statLabel}>Seferler</Text><Text style={styles.statValue}>{trips.length}</Text></View>
      </View>

      <Text style={styles.sectionTitle}>Tüm Sürücüler ({drivers.length})</Text>
      {drivers.map(d => (
        <View key={d.id} style={styles.driverItem}>
          <View style={[styles.statusDotLg, { backgroundColor: STATUS_COLORS[d.status] }]} />
          <View style={{flex:1, marginLeft: 12}}>
            <Text style={styles.driverName}>{d.name} <Text style={{color:'#5B6685', fontSize: 12}}>({d.licensePlate})</Text></Text>
            <Text style={styles.driverSub}>{queue.includes(d.id) ? `Sırada #${queue.indexOf(d.id)+1}` : (d.isInsideGeofence ? 'Sınır İçi' : 'Sınır Dışı')} </Text>
          </View>
        </View>
      ))}

      <View style={{marginTop: 40, marginBottom: 60}}>
        <TouchableOpacity style={[styles.btn, styles.btnDanger]} onPress={onLogout}>
          <Text style={{color:'#fff', fontWeight: 'bold', fontSize: 16}}>Güvenli Çıkış Yap</Text>
        </TouchableOpacity>
      </View>
    </ScrollView>
  );

  const renderQueue = () => (
    <ScrollView style={styles.tabContent}>
      <Text style={styles.sectionTitle}>Sıra Yönetimi ({queue.length})</Text>
      {queue.length === 0 && <Text style={styles.emptyText}>Bekleyen sürücü yok</Text>}
      {Object.entries(queues).flatMap(([sid, list]) => list.map((driverId, i) => {
        const d = drivers.find(x => x.id === driverId);
        return (
          <View key={driverId} style={styles.queueItem}>
            <Text style={styles.queueNum}>{i + 1}</Text>
            <View style={{flex:1}}>
              <Text style={styles.driverName}>{d?.name || 'Bilinmiyor'}</Text>
              <Text style={styles.driverSub}>{d?.licensePlate}</Text>
            </View>
            <View style={{flexDirection:'row', gap:8}}>
              {i > 0 && <TouchableOpacity style={styles.actionBtn} onPress={() => reorderQueue(sid, i, i-1)}><Text style={styles.actionBtnText}>↑</Text></TouchableOpacity>}
              {i < list.length - 1 && <TouchableOpacity style={styles.actionBtn} onPress={() => reorderQueue(sid, i, i+1)}><Text style={styles.actionBtnText}>↓</Text></TouchableOpacity>}
              <TouchableOpacity style={[styles.actionBtn, {backgroundColor: '#F44336'}]} onPress={() => removeFromQueue(driverId)}><Text style={{color:'#fff', fontWeight:'bold'}}>X</Text></TouchableOpacity>
            </View>
          </View>
        );
      }))}
    </ScrollView>
  );

  const renderTrips = () => (
    <ScrollView style={styles.tabContent}>
      <TouchableOpacity style={[styles.btn, styles.btnSuccess, {marginBottom: 16}]} onPress={() => setTripModal(true)}>
        <Text style={styles.btnText}>+ Yeni Yolculuk</Text>
      </TouchableOpacity>
      
      {trips.length === 0 && <Text style={styles.emptyText}>Bugün yolculuk yok</Text>}
      {trips.map(t => {
        const d = drivers.find(x => x.id === t.driverId);
        return (
          <View key={t.id} style={styles.card}>
            <Text style={{color:'#14285A', fontWeight:'bold', marginBottom:4}}>{TRIP_LABELS[t.status] || t.status}</Text>
            <Text style={styles.cardValue}>Müşteri: {t.customerName || 'Anonim'}</Text>
            <Text style={styles.cardSub}>Hedef: {t.destinationAddress || t.destination || '-'}</Text>
            <Text style={styles.cardSub}>Sürücü: {d?.name || '-'}</Text>
            {t.status === 'pending' && queues[t.stationId]?.length > 0 && (
              <TouchableOpacity style={[styles.btn, styles.btnPrimary, {marginTop:12, padding:8}]} onPress={() => manualAssign(t.id, queues[t.stationId][0])}>
                <Text style={styles.btnText}>Sıradaki İlk Kişiye Ata</Text>
              </TouchableOpacity>
            )}
          </View>
        );
      })}
    </ScrollView>
  );

  const [mapRegion, setMapRegion] = useState({ latitude: 41.015, longitude: 28.975, latitudeDelta: 0.1, longitudeDelta: 0.1 });

  const renderMap = () => {
    if (Platform.OS === 'web') return <View style={styles.center}><Text style={styles.emptyText}>Harita web'de kullanılamaz</Text></View>;

    const visibleStations = stations.filter(s => {
      const latDiff = Math.abs(s.latitude - mapRegion.latitude);
      const lngDiff = Math.abs(s.longitude - mapRegion.longitude);
      return latDiff <= mapRegion.latitudeDelta * 1.5 && lngDiff <= mapRegion.longitudeDelta * 1.5;
    });

    return (
      <MapView 
        style={{flex:1}} 
        initialRegion={{ latitude: 41.015, longitude: 28.975, latitudeDelta: 0.1, longitudeDelta: 0.1 }}
        onRegionChangeComplete={setMapRegion}
      >
        {visibleStations.map(s => (
          <Marker key={`st-${s.id}`} coordinate={{ latitude: s.latitude, longitude: s.longitude }} pinColor="blue" title={s.name} description="Taksi Durağı" />
        ))}
        {drivers.map((d) => (
          d.latitude && d.longitude ? (
            <Marker key={d.id} coordinate={{ latitude: d.latitude, longitude: d.longitude }} pinColor={queue.includes(d.id)?'#14285A':STATUS_COLORS[d.status]||'#9E9E9E'} title={d.name} description={d.licensePlate} />
          ) : null
        ))}
      </MapView>
    );
  };

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#14285A" />
      <View style={styles.header}>
        <View style={{flexDirection:'row', alignItems:'center'}}>
          <Text style={styles.headerTitle}>👑 Yönetici Paneli</Text>
          <View style={[styles.statusDot, { backgroundColor: connected ? '#4CAF50' : '#F44336' }]} />
        </View>
      </View>

      <View style={styles.tabsRow}>
        {[{ key: 'dashboard', label: 'Özet' }, { key: 'queue', label: 'Sıra' }, { key: 'trips', label: 'Seferler' }, { key: 'map', label: 'Harita' }].map(t => (
          <TouchableOpacity key={t.key} style={[styles.topTab, activeTab===t.key && styles.topTabActive]} onPress={() => setActiveTab(t.key)}>
            <Text style={[styles.topTabText, activeTab===t.key && styles.topTabTextActive]}>{t.label}</Text>
          </TouchableOpacity>
        ))}
      </View>

      <View style={{flex:1}}>
        {activeTab === 'dashboard' && renderDashboard()}
        {activeTab === 'queue' && renderQueue()}
        {activeTab === 'trips' && renderTrips()}
        {activeTab === 'map' && renderMap()}
      </View>

      <Modal visible={tripModal} transparent animationType="slide">
        <View style={styles.modalBg}>
          <View style={styles.modalContent}>
            <Text style={styles.modalTitle}>+ Yeni Yolculuk Oluştur</Text>
            <ScrollView horizontal style={{marginBottom: 12}}>
              {stations.map(st => (
                <TouchableOpacity key={st.id} style={[styles.actionBtn, {marginRight: 8}, (stationId || stations[0]?.id) === st.id && styles.btnPrimary]} onPress={() => setStationId(st.id)}>
                  <Text style={{color: '#fff'}}>{st.name}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
            <TextInput style={styles.input} placeholderTextColor="#5B6685" placeholder="Müşteri Adı" value={tripForm.customerName} onChangeText={t => setTripForm({...tripForm, customerName: t})} />
            <TextInput style={styles.input} placeholderTextColor="#5B6685" placeholder="Telefon" value={tripForm.customerPhone} onChangeText={t => setTripForm({...tripForm, customerPhone: t})} keyboardType="phone-pad" />
            <TextInput style={styles.input} placeholderTextColor="#5B6685" placeholder="Hedef (Varış)" value={tripForm.destination} onChangeText={t => setTripForm({...tripForm, destination: t})} />
            
            <View style={{flexDirection:'row', gap:10, marginTop:16}}>
              <TouchableOpacity style={[styles.btn, styles.btnSuccess, {flex:1}]} onPress={createTrip}><Text style={styles.btnText}>Oluştur</Text></TouchableOpacity>
              <TouchableOpacity style={[styles.btn, styles.btnDanger, {flex:1}]} onPress={() => setTripModal(false)}><Text style={styles.btnText}>İptal</Text></TouchableOpacity>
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
  statsRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
  statCard: { width: '48%', backgroundColor: '#FFFFFF', padding: 16, borderRadius: 12, marginBottom: 16, borderBottomWidth: 4, alignItems: 'center' },
  statLabel: { color: '#5B6685', fontSize: 12, marginBottom: 4 },
  statValue: { color: '#101B3D', fontSize: 24, fontWeight: 'bold' },
  driverItem: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#FFFFFF', padding: 16, borderRadius: 12, marginBottom: 8 },
  statusDotLg: { width: 16, height: 16, borderRadius: 8 },
  driverName: { color: '#101B3D', fontSize: 16, fontWeight: 'bold' },
  driverSub: { color: '#5B6685', fontSize: 13, marginTop: 4 },
  queueItem: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#FFFFFF', padding: 16, borderRadius: 12, marginBottom: 8 },
  queueNum: { fontSize: 20, color: '#14285A', fontWeight: 'bold', width: 30 },
  actionBtn: { backgroundColor: '#14285A', paddingHorizontal: 16, paddingVertical: 8, borderRadius: 6 },
  actionBtnText: { color: '#fff', fontWeight: 'bold', fontSize: 18 },
  card: { backgroundColor: '#FFFFFF', padding: 16, borderRadius: 12, marginBottom: 16 },
  cardValue: { fontSize: 16, color: '#101B3D', fontWeight: 'bold', marginBottom: 4 },
  cardSub: { fontSize: 14, color: '#5B6685', marginBottom: 4 },
  btn: { padding: 14, borderRadius: 8, alignItems: 'center' },
  btnPrimary: { backgroundColor: '#14285A' },
  btnSuccess: { backgroundColor: '#4CAF50' },
  btnDanger: { backgroundColor: '#F44336' },
  btnText: { color: '#fff', fontWeight: 'bold', fontSize: 16 },
  emptyText: { color: '#5B6685', textAlign: 'center', marginTop: 20, fontSize: 16 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#F4F6FB' },
  input: { backgroundColor: '#FFFFFF', color: '#101B3D', padding: 16, borderRadius: 10, fontSize: 16, borderWidth: 1, borderColor: '#D8DEEB', marginBottom: 12 },
  modalBg: { flex: 1, backgroundColor: 'rgba(0,0,0,0.7)', justifyContent: 'center', padding: 20 },
  modalContent: { backgroundColor: '#F4F6FB', padding: 24, borderRadius: 16, borderWidth: 1, borderColor: '#D8DEEB' },
  modalTitle: { fontSize: 20, fontWeight: 'bold', color: '#4CAF50', marginBottom: 16, textAlign: 'center' },
});
