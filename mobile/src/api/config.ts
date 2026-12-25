// Central API configuration. Never put secrets here — only the public base URL.
// Override with EXPO_PUBLIC_API_URL at build time (see .env.example).
export const API_URL = (process.env.EXPO_PUBLIC_API_URL || 'https://snake-store-drab.vercel.app').replace(/\/+$/, '');

export const EAS_PROJECT_ID =
  process.env.EXPO_PUBLIC_EAS_PROJECT_ID || '';
