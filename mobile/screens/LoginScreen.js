import React, { useState } from 'react';
import { StyleSheet, View, Text, TextInput, TouchableOpacity, ActivityIndicator, Alert, SafeAreaView } from 'react-native';
import { showAlert } from '../src/services/alert';
import API_URL from '../config';


export default function LoginScreen({ onLogin, onRegister }) {
  const [role, setRole] = useState('driver'); // 'passenger' | 'driver' | 'admin'
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  const handleLogin = async () => {
    if (!phone || !password) {
      showAlert('Hata', 'Lütfen telefon ve şifre girin');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch(`${API_URL}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone, password }),
      });

      const data = await res.json();
      
      if (!res.ok) {
        throw new Error(data.message || 'Giriş yapılamadı');
      }

      if (data.role !== role) {
        throw new Error('Bu hesap seçtiğiniz giriş türüne ait değil');
      }

      onLogin(data);
    } catch (e) {
      showAlert('Giriş Başarısız', e.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.formContainer}>
        <Text style={styles.title}>🚕 GeoDurak</Text>
        <Text style={styles.subtitle}>Giriş Yap</Text>

        <View style={styles.roleTabs}>
          <TouchableOpacity 
            style={[styles.roleTab, role === 'passenger' && styles.roleTabActive]}
            onPress={() => setRole('passenger')}
          >
            <Text style={role === 'passenger' ? styles.roleTabTextActive : styles.roleTabText}>Yolcu</Text>
          </TouchableOpacity>
          <TouchableOpacity 
            style={[styles.roleTab, role === 'driver' && styles.roleTabActive]}
            onPress={() => setRole('driver')}
          >
            <Text style={role === 'driver' ? styles.roleTabTextActive : styles.roleTabText}>Sürücü</Text>
          </TouchableOpacity>
          <TouchableOpacity 
            style={[styles.roleTab, role === 'admin' && styles.roleTabActive]}
            onPress={() => setRole('admin')}
          >
            <Text style={role === 'admin' ? styles.roleTabTextActive : styles.roleTabText}>Yönetici</Text>
          </TouchableOpacity>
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

        <View style={styles.inputGroup}>
          <Text style={styles.label}>Şifre</Text>
          <View style={styles.passwordContainer}>
            <TextInput
              style={styles.passwordInput}
              placeholder="••••••••"
              placeholderTextColor="#5B6685"
              secureTextEntry={!showPassword}
              value={password}
              onChangeText={setPassword}
              editable={!loading}
            />
            <TouchableOpacity onPress={() => setShowPassword(!showPassword)} style={styles.eyeBtn}>
              <Text style={{color: '#5B6685'}}>{showPassword ? 'Gizle' : 'Göster'}</Text>
            </TouchableOpacity>
          </View>
        </View>

        <TouchableOpacity 
          style={[styles.btn, loading && styles.btnDisabled]} 
          onPress={handleLogin}
          disabled={loading}
        >
          {loading ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <Text style={styles.btnText}>{role === 'admin' ? 'Yönetici Olarak Giriş Yap' : 'Giriş Yap'}</Text>
          )}
        </TouchableOpacity>
        
        {role !== 'admin' && (
          <TouchableOpacity style={{marginTop: 24, alignItems: 'center'}} onPress={() => onRegister(role)}>
            <Text style={{color: '#5B6685', fontSize: 14}}>Hesabınız yok mu? <Text style={{color: '#14285A', fontWeight: 'bold'}}>Kayıt Ol</Text></Text>
          </TouchableOpacity>
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F4F6FB', justifyContent: 'center' },
  formContainer: { padding: 30 },
  title: { fontSize: 32, fontWeight: 'bold', color: '#14285A', textAlign: 'center', marginBottom: 8 },
  subtitle: { fontSize: 16, color: '#5B6685', textAlign: 'center', marginBottom: 20 },
  roleTabs: { flexDirection: 'row', backgroundColor: '#FFFFFF', borderRadius: 10, padding: 4, marginBottom: 24, borderWidth: 1, borderColor: '#D8DEEB' },
  roleTab: { flex: 1, paddingVertical: 12, alignItems: 'center', borderRadius: 8 },
  roleTabActive: { backgroundColor: '#14285A' },
  roleTabText: { color: '#5B6685', fontWeight: 'bold' },
  roleTabTextActive: { color: '#FFFFFF', fontWeight: 'bold' },
  inputGroup: { marginBottom: 20 },
  label: { color: '#5B6685', fontSize: 13, marginBottom: 8 },
  input: { 
    backgroundColor: '#FFFFFF', color: '#101B3D', padding: 16, 
    borderRadius: 10, fontSize: 16, borderWidth: 1, borderColor: '#D8DEEB' 
  },
  passwordContainer: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: '#FFFFFF', borderRadius: 10, borderWidth: 1, borderColor: '#D8DEEB' 
  },
  passwordInput: { flex: 1, color: '#101B3D', padding: 16, fontSize: 16 },
  eyeBtn: { padding: 16 },
  btn: { 
    backgroundColor: '#14285A', padding: 16, borderRadius: 10, 
    alignItems: 'center', marginTop: 10 
  },
  btnDisabled: { opacity: 0.7 },
  btnText: { color: '#FFFFFF', fontSize: 16, fontWeight: 'bold' }
});
