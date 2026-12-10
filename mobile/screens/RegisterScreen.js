import React, { useState, useEffect } from 'react';
import { StyleSheet, View, Text, TextInput, TouchableOpacity, ActivityIndicator, Alert, SafeAreaView, ScrollView } from 'react-native';
import { showAlert } from '../src/services/alert';
import API_URL from '../config';


export default function RegisterScreen({ role = 'driver', onLogin, onBackToLogin }) {
  const isDriver = role === 'driver';
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [licensePlate, setLicensePlate] = useState('');
  
  const [stations, setStations] = useState([]);
  const [selectedStationId, setSelectedStationId] = useState('');
  const [loading, setLoading] = useState(false);
  const [stationsLoading, setStationsLoading] = useState(true);

  useEffect(() => {
    if (!isDriver) { setStationsLoading(false); return; }
    fetch(`${API_URL}/stations`)
      .then(res => res.json())
      .then(data => {
        setStations(data);
        if (data.length > 0) setSelectedStationId(data[0].id);
        setStationsLoading(false);
      })
      .catch(e => {
        console.log(e);
        showAlert('Hata', 'Durak listesi alınamadı');
        setStationsLoading(false);
      });
  }, []);

  const handleRegister = async () => {
    if (!name || !phone || !password || (isDriver && (!licensePlate || !selectedStationId))) {
      showAlert('Eksik Bilgi', 'Lütfen tüm alanları doldurun');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch(`${API_URL}/auth/register${isDriver ? '' : '/passenger'}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(isDriver ? { name, phone, password, licensePlate, stationId: selectedStationId } : { name, phone, password }),
      });

      const data = await res.json();
      
      if (!res.ok) {
        throw new Error(data.message || 'Kayıt yapılamadı');
      }

      // Automatically login
      onLogin(data);
    } catch (e) {
      showAlert('Kayıt Başarısız', e.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView contentContainerStyle={styles.scrollContainer} keyboardShouldPersistTaps="handled">
        <TouchableOpacity style={styles.backBtn} onPress={onBackToLogin}>
          <Text style={styles.backBtnText}>← Geri Dön</Text>
        </TouchableOpacity>

        <Text style={styles.title}>🚕 GeoDurak</Text>
        <Text style={styles.subtitle}>{isDriver ? 'Sürücü Kaydı' : 'Yolcu Kaydı'}</Text>

        <View style={styles.inputGroup}>
          <Text style={styles.label}>Ad Soyad</Text>
          <TextInput
            style={styles.input}
            placeholder="Ali Yılmaz"
            placeholderTextColor="#5B6685"
            value={name}
            onChangeText={setName}
            editable={!loading}
          />
        </View>

        <View style={styles.inputGroup}>
          <Text style={styles.label}>Telefon Numarası</Text>
          <TextInput
            style={styles.input}
            placeholder="05XX XXX XX XX"
            placeholderTextColor="#5B6685"
            keyboardType="phone-pad"
            value={phone}
            onChangeText={setPhone}
            editable={!loading}
          />
        </View>

        {isDriver && <View style={styles.inputGroup}>
          <Text style={styles.label}>Plaka No</Text>
          <TextInput
            style={styles.input}
            placeholder="34 TXX 123"
            placeholderTextColor="#5B6685"
            autoCapitalize="characters"
            value={licensePlate}
            onChangeText={setLicensePlate}
            editable={!loading}
          />
        </View>}

        <View style={styles.inputGroup}>
          <Text style={styles.label}>Şifre Belirleyin (en az 10 karakter)</Text>
          <TextInput
            style={styles.input}
            placeholder="••••••••"
            placeholderTextColor="#5B6685"
            secureTextEntry
            value={password}
            onChangeText={setPassword}
            editable={!loading}
          />
        </View>

        {isDriver && <View style={styles.inputGroup}>
          <Text style={styles.label}>Bağlı Olduğunuz Durak</Text>
          {stationsLoading ? (
            <ActivityIndicator color="#14285A" />
          ) : (
            <View style={styles.pickerContainer}>
              {stations.map(station => (
                <TouchableOpacity 
                  key={station.id} 
                  style={[styles.pickerItem, selectedStationId === station.id && styles.pickerItemActive]}
                  onPress={() => setSelectedStationId(station.id)}
                >
                  <Text style={[styles.pickerItemText, selectedStationId === station.id && styles.pickerItemTextActive]}>
                    {station.name}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          )}
        </View>}

        <TouchableOpacity 
          style={[styles.btn, loading && styles.btnDisabled]} 
          onPress={handleRegister}
          disabled={loading || stationsLoading}
        >
          {loading ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <Text style={styles.btnText}>Kayıt Ol ve Sisteme Gir</Text>
          )}
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F4F6FB' },
  scrollContainer: { padding: 30, paddingBottom: 60 },
  backBtn: { alignSelf: 'flex-start', marginBottom: 20 },
  backBtnText: { color: '#14285A', fontSize: 16, fontWeight: 'bold' },
  title: { fontSize: 32, fontWeight: 'bold', color: '#14285A', textAlign: 'center', marginBottom: 8 },
  subtitle: { fontSize: 16, color: '#5B6685', textAlign: 'center', marginBottom: 30 },
  inputGroup: { marginBottom: 16 },
  label: { color: '#5B6685', fontSize: 13, marginBottom: 8 },
  input: { 
    backgroundColor: '#FFFFFF', color: '#101B3D', padding: 16, 
    borderRadius: 10, fontSize: 16, borderWidth: 1, borderColor: '#D8DEEB' 
  },
  pickerContainer: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  pickerItem: { backgroundColor: '#FFFFFF', padding: 12, borderRadius: 8, borderWidth: 1, borderColor: '#D8DEEB' },
  pickerItemActive: { backgroundColor: '#14285A', borderColor: '#14285A' },
  pickerItemText: { color: '#5B6685' },
  pickerItemTextActive: { color: '#FFFFFF', fontWeight: 'bold' },
  btn: { 
    backgroundColor: '#14285A', padding: 16, borderRadius: 10, 
    alignItems: 'center', marginTop: 20 
  },
  btnDisabled: { opacity: 0.7 },
  btnText: { color: '#FFFFFF', fontSize: 16, fontWeight: 'bold' }
});
