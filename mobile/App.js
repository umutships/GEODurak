import React, { useEffect, useState } from 'react';
import { View, ActivityIndicator, StatusBar } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import LoginScreen from './screens/LoginScreen';
import RegisterScreen from './screens/RegisterScreen';
import DriverScreen from './screens/DriverScreen';
import AdminScreen from './screens/AdminScreen';
import PassengerScreen from './screens/PassengerScreen';
import { refreshSession, saveTokens, logoutSession, onSessionExpired } from './src/services/session';

export default function App() {
  const [user, setUser] = useState(null); // { role, accessToken }
  const [authLoading, setAuthLoading] = useState(true);
  const [authView, setAuthView] = useState('login'); // 'login' or 'register'
  const [registerRole, setRegisterRole] = useState('driver');

  useEffect(() => {
    onSessionExpired(() => { setUser(null); setAuthView('login'); });
    checkToken();
  }, []);

  const checkToken = async () => {
    try {
      const data = await refreshSession();
      if (data) setUser({ role: data.role, accessToken: data.accessToken, userId: data.userId });
    } catch (e) {
      console.log('Token check error', e);
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLogin = async (data) => {
    await saveTokens(data);
    setUser({ role: data.role, accessToken: data.accessToken, userId: data.userId });
  };

  const handleLogout = async () => {
    try {
      await logoutSession();
    } catch (error) {
      console.warn('Backend logout failed; local tokens were cleared.', error);
    } finally {
      setUser(null);
      setAuthView('login');
    }
  };

  if (authLoading) {
    return (
      <View style={{ flex: 1, backgroundColor: '#F4F6FB', justifyContent: 'center', alignItems: 'center' }}>
        <ActivityIndicator size="large" color="#14285A" />
      </View>
    );
  }

  if (!user) {
    return (
      <>
        <StatusBar barStyle="dark-content" backgroundColor="#F4F6FB" />
        {authView === 'register'
          ? <RegisterScreen role={registerRole} onLogin={handleLogin} onBackToLogin={() => setAuthView('login')} />
          : <LoginScreen onLogin={handleLogin} onRegister={(role) => { setRegisterRole(role); setAuthView('register'); }} />}
      </>
    );
  }

  if (user.role === 'admin') {
    return <AdminScreen onLogout={handleLogout} />;
  }

  if (user.role === 'passenger') {
    return <PassengerScreen onLogout={handleLogout} />;
  }

  return <DriverScreen onLogout={handleLogout} userId={user.userId} />;
}
