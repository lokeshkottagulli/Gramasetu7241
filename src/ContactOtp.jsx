import React, {useState} from 'react';
import {edgeHeaders} from './supabaseClient.js';

export default function ContactOtp({channel, language}) {
  const sms = channel === 'mobile';
  const te = language === 'te';
  const [value, setValue] = useState('');
  const [code, setCode] = useState('');
  const [stage, setStage] = useState('entry');
  const [proof, setProof] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const label = sms ? (te ? 'మొబైల్ నంబర్ (+91)' : 'Mobile number (+91)') : (te ? 'ఇమెయిల్' : 'Email address');

  async function requestCode(check) {
    const contact = sms ? {phone:'+91'+value} : {email:value.trim().toLowerCase()};
    setBusy(true);
    setError('');
    try {
      const base = import.meta.env.VITE_SUPABASE_URL?.trim();
      if (!base || !edgeHeaders().apikey) {
        setError(te?'Supabase ప్రాజెక్ట్ URL మరియు పబ్లిషబుల్ కీని సెట్ చేయండి.':'Set the Supabase project URL and publishable key.');
        return;
      }
      const response = await fetch(base.replace(/\/$/,'') + '/auth/v1/' + (check ? 'verify' : 'otp'), {
        method:'POST', headers:{...edgeHeaders(),'Content-Type':'application/json'},
        body:JSON.stringify(check ? {...contact, token:code, type:sms?'sms':'email'} : contact)
      });
      if (!response.ok) {
        const problem = await response.json().catch(()=>({}));
        if (response.status === 429) setError(te?'కొద్దిసేపు ఆగి మళ్లీ ప్రయత్నించండి.':'Too many requests. Wait before requesting another code.');
        else if (problem.error_code === 'phone_provider_disabled') setError(te?'Supabase Authలో ఫోన్ ప్రొవైడర్‌ను ప్రారంభించండి.':'Enable the phone provider in Supabase Auth to send SMS codes.');
        else setError(problem.msg || problem.message || (te?'ధృవీకరణ అభ్యర్థన విఫలమైంది.':'The verification request failed.'));
        return;
      }
      if (check) {
        const session = await response.json();
        if (!session.access_token) throw Error();
        setProof(session.access_token);
      }
      setStage(check ? 'verified' : 'sent');
    } catch {
      setError(te?'ధృవీకరణ సేవ అందుబాటులో లేదు. నెట్‌వర్క్ మరియు Supabase ప్రాజెక్ట్ URL తనిఖీ చేయండి.':'Cannot reach the verification service. Check the network connection and the Supabase project URL.');
    } finally { setBusy(false); }
  }
  return <div className="contact-otp">
    <label>{label} *<input className="form-input" name={channel} type={sms?'tel':'email'} required
      readOnly={busy} pattern={sms?'[6-9][0-9]{9}':undefined} maxLength={sms?10:254} value={value}
      onChange={e=>{setValue(e.target.value);setProof('');setStage('entry');setError('');setCode('');}} /></label>
    {stage !== 'verified' && <button type="button" disabled={busy || !(sms?/^[6-9]\d{9}$/:/^[^\s@]+@[^\s@]+\.[^\s@]+$/).test(value)}
      onClick={()=>requestCode(false)}>{stage==='sent'?(te?'మళ్లీ పంపండి':'Resend code'):(te?'కోడ్ పంపండి':'Send code')}</button>}
    {stage==='sent' && <><label>{te?'ధృవీకరణ కోడ్':'Verification code'}<input inputMode="numeric" autoComplete="one-time-code" value={code}
      onChange={e=>setCode(e.target.value)} /></label><button type="button" disabled={busy || !/^\d{6,10}$/.test(code)} onClick={()=>requestCode(true)}>{te?'ధృవీకరించండి':'Verify code'}</button></>}
    {proof && <small role="status">{te?'ధృవీకరించబడింది':'Verified'}</small>}
    {error && <small role="alert">{error}</small>}
    <input type="hidden" name={channel+'Proof'} value={proof}/>
  </div>;
}
