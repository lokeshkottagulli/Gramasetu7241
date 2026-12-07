import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';

export default function PaymentCode({ value, label, error }) {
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

