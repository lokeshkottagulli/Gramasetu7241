export async function handleRecharge(action, body, config, provider) {
  if (!['razorpay-test', 'razorpay-live'].includes(config.mode) || !config.key) {
    return [503, {error: 'Razorpay is unavailable.'}];
  }
  const {card, amount, reference} = body;
  if (typeof card !== 'string' || !/^[A-Z0-9-]{3,32}$/.test(card) ||
      !Number.isInteger(amount) || amount < 1 || amount > 5000 ||
      typeof reference !== 'string' || !/^[0-9a-f-]{36}$/.test(reference)) {
    return [400, {error:'Invalid card recharge.'}];
  }
  const amountPaise = amount * 100;
  const receipt = 'RC' + reference.replaceAll('-', '');
  if (action === 'recharge-order') {
    const order = await provider('orders', {
      amount: amountPaise, currency: 'INR', receipt, notes: { purpose: 'card-recharge', card },
    });
    if (!/^order_[a-zA-Z0-9]+$/.test(order.id) || order.amount !== amountPaise ||
        order.currency !== 'INR' || order.receipt !== receipt) throw Error('Invalid provider order');
    return [200, {mode:config.mode, purpose:'card-recharge', amountPaise, razorpay:{key:config.key,orderId:order.id}}];
  }
  if (!/^order_[a-zA-Z0-9]+$/.test(body.orderId)) return [400,{error:'Invalid order.'}];
  const order = await provider('orders/' + body.orderId);
  if (order.id !== body.orderId || order.receipt !== receipt || order.amount !== amountPaise ||
      order.currency !== 'INR' || order.notes?.card !== card || order.notes?.purpose !== 'card-recharge') {
    return [409,{error:'Recharge details do not match.'}];
  }
  const payments = await provider('orders/' + body.orderId + '/payments');
  const paid = payments.items.some(p => p.order_id === order.id && p.currency === 'INR' &&
    p.amount === amountPaise && p.status === 'captured' && !p.amount_refunded);
  return [200,{status:paid ? 'paid' : 'pending',card,amount,reference}];
}
