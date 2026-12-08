export function citizenPassInput(body, issuer) {
  if (!body || typeof body.id !== 'string' || !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(body.id)) return null;
  const holder = typeof body.holder === 'string' ? body.holder.trim() : '';
  function validDate(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const time = Date.parse(value + 'T00:00:00Z');
    return Number.isFinite(time) && new Date(time).toISOString().slice(0,10) === value;
  }
  if (!holder || holder.length > 100 || !validDate(body.starts) || !validDate(body.ends) || body.ends < body.starts) return null;
  const a = body.applicant;
  if (!a || typeof a !== 'object') return null;
  const text = (value,max) => typeof value === 'string' && value.trim().length > 0 && value.trim().length <= max;
  if (!text(a.guardian,100) || !['female','male','other'].includes(a.gender) ||
      !validDate(a.birthDate) || a.birthDate > new Date(Date.now()+19800000).toISOString().slice(0,10) ||
      typeof a.employeeChild !== 'boolean' || (!a.email && !a.mobile) ||
      (a.mobile != null && (typeof a.mobile !== 'string' || !/^[6-9]\d{9}$/.test(a.mobile))) ||
      (a.email != null && (!text(a.email,254) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a.email.trim()))) ||
      !text(a.district,100) || !text(a.mandal,100) || !text(a.address,500) ||
      typeof a.photo !== 'string' || a.photo.length > 140000 || !/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+=*$/.test(a.photo)) return null;
  const applicant = {guardian:a.guardian.trim(),gender:a.gender,birthDate:a.birthDate,employeeChild:a.employeeChild,
    ...(a.email && {email:a.email.trim().toLowerCase()}),...(a.mobile && {mobile:a.mobile}),district:a.district.trim(),mandal:a.mandal.trim(),address:a.address.trim(),photo:a.photo};
  return {id:body.id, holder, starts:body.starts, ends:body.ends, issuer, applicant};
}

export function sameCitizenPass(saved, requested) {
  return ['holder','starts','ends','issuer'].every(key => saved[key] === requested[key]) &&
    Object.keys(requested.applicant).every(key => saved.applicant?.[key] === requested.applicant[key]);
}
