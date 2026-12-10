import { useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

const KEY = 'theme_mode';

export const PALETTES = {
  light: {
    bg: '#F4F6FB', card: '#FFFFFF', text: '#101B3D', sub: '#5B6685', border: '#D8DEEB',
    primary: '#14285A', onPrimary: '#FFFFFF', input: '#F4F6FB', accent: '#2E6BFF',
    danger: '#C62828', success: '#2E9E57', overlay: 'rgba(16,27,61,0.12)', statusBar: 'dark-content',
  },
  dark: {
    bg: '#0B1330', card: '#141F45', text: '#EAF0FF', sub: '#9AA8CC', border: '#27366B',
    primary: '#2E6BFF', onPrimary: '#FFFFFF', input: '#0E1838', accent: '#5C8DFF',
    danger: '#FF6B6B', success: '#4CD08A', overlay: 'rgba(0,0,0,0.35)', statusBar: 'light-content',
  },
};

let mode = 'light';
const listeners = new Set();

// Restore the saved choice; a storage failure just keeps the light theme.
AsyncStorage.getItem(KEY).then((saved) => {
  if (saved === 'dark' || saved === 'light') { mode = saved; listeners.forEach((fn) => fn(mode)); }
}).catch(() => {});

export function setThemeMode(next) {
  mode = next === 'dark' ? 'dark' : 'light';
  listeners.forEach((fn) => fn(mode));
  AsyncStorage.setItem(KEY, mode).catch(() => {});
}

export function useTheme() {
  const [current, setCurrent] = useState(mode);
  useEffect(() => {
    listeners.add(setCurrent);
    setCurrent(mode);
    return () => { listeners.delete(setCurrent); };
  }, []);
  return { mode: current, colors: PALETTES[current], toggle: () => setThemeMode(current === 'dark' ? 'light' : 'dark') };
}
