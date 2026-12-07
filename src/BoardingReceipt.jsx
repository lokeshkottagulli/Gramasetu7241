import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { checkoutCopy } from './checkoutCopy.js';
import { translations } from './translations.js';

function formatTicketTime(timestamp, language) {
  return new Intl.DateTimeFormat(language === 'te' ? 'te-IN' : 'en-IN', {
    dateStyle: 'medium', timeStyle: 'medium', timeZone: 'Asia/Kolkata',
  }).format(timestamp);
}

export function PaymentCode({ value, label, error }) {
  const [image, setImage] = useState('');
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    QRCode.toDataURL(value, { width: 488, errorCorrectionLevel: 'M' })
      .then(url => { if (active) setImage(url); })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [value]);
  if (failed) return <p role="alert">{error}</p>;
  return image ? <img className="checkout-qr" src={image} width="244" height="244" alt={label} /> : null;
}

export default function BoardingReceipt({
  language, title, issuedAt, routeId, routeName, from, to, reference,
  method, passengerLine, expiresAt, total, qrValue, qrLabel,
}) {
  const text = checkoutCopy[language];
  const {fromStop, toStop} = translations[language];
  return (
    <section className="checkout-ticket boarding-receipt" aria-labelledby="boarding-ticket-title">
      <div className="boarding-receipt-heading">
        <strong>{translations[language].brandName}</strong>
        <h3 id="boarding-ticket-title">{title}</h3>
        <time dateTime={new Date(issuedAt).toISOString()}>
          {formatTicketTime(issuedAt, language)} IST
        </time>
      </div>
      <div className="boarding-receipt-route">
        <small>{routeId}</small><strong>{routeName ?? routeId}</strong>
        {from && to && (
          <dl className="boarding-receipt-details boarding-receipt-stops">
            <div><dt>{fromStop}</dt><dd>{from}</dd></div>
            <div><dt>{toStop}</dt><dd>{to}</dd></div>
          </dl>
        )}
      </div>
      <dl className="boarding-receipt-details">
        <div><dt>{text.reference}</dt><dd>{reference}</dd></div>
        <div><dt>{text.paymentMethod}</dt><dd>{method}</dd></div>
        <div><dt>{text.passengers}</dt><dd>{passengerLine}</dd></div>
        {expiresAt && (
          <div><dt>{text.validUntil}</dt><dd>{formatTicketTime(expiresAt, language)}</dd></div>
        )}
      </dl>
      <p className="boarding-receipt-total"><span>{text.paidTotal}</span> <strong>{total}</strong></p>
      <figure className="boarding-receipt-code">
        <PaymentCode key={qrValue} label={qrLabel} value={qrValue} error={text.qrError} />
        <figcaption>{qrLabel}</figcaption>
      </figure>
      <button className="outline checkout-ticket-print" type="button" onClick={() => window.print()}>
        {text.printTicket}
      </button>
    </section>
  );
}
