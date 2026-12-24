import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';

Object.assign(process.env, {
  PAYMENT_MODE:'razorpay-test', RAZORPAY_TEST_KEY_ID:'rzp_test_example',
  RAZORPAY_TEST_KEY_SECRET:'fixture', ONBOARD_DATABASE:':memory:',
});
const {handleCheckout} = await import('../server/checkout.js');
const {recentPassengerBookings} = await import('../server/onboard.js');

async function submit(amountPaise=1500) {
  const trip = {routeId:'ASR-01', from:'Paderu RTC Complex', to:'Araku', passengers:1,
    amountPaise, passengerDetails:[{name:'Sample',age:23}]};
  const req = Readable.from([Buffer.from(JSON.stringify(trip))]);
  req.method='POST';
  req.headers={'content-type':'application/json','sec-fetch-site':'same-origin'};
  req.socket={remoteAddress:'127.0.0.1'};
  const res={writeHead(status){this.status=status;return this},end(body){this.body=JSON.parse(body)}};
  await handleCheckout(req,res,'/api/checkout/orders');
  return res;
}

test('Paderu to Araku checkout handles rejected credentials and retry',async t=>{
  const provider=t.mock.method(globalThis,'fetch',async()=>new Response(null,{status:401}));
  assert.equal((await submit(100)).body.error,'fareChanged');
  assert.equal(provider.mock.callCount(),0);
  const failed=await submit();
  assert.equal(failed.status,503);
  assert.deepEqual(failed.body,{error:'razorpayTestAuthFailed'});
  assert.equal(recentPassengerBookings().length,0);
  provider.mock.mockImplementation(async(_,options)=>{
    const order=JSON.parse(options.body);
    assert.equal(order.amount,1500);
    assert.equal(order.currency,'INR');
    return Response.json({...order,id:'order_sample'});
  });
  const success=await submit();
  assert.equal(success.status,201);
  assert.equal(success.body.razorpay.orderId,'order_sample');
  assert.equal(success.body.status,'pending');
  assert.equal(recentPassengerBookings().length,1);
});
