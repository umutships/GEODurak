// Demo mode is opt-in (EXPO_PUBLIC_DEMO_MODE=true); it never changes behaviour otherwise.
export const DEMO_MODE = process.env.EXPO_PUBLIC_DEMO_MODE === 'true';
export const DEMO_POS = {
  latitude: Number(process.env.EXPO_PUBLIC_DEMO_LAT) || 41.0369,
  longitude: Number(process.env.EXPO_PUBLIC_DEMO_LNG) || 28.9850,
};
