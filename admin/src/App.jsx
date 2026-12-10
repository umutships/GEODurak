import { useState, useEffect } from 'react';
import { io } from 'socket.io-client';
import Login from './Login';
import LiveMap from './LiveMap';
import './index.css';
import { API, authFetch, logoutSession, refreshSession } from './api';

const TRIP_LABELS = { pending: 'Bekliyor', assigned: 'Atandı', accepted: 'Kabul edildi', in_progress: 'Yolda', completed: 'Tamamlandı', cancelled: 'İptal' };

function App() {
  const [user, setUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);

  const [socket, setSocket] = useState(null);
  const [connected, setConnected] = useState(false);
  const [liveDrivers, setLiveDrivers] = useState([]);
  const [allDrivers, setAllDrivers] = useState([]);
  const [queues, setQueues] = useState({});
  const [stations, setStations] = useState([]);
  const [stationId, setStationId] = useState('');
  const [stationForm, setStationForm] = useState({ name: '', centerLat: '', centerLng: '', radiusMeters: '300' });
  const [trips, setTrips] = useState([]);
  const [hourlyStats, setHourlyStats] = useState([]);
  const [tab, setTab] = useState('dashboard');
  const [tripModal, setTripModal] = useState(false);
  const [tripForm, setTripForm] = useState({ customerName: '', customerPhone: '', destination: '' });

  useEffect(() => {
    checkToken();
  }, []);

  const checkToken = async () => {
    try {
      const data = await refreshSession();
      if (data?.role === 'admin') setUser({ role: data.role });
    } catch (e) {
      console.log('Token check error', e);
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLogin = (data) => {
    localStorage.setItem('accessToken', data.accessToken);
    localStorage.setItem('refreshToken', data.refreshToken);
    setUser({ role: data.role });
  };

  const handleLogout = async () => {
    try {
      await logoutSession();
    } catch (error) {
      console.warn('Backend logout failed; local tokens were cleared.', error);
    } finally {
      setUser(null);
      if (socket) socket.disconnect();
    }
  };

  useEffect(() => {
    if (!user) return;

    const s = io(API, { auth: (cb) => cb({ token: localStorage.getItem('accessToken') }) });
    setSocket(s);

    // Request a snapshot on every (re)connect.
    s.on('connect', () => { setConnected(true); s.emit('getState'); });
    s.on('disconnect', () => setConnected(false));
    // A rejected handshake is not retried automatically: refresh, then reconnect.
    let retry;
    s.on('connect_error', () => {
      setConnected(false);
      if (s.active) return;
      clearTimeout(retry);
      retry = setTimeout(async () => {
        try { await refreshSession(); } catch (e) { console.error(e); }
        if (!localStorage.getItem('refreshToken')) setUser(null);
        else s.connect();
      }, 3000);
    });
    s.on('error', (data) => window.alert(data.message));
    s.on('tripStatusUpdate', () => { fetchTrips(); fetchHourlyStats(); });
    s.on('admin:assigned', () => fetchTrips());

    s.on('stateUpdate', (data) => {
      setLiveDrivers(data.drivers || []);
      setQueues(data.queue || {});
    });

    s.on('admin:tripCreated', () => {
      fetchTrips();
      fetchHourlyStats();
      setTripModal(false);
    });

    s.on('admin:tripCancelled', () => {
      fetchTrips();
      fetchHourlyStats();
    });

    s.on('admin:forcedOffline', () => {
      s.emit('getState');
    });

    // Initial fetch
    fetchStations();
    fetchDrivers();
    fetchTrips();
    fetchHourlyStats();

    const interval = setInterval(() => {
      fetchStations();
      fetchDrivers();
      fetchTrips();
      fetchHourlyStats();
    }, 30000);

    return () => { s.disconnect(); clearInterval(interval); clearTimeout(retry); };
  }, [user]);

  const loadList = async (path, setter) => {
    try {
      const res = await authFetch(path);
      if (res.ok) setter(await res.json());
      else if (res.status === 401) setUser(null);
    } catch (e) { console.error(e); }
  };
  const fetchTrips = () => loadList('/admin/trips', setTrips);
  const fetchHourlyStats = () => loadList('/admin/trips/hourly', setHourlyStats);
  const fetchStations = () => loadList('/admin/stations', setStations);
  const fetchDrivers = () => loadList('/admin/drivers/all', setAllDrivers);

  const approveDriver = async (driverId) => {
    const res = await authFetch(`/admin/drivers/${driverId}/approve`, { method: 'POST' });
    if (!res.ok) window.alert('Sürücü onaylanamadı.');
    fetchDrivers();
  };

  const createStation = async (e) => {
    e.preventDefault();
    const number = (v) => (String(v).trim() === '' ? NaN : Number(String(v).replace(',', '.')));
    const body = {
      name: stationForm.name.trim(),
      centerLat: number(stationForm.centerLat),
      centerLng: number(stationForm.centerLng),
      radiusMeters: number(stationForm.radiusMeters),
    };
    if (!body.name || Object.values(body).some(Number.isNaN)) return window.alert('Tüm alanları doldurun.');
    const res = await authFetch('/admin/stations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) return window.alert((await res.json()).message || 'Durak eklenemedi.');
    setStationForm({ name: '', centerLat: '', centerLng: '', radiusMeters: '300' });
    fetchStations();
  };

  const removeFromQueue = (driverId) => {
    socket?.emit('admin:removeFromQueue', { driverId });
  };

  const reorderQueue = (sid, fromIdx, toIdx) => {
    const newQueue = [...queues[sid]];
    const [moved] = newQueue.splice(fromIdx, 1);
    newQueue.splice(toIdx, 0, moved);
    socket?.emit('admin:reorderQueue', { stationId: sid, queue: newQueue });
  };

  const createTrip = () => {
    const selected = stationId || stations[0]?.id;
    if (!selected) return window.alert('Önce bir durak tanımlanmalı.');
    socket?.emit('admin:createTrip', {
      stationId: selected,
      ...tripForm,
    });
    setTripForm({ customerName: '', customerPhone: '', destination: '' });
  };

  const manualAssign = (tripId, driverId) => {
    socket?.emit('admin:manualAssign', { tripId, driverId });
  };

  const cancelTrip = (tripId) => {
    if (window.confirm('Bu yolculuğu iptal etmek istediğinize emin misiniz?')) {
      socket?.emit('admin:cancelTrip', { tripId });
    }
  };

  const forceOffline = (driverId) => {
    if (window.confirm('Bu sürücüyü çevrimdışı yapmak istediğinize emin misiniz?')) {
      socket?.emit('admin:forceOffline', { driverId });
    }
  };

  const deleteDriver = async (driverId) => {
    if (window.confirm('Bu sürücüyü sistemden kalıcı olarak silmek istediğinize emin misiniz? Bu işlem geri alınamaz!')) {
      await authFetch(`/admin/drivers/${driverId}`, { method: 'DELETE' });
      fetchDrivers();
      socket?.emit('getState');
    }
  };

  const deleteTrip = async (tripId) => {
    if (window.confirm('Bu yolculuğu sistemden kalıcı olarak silmek istediğinize emin misiniz? Bu işlem geri alınamaz!')) {
      await authFetch(`/admin/trips/${tripId}`, { method: 'DELETE' });
      fetchTrips();
    }
  };

  // Registered drivers come from REST (including those without a location yet);
  // the socket snapshot supplies live status and coordinates.
  const drivers = allDrivers.map(d => ({ ...d, ...liveDrivers.find(l => l.id === d.id) }));
  const queue = Object.values(queues).flat();
  const stationName = (id) => stations.find(s => s.id === id)?.name || '-';
  const queuePosition = (id) => {
    const list = Object.values(queues).find(q => q.includes(id));
    return list ? list.indexOf(id) + 1 : 0;
  };
  // Show today's trips plus any older request that is still open.
  const today = new Date().toDateString();
  const visibleTrips = trips.filter(t => ['pending', 'assigned', 'accepted', 'in_progress'].includes(t.status) || new Date(t.createdAt).toDateString() === today);
  const todayTrips = trips.filter(t => new Date(t.createdAt).toDateString() === today);
  const availableCount = drivers.filter(d => d.status === 'available').length;
  const busyCount = drivers.filter(d => d.status === 'busy').length;
  const offlineCount = drivers.filter(d => d.status === 'offline').length;

  if (authLoading) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100vh', background: 'var(--bg-dark)', color: 'var(--accent)' }}>
        <h2>Yükleniyor...</h2>
      </div>
    );
  }

  if (!user) {
    return <Login onLogin={handleLogin} />;
  }

  const renderDashboard = () => (
    <>
      <div className="stats-row">
        <div className="stat-card success"><div className="label">Müsait Sürücü</div><div className="value">{availableCount}</div></div>
        <div className="stat-card danger"><div className="label">Meşgul Sürücü</div><div className="value">{busyCount}</div></div>
        <div className="stat-card warning"><div className="label">Sırada Bekleyen</div><div className="value">{queue.length}</div></div>
        <div className="stat-card info"><div className="label">Bugünkü Yolculuk</div><div className="value">{todayTrips.length}</div></div>
      </div>

      <div className="table-container">
        <div className="table-header">
          <h2>🚕 Tüm Sürücüler</h2>
        </div>
        <table>
          <thead>
            <tr><th>Ad</th><th>Plaka</th><th>Durum</th><th>Sırada</th><th>Konum</th><th>İşlem</th></tr>
          </thead>
          <tbody>
            {drivers.map(d => (
              <tr key={d.id}>
                <td>{d.name} {d.isApproved === false && <span className="badge pending">Onay bekliyor</span>}</td>
                <td>{d.licensePlate}</td>
                <td><span className={`badge ${d.status}`}>{d.status === 'available' ? 'Müsait' : d.status === 'busy' ? 'Meşgul' : 'Çevrimdışı'}</span></td>
                <td>{queuePosition(d.id) ? <span className="badge in-queue">#{queuePosition(d.id)}</span> : '-'}</td>
                <td style={{fontSize:12, color:'#888'}}>{d.latitude != null ? `${d.latitude.toFixed(4)}, ${d.longitude.toFixed(4)}` : "-"}</td>
                <td style={{display:'flex', gap:4, flexWrap:'wrap'}}>
                  {d.isApproved === false && (
                    <button className="btn btn-success btn-sm" onClick={() => approveDriver(d.id)}>Onayla</button>
                  )}
                  {d.status !== 'offline' && (
                    <button className="btn btn-danger btn-sm" onClick={() => forceOffline(d.id)}>Çıkar</button>
                  )}
                  <button className="btn btn-danger btn-sm" style={{opacity:0.75}} onClick={() => deleteDriver(d.id)}>Sil</button>
                </td>
              </tr>
            ))}
            {drivers.length === 0 && <tr><td colSpan="6" style={{textAlign:'center', padding:30, color:'#888'}}>Henüz sürücü yok</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );

  const renderQueue = () => (
    <>
      <div className="table-container">
        <div className="table-header">
          <h2>📋 Sıra Yönetimi</h2>
          <span style={{color:'var(--text-secondary)'}}>Toplam: {queue.length} sürücü</span>
        </div>
      </div>

      <div className="queue-list">
        {Object.entries(queues).filter(([, list]) => list.length > 0).map(([sid, list]) => (
          <div key={sid}>
            <h3 style={{margin:'12px 0'}}>{stationName(sid)}</h3>
            {list.map((driverId, i) => {
              const d = drivers.find(x => x.id === driverId);
              return (
                <div key={driverId} className="queue-item">
                  <span className="queue-num">{i + 1}</span>
                  <div style={{flex:1}}>
                    <div className="queue-name">{d?.name || 'Bilinmiyor'}</div>
                    <div className="queue-plate">{d?.licensePlate || ''}</div>
                  </div>
                  <div style={{display:'flex', gap:8}}>
                    {i > 0 && <button className="btn btn-primary btn-sm" onClick={() => reorderQueue(sid, i, i-1)}>↑</button>}
                    {i < list.length - 1 && <button className="btn btn-primary btn-sm" onClick={() => reorderQueue(sid, i, i+1)}>↓</button>}
                    <button className="btn btn-danger btn-sm" onClick={() => removeFromQueue(driverId)}>Kaldır</button>
                  </div>
                </div>
              );
            })}
          </div>
        ))}
        {queue.length === 0 && <div style={{textAlign:'center', padding:40, color:'#888'}}>Sırada kimse yok</div>}
      </div>
    </>
  );

  const renderStations = () => (
    <>
    <form className="chart-container" onSubmit={createStation}>
      <h3 style={{marginBottom:16}}>+ Yeni Durak</h3>
      {[['name', 'Durak adı', 'Beşiktaş İskele'], ['centerLat', 'Enlem', '41.0430'], ['centerLng', 'Boylam', '29.0070'], ['radiusMeters', 'Yarıçap (metre)', '300']].map(([key, label, hint]) => (
        <div className="form-group" key={key}>
          <label>{label}</label>
          <input value={stationForm[key]} placeholder={hint} onChange={e => setStationForm({ ...stationForm, [key]: e.target.value })} />
        </div>
      ))}
      <button className="btn btn-primary" type="submit">Durak Ekle</button>
    </form>
    <div className="table-container">
      <div className="table-header"><h2>📍 Duraklar</h2></div>
      <table>
        <thead><tr><th>Ad</th><th>Merkez</th><th>Yarıçap</th><th>Sürücü</th><th>Sırada</th></tr></thead>
        <tbody>
          {stations.map(s => (
            <tr key={s.id}>
              <td>{s.name}</td>
              <td>{s.centerLat?.toFixed(4)}, {s.centerLng?.toFixed(4)}</td>
              <td>{s.radiusMeters} m</td>
              <td>{drivers.filter(d => d.stationId === s.id).length}</td>
              <td>{queues[s.id]?.length || 0}</td>
            </tr>
          ))}
          {stations.length === 0 && <tr><td colSpan="5" style={{textAlign:'center', padding:30, color:'#888'}}>Durak yok</td></tr>}
        </tbody>
      </table>
    </div>
    </>
  );

  const renderTrips = () => (
    <>
      <div className="table-container">
        <div className="table-header">
          <h2>🚗 Yolculuk Yönetimi</h2>
          <button className="btn btn-success" onClick={() => setTripModal(true)}>+ Yeni Yolculuk</button>
        </div>
        <table>
          <thead>
            <tr><th>Müşteri</th><th>Hedef</th><th>Durum</th><th>Sürücü</th><th>Tarih</th><th>İşlem</th></tr>
          </thead>
          <tbody>
            {visibleTrips.map(t => {
              const d = drivers.find(x => x.id === t.driverId);
              return (
                <tr key={t.id}>
                  <td>{t.customerName || (t.passengerId ? 'Uygulama yolcusu' : 'Anonim')}</td>
                  <td>{t.destinationAddress || t.destination || '-'}</td>
                  <td><span className={`badge ${t.status}`}>{TRIP_LABELS[t.status] || t.status}</span></td>
                  <td>{d?.name || (t.driverId ? t.driverId.slice(0,8) + '...' : '-')}</td>
                  <td style={{fontSize:12}}>{new Date(t.createdAt).toLocaleTimeString('tr-TR')}</td>
                  <td style={{display:'flex', gap:4, flexWrap:'wrap'}}>
                    {t.status === 'pending' && queues[t.stationId]?.length > 0 && (
                      <button className="btn btn-warning btn-sm" onClick={() => manualAssign(t.id, queues[t.stationId][0])}>Ata</button>
                    )}
                    {t.status !== 'completed' && t.status !== 'cancelled' && (
                      <button className="btn btn-danger btn-sm" onClick={() => cancelTrip(t.id)}>İptal</button>
                    )}
                    <button className="btn btn-danger btn-sm" style={{opacity:0.75}} onClick={() => deleteTrip(t.id)}>Sil</button>
                  </td>
                </tr>
              );
            })}
            {visibleTrips.length === 0 && <tr><td colSpan="6" style={{textAlign:'center', padding:30, color:'#888'}}>Bugün yolculuk yok</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );

  const renderAnalytics = () => {
    const maxCount = Math.max(...hourlyStats.map(s => Number(s.count)), 1);
    return (
      <>
        <div className="stats-row">
          <div className="stat-card info"><div className="label">Bugünkü Toplam</div><div className="value">{todayTrips.length}</div></div>
          <div className="stat-card success"><div className="label">Tamamlanan</div><div className="value">{todayTrips.filter(t=>t.status==='completed').length}</div></div>
          <div className="stat-card danger"><div className="label">İptal Edilen</div><div className="value">{todayTrips.filter(t=>t.status==='cancelled').length}</div></div>
          <div className="stat-card warning"><div className="label">Aktif Sürücü</div><div className="value">{drivers.filter(d=>d.status!=='offline').length}</div></div>
        </div>

        <div className="chart-container">
          <h3 style={{marginBottom:16}}>📊 Saatlik Yolculuk Dağılımı</h3>
          {hourlyStats.length > 0 ? hourlyStats.map(s => (
            <div key={s.hour} className="chart-bar-row">
              <span className="chart-label">{String(s.hour).padStart(2,'0')}:00</span>
              <div className="chart-bar" style={{width: `${(s.count / maxCount) * 100}%`}} />
              <span className="chart-value">{s.count}</span>
            </div>
          )) : <div style={{textAlign:'center', color:'#888', padding:30}}>Henüz veri yok</div>}
        </div>

        <div className="table-container">
          <div className="table-header"><h2>🏆 Sürücü Aktivitesi</h2></div>
          <table>
            <thead><tr><th>Ad</th><th>Plaka</th><th>Durum</th><th>Geofence</th></tr></thead>
            <tbody>
              {drivers.map(d => (
                <tr key={d.id}>
                  <td>{d.name}</td>
                  <td>{d.licensePlate}</td>
                  <td><span className={`badge ${d.status}`}>{d.status === 'available' ? 'Müsait' : d.status === 'busy' ? 'Meşgul' : 'Çevrimdışı'}</span></td>
                  <td>{d.isInsideGeofence ? '✅ İçeride' : '❌ Dışarıda'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </>
    );
  };

  return (
    <>
      <div className="header">
        <h1>🚕 GeoDurak Admin</h1>
        <div className="status">
          <div className="dot" style={{background: connected ? 'var(--success)' : 'var(--danger)'}} />
          {connected ? 'Bağlı' : 'Bağlantı Kesildi'}
          <button className="btn btn-danger btn-sm" style={{marginLeft: 16}} onClick={handleLogout}>Çıkış Yap</button>
        </div>
      </div>

      <div className="tabs">
        {[
          {key:'dashboard', label:'📊 Dashboard'},
          {key:'queue', label:`📋 Sıra (${queue.length})`},
          {key:'trips', label:`🚗 Yolculuklar (${visibleTrips.length})`},
          {key:'stations', label:`📍 Duraklar (${stations.length})`},
          {key:'map', label:'🗺️ Harita'},
          {key:'analytics', label:'📈 Analitik'},
        ].map(t => (
          <button key={t.key} className={tab === t.key ? 'active' : ''} onClick={() => setTab(t.key)}>{t.label}</button>
        ))}
      </div>

      <div className="content">
        {tab === 'dashboard' && renderDashboard()}
        {tab === 'queue' && renderQueue()}
        {tab === 'trips' && renderTrips()}
        {tab === 'stations' && renderStations()}
        {tab === 'map' && <LiveMap stations={stations} drivers={drivers} trips={trips} queues={queues} />}
        {tab === 'analytics' && renderAnalytics()}
      </div>

      {/* Create Trip Modal */}
      {tripModal && (
        <div className="modal-overlay" onClick={() => setTripModal(false)}>
          <div className="modal" onClick={e => e.stopPropagation()}>
            <h2>🚗 Yeni Yolculuk Oluştur</h2>
            <div className="form-group">
              <label>Durak</label>
              <select value={stationId || stations[0]?.id || ''} onChange={e => setStationId(e.target.value)}>
                {stations.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>
            <div className="form-group">
              <label>Müşteri Adı</label>
              <input value={tripForm.customerName} onChange={e => setTripForm({...tripForm, customerName: e.target.value})} placeholder="Müşteri adı..." />
            </div>
            <div className="form-group">
              <label>Telefon</label>
              <input value={tripForm.customerPhone} onChange={e => setTripForm({...tripForm, customerPhone: e.target.value})} placeholder="05XX..." />
            </div>
            <div className="form-group">
              <label>Hedef (Varış Noktası)</label>
              <input value={tripForm.destination} onChange={e => setTripForm({...tripForm, destination: e.target.value})} placeholder="Hedef adresi..." />
            </div>
            <div className="modal-actions">
              <button className="btn btn-success" onClick={createTrip} style={{flex:1}}>Oluştur & Ata</button>
              <button className="btn btn-danger" onClick={() => setTripModal(false)}>İptal</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

export default App;
