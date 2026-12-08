import PaymentCode from './PaymentCode.jsx';
import { openRazorpayCheckout } from './razorpayCheckout.js';
import CitizenRegistration from './CitizenRegistration.jsx';
﻿import React, { useState } from 'react';

const copy = {
  en: {verifyContacts:'Verify the selected contact before payment.',fee:'Pass fee (₹)', pay:'Collect payment and issue pass', receipt:'Payment receipt', test:'Test payment', paid:'Paid', qr:'Payment receipt QR code', qrError:'Could not display the receipt QR code.', passAmount:'Enter a fee between ₹1 and ₹100,000.', paymentPending:'Payment has not been confirmed. Retry with the same details to check again.', paymentMismatch:'The payment order does not match this application.', paymentUnavailable:'Razorpay is unavailable. Check the payment settings or retry with the same details.', photoRequired:'Upload or capture a JPEG photo before issuing the pass.',invalidPass:'Check the applicant details, mobile number, photo and dates.',
    title:'Citizen passes', name:'Citizen name', from:'Valid from', to:'Valid through', issue:'Issue citizen pass',
    recent:'Recent passes', view:'View pass', print:'Print or save pass', reference:'Pass number', issuer:'Issued by',
    failed:'Pass issuance could not be confirmed. Retry with the same details.', unavailable:'The pass register is unavailable.', pass:'Citizen travel pass'},
  te: {verifyContacts:'చెల్లింపుకు ముందు ఎంచుకున్న మొబైల్ నంబర్ లేదా ఇమెయిల్‌ను ధృవీకరించండి.',fee:'పాస్ రుసుము (₹)', pay:'చెల్లింపు తీసుకుని పాస్ జారీ చేయండి', receipt:'చెల్లింపు రసీదు', test:'పరీక్ష చెల్లింపు', paid:'చెల్లించారు', qr:'చెల్లింపు రసీదు QR కోడ్', qrError:'రసీదు QR కోడ్ చూపలేకపోయాం.', passAmount:'₹1 నుంచి ₹100,000 మధ్య రుసుము ఇవ్వండి.', paymentPending:'చెల్లింపు ఇంకా నిర్ధారించబడలేదు. అవే వివరాలతో మళ్లీ ప్రయత్నించండి.', paymentMismatch:'చెల్లింపు ఆర్డర్ ఈ దరఖాస్తుకు సరిపోలలేదు.', paymentUnavailable:'Razorpay అందుబాటులో లేదు. అవే వివరాలతో మళ్లీ ప్రయత్నించండి.', photoRequired:'పాస్ జారీ చేసే ముందు JPEG ఫోటోను ఎంచుకోండి.',invalidPass:'దరఖాస్తుదారు వివరాలు, మొబైల్ నంబర్, ఫోటో మరియు తేదీలను తనిఖీ చేయండి.',
    title:'పౌరుల ప్రయాణ పాస్‌లు', name:'పౌరుని పేరు', from:'ప్రారంభ తేదీ', to:'చివరి తేదీ', issue:'పాస్ జారీ చేయండి',
    recent:'ఇటీవల జారీ చేసిన పాస్‌లు', view:'పాస్ చూడండి', print:'పాస్ ముద్రించండి లేదా సేవ్ చేయండి', reference:'పాస్ నంబర్', issuer:'జారీ చేసినవారు',
    failed:'పాస్ జారీని నిర్ధారించలేకపోయాం. అవే వివరాలతో మళ్లీ ప్రయత్నించండి.', unavailable:'పాస్‌ల రిజిస్టర్ అందుబాటులో లేదు.', pass:'పౌర ప్రయాణ పాస్'},
};

export default function CitizenPasses({language, passes, issue, routes}) {
  const t = copy[language];
  const today = new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  const [photo,setPhoto] = useState('');
  const [registrationKey,resetRegistration] = useState(0);
  const [starts,setStarts] = useState(today);
  const [selected,setSelected] = useState(null);
  const [busy,setBusy] = useState(false);
  const [failure,setFailure] = useState('');
  const payment = selected?.payment;

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    if (!photo) { setFailure('photoRequired'); return; }
    const channel = data.get('contactMethod');
    const proofs = {[channel]:data.get(channel+'Proof')};
    if (!proofs[channel]) { setFailure('verifyContacts'); return; }
    const details = {
      holder:data.get('holder').trim(),starts,ends:data.get('ends'),
      applicant:{...Object.fromEntries(['guardian','gender','birthDate',channel,'district','mandal','address'].map(key=>[key,data.get(key)])),
        employeeChild:data.has('employeeChild'),photo}
    };
    if (!details.holder) { form.elements.holder.focus(); return; }
    const amountPaise = Math.round(Number(data.get('fee')) * 100);
    setBusy(true); setFailure('');
    try {
      const hash = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([details,amountPaise])));
      const draftKey = 'pass-payment-' + Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('');
      const id = sessionStorage.getItem(draftKey) || crypto.randomUUID();
      sessionStorage.setItem(draftKey,id);
      const payload = {...details,id,amountPaise,proofs};
      const order = await issue('pass-payment',payload);
      let result = order;
      if (!order.pass) {
        if (!order.paid) {
          await openRazorpayCheckout(order,new AbortController().signal);
        }
        result = await issue('citizen-pass',{...payload,orderId:order.razorpay.orderId});
      }
      sessionStorage.removeItem(draftKey);
      setSelected(result.pass);
      form.reset(); setStarts(today); setPhoto(''); resetRegistration(n=>n+1);
    } catch (error) { setFailure(error?.data?.error || error?.message || 'failed'); }
    finally { setBusy(false); }
  }

  return <section className="panel citizen-passes">
    <h3>{t.title}</h3>
    {passes == null && <p role="status">{t.unavailable}</p>}
    <form onSubmit={submit}>
      <fieldset className="registration-layout" disabled={busy || passes == null}>
        <CitizenRegistration key={registrationKey} language={language} routes={routes} today={today} photo={photo} setPhoto={setPhoto} />
        <div className="registration-validity">
        <label>{t.from}<input className="form-input" type="date" value={starts} onChange={e=>setStarts(e.target.value)} required /></label>
        <label>{t.to}<input className="form-input" type="date" name="ends" min={starts} required /></label>
        </div>
        <label>{t.fee}<input className="form-input" name="fee" type="number" min="1" max="100000" step="0.01" required /></label>
        <button className="primary">{t.pay}</button>
      </fieldset>
    </form>
    {failure && <p role="alert">{Object.hasOwn(t,failure) ? t[failure] : t.failed}</p>}
    {selected && <>
    <article className="citizen-pass-card" aria-live="polite">
      <div className="pass-brand"><img src={import.meta.env.BASE_URL + 'gramasetu-brand.webp'} width="44" height="44" alt="" /><div><strong>{language === 'te' ? 'గ్రామసేతు' : 'Gramasetu'}</strong><h3>{t.pass}</h3></div></div>
      <div className="pass-identity">
        {(selected.photo || selected.applicant?.photo) && <img className="issued-portrait" alt={selected.holder} src={selected.photo || selected.applicant.photo} />}
        <div className="pass-holder">
          <strong className={selected.holder.length > 36 ? "long-pass-name" : undefined}>{selected.holder}</strong>
          <dl className="pass-fields">
            <div><dt>{t.from}</dt><dd>{selected.starts}</dd></div>
            <div><dt>{t.to}</dt><dd>{selected.ends}</dd></div>
            <div><dt>{t.issuer}</dt><dd>{selected.issuer}</dd></div>
          </dl>
        </div>
      </div>
      {payment && <section className="pass-payment-receipt">
        <h4>{t.receipt}</h4>
        <p>{payment.mode === 'razorpay-test' ? t.test : t.paid} · ₹{(payment.amountPaise/100).toFixed(2)} · {payment.method}</p>

        <PaymentCode key={selected.id} label={t.qr} error={t.qrError} value={JSON.stringify({
          pass:selected.id, status:payment.mode === 'razorpay-test' ? 'TEST PAYMENT' : 'PAID',
          amount:(payment.amountPaise/100).toFixed(2), currency:payment.currency, method:payment.method, reference:payment.reference
        })} />
      </section>}
      <div className="pass-reference"><span>{t.reference}</span><strong>{selected.id}</strong></div>
    </article>
    <button type="button" className="outline" onClick={()=>window.print()}>{t.print}</button>
    </>}
    {passes?.length > 0 && <details><summary>{t.recent}</summary><ul>
      {passes.map(pass=><li key={pass.id}>{pass.holder} · {pass.starts} – {pass.ends} <button type="button" className="outline" onClick={()=>setSelected(pass)}>{t.view}</button></li>)}
    </ul></details>}
  </section>;
}
