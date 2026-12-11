/* Share button: native share sheet on phones, otherwise a dialog with share links. Shares the app link only. */
{
  const URL_ = 'https://cystguide.app/';
  const TITLE = 'Cyst Guide';
  const TEXT = 'Cyst Guide: compare pancreatic cyst guideline recommendations (Kyoto, European, AGA, ACG, ASGE) side by side. Free, and your data stays on your device.';
  const $ = (id) => document.getElementById(id);
  const dlg = $('dlgShare');
  const enc = encodeURIComponent;
  $('shWhatsApp').href = 'https://wa.me/?text=' + enc(TEXT + ' ' + URL_);
  $('shX').href = 'https://x.com/intent/post?text=' + enc(TEXT) + '&url=' + enc(URL_);
  $('shLinkedIn').href = 'https://www.linkedin.com/sharing/share-offsite/?url=' + enc(URL_);
  $('shFacebook').href = 'https://www.facebook.com/sharer/sharer.php?u=' + enc(URL_);
  $('shEmail').href = 'mailto:?subject=' + enc(TITLE) + '&body=' + enc(TEXT + '\n\n' + URL_);
  const canNative = typeof navigator.share === 'function';
  const toast = (m) => { const t = $('toast'); if (!t) return; t.textContent = m; t.hidden = false; setTimeout(() => { t.hidden = true; }, 2400); };
  const openDlg = () => { try { dlg.showModal(); } catch (e) { dlg.setAttribute('open', ''); } };
  async function native() {
    try { await navigator.share({ title: TITLE, text: TEXT, url: URL_ }); return true; }
    catch (e) { return e && e.name === 'AbortError'; } // user cancelled: do nothing
  }
  async function share() {
    const touch = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    if (canNative && touch) { if (await native()) return; }
    $('shMore').hidden = !canNative;
    openDlg();
  }
  for (const b of [$('btnShare'), ...document.querySelectorAll('.js-share')]) if (b) b.addEventListener('click', share);
  $('shMore').addEventListener('click', async () => { if (await native()) { try { dlg.close(); } catch (e) { /* ignore */ } } });
  $('shCopy').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(URL_); toast('Link copied'); }
    catch (e) { toast('Copy blocked: the link is cystguide.app'); }
  });
}
