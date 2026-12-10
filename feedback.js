/*
 * Contact / feedback form. Sends ONLY what the user types into this form, to the form service below.
 * Case data, results and saved cases are never attached.
 * The button stays hidden until FORM_ENDPOINT is set.
 */
{
  const FORM_ENDPOINT = ''; // e.g. https://formspree.io/f/abcdwxyz
  const $ = (id) => document.getElementById(id);
  const btn = $('btnFeedback'), dlg = $('dlgFeedback'), form = $('fbForm'), status = $('fbStatus');
  if (FORM_ENDPOINT && btn && dlg) {
    for (const b of document.querySelectorAll('.js-feedback')) b.hidden = false;
    const open = () => { status.textContent = ''; status.className = 'fbstatus'; try { dlg.showModal(); } catch (e) { dlg.setAttribute('open', ''); } };
    for (const b of document.querySelectorAll('.js-feedback')) b.addEventListener('click', open);
    // a message that looks like it may hold identifiers gets a gentle warning before sending
    const risky = /\b(MRN|DOB|date of birth|medical record|SSN)\b|\b\d{1,2}\/\d{1,2}\/\d{2,4}\b|\b\d{7,}\b/i;
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const msg = form.elements.message.value.trim();
      if (!msg) { status.textContent = 'Please write a message.'; return; }
      if (risky.test(msg) && !form.dataset.warned) {
        form.dataset.warned = '1';
        status.className = 'fbstatus warn';
        status.textContent = 'Your message may contain a date or record number. Please remove any patient information, then press Send again.';
        return;
      }
      const sendBtn = form.querySelector('button[type=submit]');
      sendBtn.disabled = true; status.className = 'fbstatus'; status.textContent = 'Sending…';
      try {
        const res = await fetch(FORM_ENDPOINT, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ topic: form.elements.topic.value, message: msg, email: form.elements.email.value.trim() || undefined, _subject: 'Cyst Guide feedback: ' + form.elements.topic.value })
        });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        form.reset(); delete form.dataset.warned;
        status.className = 'fbstatus ok'; status.textContent = 'Thank you. Your message was sent.';
      } catch (err) {
        status.className = 'fbstatus warn';
        status.textContent = 'Sending failed. Check your connection and try again.';
      } finally { sendBtn.disabled = false; }
    });
    form.addEventListener('input', () => { if (status.className.includes('warn') && !form.dataset.warned) status.textContent = ''; });
  }
}
