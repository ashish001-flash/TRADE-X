import axios from 'axios';

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || '/api',
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
  },
});

export function extractApiError(error, fallback = 'Request failed') {
  return (
    error?.response?.data?.error?.message ||
    error?.message ||
    fallback
  );
}

export default api;
