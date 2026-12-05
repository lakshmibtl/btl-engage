'use client';

const listeners = new Set();
let seq = 0;

function emit(toast) {
  listeners.forEach((fn) => {
    try { fn(toast); } catch (e) { /* ignore */ }
  });
}

export function subscribeToasts(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function showToast(message, type = 'info', ms = 3500) {
  const text = String(message || '').trim();
  if (!text) return;
  emit({ id: ++seq, message: text, type, ms });
}

export const toast = {
  success: (message) => showToast(message, 'success'),
  error: (message) => showToast(message, 'error', 5000),
  info: (message) => showToast(message, 'info'),
  warning: (message) => showToast(message, 'warning', 4500),
};

export function apiErrorMessage(errJson, fallback = 'Request failed') {
  if (!errJson) return fallback;
  if (typeof errJson === 'string') return errJson;
  return (
    errJson.errors?.[0]?.detail ||
    errJson.errors?.[0]?.title ||
    errJson.error ||
    errJson.message ||
    fallback
  );
}
