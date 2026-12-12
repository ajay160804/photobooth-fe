export const BACKEND_BASE = (import.meta.env.VITE_API_BASE_URL || '/photobooth-be').replace(/\/+$/, '');
export const API_INDEX = `${BACKEND_BASE}/index.php`;
