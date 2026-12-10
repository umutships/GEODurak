// On a physical phone set EXPO_PUBLIC_API_URL to the computer's LAN address.
const API_URL = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:3000';

export default API_URL;
