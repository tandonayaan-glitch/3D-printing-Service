/* Sign-in screen for the public demo. The demo is a static page with made-up data, so this
   only keeps casual visitors out: anyone who reads the page source can get past it.
   GATE = { clientId, allowed: [SHA-256 hex of each lower-case address] } is added by build.py. */
const note = document.getElementById('gate-note');

async function enter(response) {
  const part = response.credential.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
  const who = JSON.parse(decodeURIComponent(escape(atob(part))));
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(who.email).toLowerCase()));
  const hash = [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
  if (who.aud !== GATE.clientId || who.email_verified !== true || who.exp * 1000 < Date.now() || !GATE.allowed.includes(hash)) {
    note.textContent = 'This account is not allowed.';
    return;
  }
  const app = document.createElement('script');
  app.type = 'module';
  app.textContent = document.getElementById('demo-app').textContent;
  document.getElementById('gate').remove();
  document.body.appendChild(app);
}

const google_ = document.createElement('script');
google_.src = 'https://accounts.google.com/gsi/client';
google_.onload = () => {
  google.accounts.id.initialize({ client_id: GATE.clientId, callback: enter, auto_select: true });
  google.accounts.id.renderButton(document.getElementById('gate-button'), { theme: 'outline', size: 'large', shape: 'pill' });
};
google_.onerror = () => { note.textContent = 'Google sign-in could not be loaded.'; };
document.head.appendChild(google_);
