export const testCheckoutFragment = '#test-checkout=';

let scriptPromise;

function loadCheckout() {
  if (window.Razorpay) return Promise.resolve(window.Razorpay);
  scriptPromise ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.onload = () => window.Razorpay ? resolve(window.Razorpay) : reject(new Error('Checkout missing'));
    script.onerror = () => reject(new Error('Checkout script failed'));
    document.head.append(script);
  }).catch(error => {
    scriptPromise = undefined;
    throw error;
  });
  return scriptPromise;
}

export async function openRazorpayCheckout(order, signal) {
  const Razorpay = await loadCheckout();
  signal.throwIfAborted();
  return new Promise(resolve => {
    const checkout = new Razorpay({
      key: order.razorpay.key,
      order_id: order.razorpay.orderId,
      amount: order.amountPaise,
      currency: 'INR',
      name: 'Gramasetu',
      description: order.purpose === 'citizen-pass' ? (order.mode === 'razorpay-live' ? 'Citizen pass' : 'Test citizen pass') : order.purpose === 'card-recharge' ? (order.mode === 'razorpay-live' ? 'Card recharge' : 'Test card recharge') : order.mode === 'razorpay-live' ? 'Bus fare' : 'Test bus fare',
      config: {
        display: {
          blocks: {
            upi_first: { name: 'UPI', instruments: [{ method: 'upi' }] },
          },
          sequence: ['block.upi_first'],
          preferences: { show_default_blocks: true },
        },
      },
      handler: resolve,
      modal: { ondismiss: () => resolve() },
    });
    checkout.open();
  });
}
