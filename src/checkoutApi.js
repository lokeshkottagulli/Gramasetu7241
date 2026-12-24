import { invokeEdgeJson, supabase, supabaseConfigured } from './supabaseClient.js';

export async function api(backend, path, body, signal) {
  if (backend === 'supabase') {
    const { data: sessionData } = path === 'orders' && supabase
      ? await supabase.auth.getSession() : { data: null };
    const accessToken = sessionData?.session?.access_token ?? '';
    return invokeEdgeJson('checkout-api', path, {
      method: body ? 'POST' : 'GET',
      body,
      accessToken,
      signal,
    });
  }

  const response = await fetch('/api/checkout/' + path, body ? {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  } : { signal });
  if (!response.headers.get('content-type')?.includes('application/json')) {
    throw new Error('Checkout API unavailable');
  }
  const data = await response.json();
  if (!response.ok) throw new Error(data.error ?? 'Checkout API unavailable');
  return data;
}

export function checkoutBackend(order) {
  if (order?.backend) return order.backend;
  // Older Node test, demo, and UPI orders use signed tokens with a separator.
  if (order?.token?.includes('.')) return 'node';
  if (!order && import.meta.env.VITE_NODE_LIVE_CHECKOUT === 'true') return 'node';
  return supabaseConfigured ? 'supabase' : 'node';
}

async function fetchOptions(backend, signal) {
  const requestSignal = backend === 'supabase'
    ? AbortSignal.any([signal, AbortSignal.timeout(4000)]) : signal;
  const data = await api(backend, 'options', null, requestSignal);
  if (import.meta.env.VITE_NODE_LIVE_CHECKOUT === 'true' && backend === 'node' && data?.mode !== 'razorpay-live') {
    throw new Error('unavailable');
  }
  if (!data?.mode || !data.fares || !Object.keys(data.fares).length) {
    throw new Error('unavailable');
  }
  return { ...data, backend };
}

export async function loadOptions(activeOrder, signal) {
  const backend = checkoutBackend(activeOrder);
  try {
    return await fetchOptions(backend, signal);
  } catch (error) {
    if (activeOrder || backend !== 'supabase' || signal.aborted) throw error;
    const fallback = await fetchOptions('node', signal);
    // A service outage must not turn a configured checkout into simulated payments.
    if (fallback.mode === 'demo') throw error;
    return fallback;
  }
}

