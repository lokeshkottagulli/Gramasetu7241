import { api, loadOptions } from './checkoutApi.js';
import { journal, updateJournal } from './boarding.js';
import { openRazorpayCheckout } from './razorpayCheckout.js';

export async function rechargeCard(card, amount, route) {
  if (!navigator.locks) throw Error('Open this terminal over HTTPS to record rides safely.');
  return navigator.locks.request('gramasetu-card-recharge', {ifAvailable:true}, async lock => {
    if (!lock) throw Error('A recharge is already open.');
    let pending = journal().pendingRecharge;
    if (!pending) {
      if (!/^[A-Z0-9-]{3,32}$/.test(card)) throw Error('Enter a card ID of 3–32 letters, digits or hyphens.');
      if (!Number.isInteger(amount) || amount < 1 || amount > 5000) throw Error('Enter a recharge between ₹1 and ₹5,000.');
      const reference = crypto.randomUUID();
      const signal = AbortSignal.timeout(12000);
      // The local Vite server hosts the checkout API alongside the terminal.
      const local = ['localhost','127.0.0.1'].includes(location.hostname);
      const options = local ? await api('node','options',null,signal) : await loadOptions(null,signal);
      if (!['razorpay-test','razorpay-live'].includes(options.mode)) throw Error('Razorpay is unavailable.');
      const backend = local ? 'node' : options.backend;
      const order = await api(backend,'recharge-order',{card,amount,reference},signal);
      pending = {card,amount,route,reference,backend,order};
      await updateJournal(data => { data.pendingRecharge = pending; });
    }
    const {order, backend, reference} = pending;
    const verify = () => api(backend,'recharge-status',{
      card:pending.card,amount:pending.amount,reference,orderId:order.razorpay.orderId,
    },AbortSignal.timeout(12000));
    let result = await verify();
    if (result.status !== 'paid') {
      const proof = await openRazorpayCheckout(order,new AbortController().signal);
      result = await verify();
      if (!proof && result.status !== 'paid') {
        // Keep the original order available if capture arrives after dismissal.
        throw Error('Payment incomplete. Resume your recharge to check or pay.');
      }
      for (const delay of [1000,2000,4000]) {
        if (result.status === 'paid') break;
        await new Promise(resolve => setTimeout(resolve,delay));
        result = await verify();
      }
    }
    if (result.status !== 'paid' || result.card !== pending.card || result.amount !== pending.amount ||
        result.reference !== reference) throw Error('Payment is pending. Resume your recharge to check again.');
    return updateJournal(data => {
      if (!data.events.some(event => event.id === reference)) {
        data.cards[result.card] = (data.cards[result.card] || 0) + result.amount;
        data.events.push({id:reference,time:Date.now(),type:'recharge',route:pending.route,amount:result.amount});
      }
      if (data.pendingRecharge?.reference === reference) delete data.pendingRecharge;
    });
  });
}
