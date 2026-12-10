/*
 * Anonymous visit counting with Cloudflare Web Analytics (cookieless, no personal data).
 * Runs only on the live site. It sends page-view counts only: never form contents, saved cases or results.
 * Nothing in the app puts case data in the page address, so the address Cloudflare sees carries none.
 */
(function () {
  var CF_TOKEN = 'ed9c2abe80484627acb15a7c73c8960d'; // paste the token from Cloudflare > Web Analytics > cystguide.app
  var LIVE_HOSTS = ['cystguide.app', 'www.cystguide.app'];
  if (!CF_TOKEN || LIVE_HOSTS.indexOf(location.hostname) < 0) return;
  try {
    var s = document.createElement('script');
    s.defer = true;
    s.src = 'https://static.cloudflareinsights.com/beacon.min.js';
    s.setAttribute('data-cf-beacon', JSON.stringify({ token: CF_TOKEN, spa: false }));
    document.head.appendChild(s);
  } catch (e) { /* analytics is optional */ }
})();
