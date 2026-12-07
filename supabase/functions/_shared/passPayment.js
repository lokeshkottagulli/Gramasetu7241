export async function passPayment(action, pass, body, setting, request) {
  const fail = (status,error) => ({status,body:{error},payment:null});
  const amount = body.amountPaise;
  if (!Number.isSafeInteger(amount) || amount < 100 || amount > 10000000) return fail(400,'passAmount');
  const mode = setting('PAYMENT_MODE') || 'razorpay-test';
  if (!['razorpay-test','razorpay-live'].includes(mode)) return fail(503,'paymentUnavailable');
  const live = mode === 'razorpay-live';
  const prefix = live ? 'RAZORPAY_LIVE_' : 'RAZORPAY_TEST_';
  const key = setting(prefix+'KEY_ID')?.trim();
  const secret = setting(prefix+'KEY_SECRET')?.trim();
  if (!key?.startsWith(live ? 'rzp_live_' : 'rzp_test_') || !secret) return fail(503,'paymentUnavailable');

  // The receipt binds an order to one pass, its issuer, applicant details and fee.
  const bytes = new TextEncoder().encode(JSON.stringify([pass,amount]));
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
  const receipt = 'pass_' + Array.from(digest.slice(0,16), n=>n.toString(16).padStart(2,'0')).join('');
  const lookup = async () => (await request(key,secret,'orders?receipt='+receipt)).items.find(o=>o.receipt === receipt);
  try {
    let order;
    if (action === 'pass-payment') {
      order = await lookup();
      if (!order) {
        try {
          order = await request(key,secret,'orders',{amount,currency:'INR',receipt,notes:{purpose:'citizen-pass'}});
        } catch {
          order = await lookup();
        }
      }
    } else {
      if (typeof body.orderId !== 'string' || !/^order_[A-Za-z0-9]+$/.test(body.orderId)) return fail(402,'paymentPending');
      order = await request(key,secret,'orders/'+body.orderId);
    }
    if (!order || !/^order_[A-Za-z0-9]+$/.test(order.id) || order.receipt !== receipt ||
        order.currency !== 'INR' || order.amount !== amount) return fail(409,'paymentMismatch');
    if (action === 'pass-payment') {
      return {status:200,payment:null,body:{mode,purpose:'citizen-pass',amountPaise:amount,paid:order.status === 'paid',razorpay:{key,orderId:order.id}}};
    }
    if (order.status !== 'paid' || order.amount_paid !== amount) return fail(402,'paymentPending');
    const payments = await request(key,secret,'orders/'+order.id+'/payments');
    const captured = payments.items.find(p=>p.order_id === order.id && p.status === 'captured' &&
      p.amount === amount && p.currency === 'INR' && !p.amount_refunded && /^pay_[A-Za-z0-9]+$/.test(p.id));
    if (!captured) return fail(402,'paymentPending');
    return {status:200,body:{},payment:{mode,amountPaise:amount,currency:'INR',method:captured.method,reference:captured.id}};
  } catch {
    return fail(503,'paymentUnavailable');
  }
}
