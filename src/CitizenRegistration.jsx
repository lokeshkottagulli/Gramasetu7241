import React, {useEffect, useRef, useState} from 'react';
import ContactOtp from './ContactOtp.jsx';
import {UserRound} from 'lucide-react';

const words = {
  en: {applicant:'Applicant details', photo:'Applicant photo', name:'Full name', guardian:"Father’s / guardian’s name", gender:'Gender', choose:'Select', female:'Female',male:'Male',other:'Other',birth:'Date of birth',employee:'Is employee child', upload:'Upload photo',capture:'Capture photo',hint:'JPEG under 1 MB. Portrait size 3.5 × 4.5 cm.',bad:'Choose a readable JPEG image smaller than 1 MB.',mobile:'Mobile number',proofs:'Proofs',residence:'Residential address',district:'District',mandal:'Mandal',address:'Address'},
  te: {applicant:'దరఖాస్తుదారు వివరాలు',photo:'దరఖాస్తుదారు ఫోటో',name:'పూర్తి పేరు',guardian:'తండ్రి / సంరక్షకుని పేరు',gender:'లింగం',choose:'ఎంచుకోండి',female:'స్త్రీ',male:'పురుషుడు',other:'ఇతరులు',birth:'పుట్టిన తేదీ',employee:'ఉద్యోగి సంతానం',upload:'ఫోటో ఎంచుకోండి',capture:'ఫోటో తీయండి',hint:'1 MB కంటే చిన్న JPEG. ఫోటో పరిమాణం 3.5 × 4.5 సెం.మీ.',bad:'1 MB కంటే చిన్న JPEG ఫోటోను ఎంచుకోండి.',mobile:'మొబైల్ నంబర్',proofs:'ఆధారాలు',residence:'నివాస చిరునామా',district:'జిల్లా',mandal:'మండలం',address:'చిరునామా'}
};

async function portrait(file) {
  if (!file || file.size >= 1000000 || file.type !== 'image/jpeg') throw Error();
  const image = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    canvas.width=280; canvas.height=360;
    const scale = Math.max(canvas.width/image.width,canvas.height/image.height);
    const width=image.width*scale, height=image.height*scale;
    canvas.getContext('2d').drawImage(image,(280-width)/2,(360-height)/2,width,height);
    return canvas.toDataURL('image/jpeg',0.8);
  } finally { image.close(); }
}

export default function CitizenRegistration({language, routes, today, photo, setPhoto, children}) {
  const t=words[language];
  const [channel,setChannel]=useState('mobile');
  const [district,setDistrict]=useState('');
  const [error,setError]=useState(false);
  const sequence=useRef(0), upload=useRef(null), camera=useRef(null);
  useEffect(()=>()=>{sequence.current++;},[]);
  async function pick(event) {
    const file=event.target.files[0];
    if (!file) return;
    event.target.value='';
    const id=++sequence.current;
    setPhoto(''); setError(false);
    try { const value=await portrait(file); if (sequence.current===id) setPhoto(value); }
    catch { if(sequence.current===id) setError(true); }
  }
  return <>
    <fieldset className="registration-group applicant-info">
      <legend>{t.applicant}</legend>
      <label>{t.name} *<input className="form-input" name="holder" maxLength={100} required /></label>
      <label>{t.guardian} *<input className="form-input" name="guardian" maxLength={100} required /></label>
      <label>{t.gender} *<select name="gender" defaultValue="" required><option value="">{t.choose}</option>{['female','male','other'].map(k=><option key={k} value={k}>{t[k]}</option>)}</select></label>
      <label>{t.birth} *<input type="date" name="birthDate" max={today} required /></label>
      <label className="pass-consent"><input type="checkbox" name="employeeChild" />{t.employee}</label>
    </fieldset>
    <fieldset className="registration-group applicant-photo">
      <legend>{t.photo} *</legend>
      <div className="portrait-preview">{photo ? <img src={photo} alt={t.photo}/> : <UserRound size={48} aria-hidden="true"/>}</div>
      <div className="portrait-actions"><button type="button" className="outline" onClick={()=>camera.current.click()}>{t.capture}</button>
      <button type="button" className="outline" onClick={()=>upload.current.click()}>{t.upload}</button></div>
      <input type="file" ref={camera} accept="image/jpeg" capture="user" onChange={pick} hidden />
      <input type="file" ref={upload} accept="image/jpeg" onChange={pick} hidden />
      <small>{t.hint}</small>{error && <small role="alert">{t.bad}</small>}
    </fieldset>
    <fieldset className="registration-group full-row">
      <legend>{t.proofs}</legend>{children}
      <label>{language === "te" ? "ధృవీకరణ విధానం" : "Verification method"}
        <select name="contactMethod" value={channel} onChange={event=>setChannel(event.target.value)}>
          <option value="mobile">{language === "te" ? "మొబైల్ (SMS)" : "Mobile (SMS)"}</option>
          <option value="email">{language === "te" ? "ఇమెయిల్" : "Email"}</option>
        </select>
      </label>
      <ContactOtp key={channel} channel={channel} language={language}/>
    </fieldset>
    <fieldset className="registration-group full-row">
      <legend>{t.residence}</legend>
      <label>{t.district} *<select name="district" value={district} onChange={e=>setDistrict(e.target.value)} required><option value="">{t.choose}</option><option value="Alluri Sitharama Raju">{language==='te'?'అల్లూరి సీతారామరాజు':'Alluri Sitharama Raju'}</option></select></label>
      <label>{t.mandal} *<select name="mandal" defaultValue="" disabled={!district} required><option value="">{t.choose}</option>{routes.map(r=><option key={r.id} value={r.name}>{r.name}</option>)}</select></label>
      <label>{t.address} *<textarea name="address" className="form-input" autoComplete="street-address" maxLength={500} rows={2} required /></label>
    </fieldset>
  </>;
}
