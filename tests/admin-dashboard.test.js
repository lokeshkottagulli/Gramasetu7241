import test from 'node:test';
import assert from 'node:assert/strict';
import {handleStaffRequest} from '../supabase/functions/admin-api/handler.ts';
import * as store from '../server/onboard.js';

process.env.ONBOARD_DATABASE = ':memory:';
const local = {...store, fleet:store.localFleet};
const order = {reference:'test', route_id:'ASR-01', passengers:1, payment_status:'paid',
  amount_paise:3000, updated_at:'2026-11-01', boarding_stop:'A', destination_stop:'B',
  order_passengers:[{passenger_index:0,passenger_name:'Sample',age:31}]};

function request(action, body, role='admin') {
  const client = {
    auth:{getUser:async token => ({data:{user:token === 'proof'
      ? {email:'test@example.org',email_confirmed_at:'2026-01-01'} : {id:'staff'}}})},
    from(table) {
      const result = {
        staff_profiles:{data:{username:'tester',role}},
        fare_orders:{data:[order]}, fleet_buses:{data:[],count:0},
        citizen_passes:{error:{code:'PGRST205'}},
      }[table];
      return {...result,select(){return this},order(){return this},eq(){return this},not(){return this},
        limit(){return this},maybeSingle(){return table==='fleet_buses'?{data:null}:result}};
    },
  };
  const req = new Request('http://localhost/api/admin-api/'+action,{
    method:body?'POST':'GET',headers:{authorization:'Bearer staff'},body:JSON.stringify(body),
  });
  return handleStaffRequest(req,()=>client,'','',key=>({RAZORPAY_TEST_KEY_ID:'rzp_test_sample',RAZORPAY_TEST_KEY_SECRET:'sample'})[key],local);
}

test('admin registers and orders respect staff roles',async()=>{
  const data = await (await request('overview')).json();
  assert.deepEqual(data.passengerBookings[0].details,[{name:'Sample',age:31}]);
  assert.equal(data.orders[0].payment,'paid');
  assert.equal(data.orders[0].order_passengers,undefined);
  assert.equal(data.fleet.length,11);
  for(const role of ['finance','operations']){
    const limited = await (await request('overview',undefined,role)).json();
    assert.equal(limited.passengerBookings,undefined);
    assert.equal(limited.citizenPasses,undefined);
    assert.equal((await request('pass-payment',{},role)).status,403);
  }
});

test('local bus edits persist and respect permissions and capacity',async()=>{
  assert.equal((await request('fleet',{id:'C',passengers:1},'finance')).status,403);
  assert.equal((await request('fleet',{id:'C',passengers:53})).status,400);
  await request('fleet',{id:'C',passengers:7});
  await request('fleet',{id:'C',status:'maintenance'});
  const bus = (await (await request('overview')).json()).fleet[2];
  assert.equal(bus.passengers,7);
  assert.equal(bus.status,'maintenance');
});

test('pass requires contact verification and captured payment, then appears once',async t=>{
  const body = {id:crypto.randomUUID(),holder:'Test',starts:'2026-01-01',ends:'2026-02-01',amountPaise:5000,
    applicant:{guardian:'Sample',gender:'other',birthDate:'2000-01-01',employeeChild:false,
      email:'test@example.org',district:'Test',mandal:'Test',address:'Sample',photo:'data:image/jpeg;base64,/9j/AA=='}};
  assert.equal((await request('pass-payment',body)).status,403);
  body.proofs={email:'proof'};
  let paymentOrder;
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    if(options.body) paymentOrder={...JSON.parse(options.body),id:'order_123'};
    if(url.endsWith('/payments')) return Response.json({items:[{order_id:'order_123',status:'captured',amount:5000,currency:'INR',id:'pay_123',method:'upi'}]});
    return Response.json(url.includes('?')?{items:[]}:paymentOrder);
  });
  assert.equal((await request('pass-payment',body)).status,200);
  body.orderId='order_123';
  assert.equal((await request('citizen-pass',body)).status,402);
  Object.assign(paymentOrder,{status:'paid',amount_paid:5000});
  for(let i=0;i<2;i++) assert.equal((await request('citizen-pass',body)).status,200);
  const result=await (await request('overview')).json();
  assert.equal(result.citizenPasses.length,1);
  assert.equal(result.citizenPasses[0].payment.reference,'pay_123');
});
