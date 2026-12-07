export async function razorpayRequest(key: string, secret: string, path: string, body?: Record<string, unknown>) {
  const credentials = btoa(`${key}:${secret}`);
  const response = await fetch(`https://api.razorpay.com/v1/${path}`, {
    method: body ? 'POST' : 'GET',
    headers: {
      Authorization: `Basic ${credentials}`,
      Accept: 'application/json',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    redirect: 'error',
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error(`Razorpay API HTTP ${response.status}`);
  return response.json();
}
