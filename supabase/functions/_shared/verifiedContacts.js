export async function verifiedContacts(auth, applicant, proofs) {
  const channels = ['email','mobile'].filter(channel => applicant[channel]);
  if (!auth || !proofs || !channels.length) return false;
  for (const channel of channels) {
    const token = proofs[channel];
    if (typeof token !== 'string' || !token.length || token.length >= 8192) return false;
    const {data,error} = await auth.getUser(token);
    const user = data?.user;
    if (error || !user) return false;
    if (channel === 'email') {
      if (!user.email_confirmed_at || user.email?.toLowerCase() !== applicant.email) return false;
    } else if (!user.phone_confirmed_at || user.phone?.replace(/^\+/,'') !== '91'+applicant.mobile) return false;
  }
  return true;
}
