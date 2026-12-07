// Sign-up and AI abuse limits. Pure rules (tested in test/guard.test.js); worker.js does the I/O.

// Throwaway-inbox services. A sign-up from one (or a subdomain of one) is refused, so the free AI
// can't be farmed with a fresh address a minute. Not exhaustive; the per-IP caps back it up.
export const DISPOSABLE = new Set(`
10minutemail.com 10minutemail.net 10minutemail.co.uk 10minemail.com 20minutemail.com 33mail.com
anonaddy.me anonbox.net armyspy.com burnermail.io byom.de cuvox.de dayrep.com deadaddress.com
discard.email discardmail.com discardmail.de dispostable.com dropmail.me einrot.com emailondeck.com
emailfake.com emailtemporanea.net fakeinbox.com fakemail.net fakemailgenerator.com fleckens.hu
getairmail.com getnada.com gufum.com grr.la guerrillamail.biz guerrillamail.com guerrillamail.de
guerrillamail.info guerrillamail.net guerrillamail.org guerrillamailblock.com gustr.com harakirimail.com
inboxbear.com incognitomail.org jetable.org jourrapide.com kasmail.com mail-temp.com mail.tm mailcatch.com
maildrop.cc mailinator.com mailinator.net mailinator2.com mailnesia.com mailpoof.com mailsac.com
mailtemp.net mintemail.com mohmal.com moakt.com mytemp.email mytrashmail.com nada.email no-spam.ws
nwytg.net oneoffemail.com owlymail.com pokemail.net rhyta.com sharklasers.com spam4.me spambog.com
spambox.us spamgourmet.com spamex.com superrito.com teleworm.us temp-mail.io temp-mail.org temp-mail.ru
tempail.com tempmail.com tempmail.dev tempmail.net tempmail.plus tempmailo.com tempmailaddress.com
tempinbox.com tempr.email throwawaymail.com tmail.ws tmailor.com tmpmail.net tmpmail.org trash-mail.com
trashmail.com trashmail.de trashmail.io trashmail.me trashmail.net trbvm.com wegwerfmail.de
wegwerfmail.net yopmail.com yopmail.fr yopmail.net zetmail.com 1secmail.com 1secmail.net 1secmail.org
emltmp.com dropmail.me minuteinbox.com luxusmail.org inboxkitten.com mailgw.com spamdecoy.net
`.split(/\s+/).filter(Boolean));

export function disposable(email) {
  let d = String(email).toLowerCase().split('@')[1] || '';
  while (d.includes('.')) { if (DISPOSABLE.has(d)) return true; d = d.slice(d.indexOf('.') + 1); }
  return false;
}

// Limits, from Worker variables with safe defaults. A variable set to 0 turns that limit off.
const num = (v, d) => (v === undefined || v === '' || !Number.isFinite(Number(v)) ? d : Math.max(0, Math.floor(Number(v))));
export function limits(env = {}) {
  return {
    perUser: Math.max(1, num(env.AI_DAILY_LIMIT, 20)), // AI workouts per account a day
    perIp: num(env.AI_IP_DAILY_LIMIT, 40), // AI workouts per network a day, across every account on it
    global: num(env.AI_GLOBAL_DAILY_LIMIT, 300), // AI workouts on the server's key a day, everyone together
    signupsPerIp: num(env.SIGNUP_IP_DAILY_LIMIT, 3), // new accounts per network a day
    resendsPerHour: 3, // confirmation emails per account an hour
  };
}

// Which check stops an AI request, given today's counts. null = go ahead.
export function aiBlock(l, { user, ip, all }) {
  if (all >= l.global && l.global) return { status: 429, error: 'The free AI coach has reached today’s limit for everyone. Try again tomorrow, or add your own key in Settings → AI coach.' };
  if (ip >= l.perIp && l.perIp) return { status: 429, error: 'Too many AI workouts from this network today. Try again tomorrow, or add your own key in Settings → AI coach.' };
  if (user >= l.perUser) return { status: 429, error: `That’s today’s ${l.perUser} free AI workouts. Try again tomorrow, or add your own key in Settings → AI coach.` };
  return null;
}

// Email confirmation is on only when the server can send mail.
export const mailOn = (env = {}) => !!(env.RESEND_API_KEY && env.MAIL_FROM);

export function verifyEmail(link) {
  return {
    subject: 'Confirm your Hypertrophy account',
    text: `Confirm your email to use the free AI coach:\n\n${link}\n\nThe link works for 2 days. If you didn't make an account, ignore this email.`,
    html: `<p>Confirm your email to use the free AI coach.</p><p><a href="${link}">Confirm my email</a></p><p style="color:#666">The link works for 2 days. If you didn’t make an account, ignore this email.</p>`,
  };
}
