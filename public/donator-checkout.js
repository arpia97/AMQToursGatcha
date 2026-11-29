const creatorPage = 'https://www.patreon.com/cw/arpia97';
const liveSite = () => location.origin === 'https://amqtours.app';

export function membershipSettings(enabled, signedIn) {
  if (!signedIn || (!enabled && !liveSite())) return '';
  return '<button type="button" class="button secondary" data-action="donator-checkout">' +
    (enabled ? 'Connect Patreon' : 'Donator Membership on Patreon') + '</button>';
}

export function createDonatorCheckout({api, modal, account, refresh, patreonEnabled = () => false}) {
  const request = (action, body) => api('paypal-donator-' + action, body, undefined, {
    signal: AbortSignal.timeout(30_000),
  });

  async function sync(kind, order) {
    const player = account()?.id;
    if (!player) return;
    const result = await request('sync', {kind, ...(order ? {order} : {})});
    if (account()?.id !== player) return;
    await refresh(player);
    if (account()?.id !== player) return;
    if (result.active) return 'Donator membership is active.';
    return result.linked
      ? 'PayPal is still confirming the payment.'
      : 'No PayPal checkout is linked to this account yet.';
  }

  async function openPatreon(player) {
    const canLink = patreonEnabled();
    modal('<h2>Donator Membership</h2><section id="patreon-panel" class="stack"><p role="status">' +
      (canLink ? 'Checking your membership…' : 'You can join any paid AMQ Tours tier on Patreon. Automatic Donator perks will be available once account linking opens.') +
      '</p><a class="button mint" href="' + creatorPage + '">View membership tiers on Patreon</a></section>');
    if (!canLink) return;
    const panel = document.querySelector('#patreon-panel');
    const status = panel.querySelector('[role=status]');
    const current = () => panel.isConnected && account()?.id === player;
    try {
      const info = await api('patreon-status');
      if (!current()) return;
      status.textContent = info.paid ? 'Donator is active through Patreon.' :
        info.linked ? 'Your Patreon account is linked. An active paid tier unlocks Donator.' :
        'Connect your Patreon account to unlock Donator with any paid AMQ Tours tier.';
      if (info.legacyMonthly) {
        const notice = document.createElement('p');
        notice.textContent = 'You also have a linked PayPal subscription. ';
        const manage = document.createElement('a');
        manage.href = 'https://www.paypal.com/myaccount/autopay/';
        manage.textContent = 'Review automatic payments before joining on Patreon.';
        notice.append(manage);
        panel.append(notice);
      }
      const connect = document.createElement('button');
      connect.className = 'button mint';
      connect.type = 'button';
      connect.textContent = info.authorized ? 'Recheck membership' : 'Connect Patreon';
      connect.onclick = async () => {
        connect.disabled = true;
        try {
          const {url} = await api('patreon-start', {back: location.pathname.startsWith('/play/') ? 'play' : 'gacha'});
          if (current()) location.assign(url);
        } catch (error) {
          status.textContent = error.message;
          connect.disabled = false;
        }
      };
      const join = panel.querySelector('a');
      join.className = 'button secondary';
      panel.append(connect, join);
    } catch (error) {
      if (current()) status.textContent = error.message;
    }
  }

  function open() {
    const player = account()?.id;
    if (!player) return;
    if (liveSite() || patreonEnabled()) return openPatreon(player);
    modal(
      '<h2>Donator Membership</h2>' +
      '<form id="donator-checkout-form" class="stack">' +
      '<label>Payment Type<select name="kind"><option value="pass">One-time pass · 1 month</option>' +
      '<option value="monthly">Monthly · Renews automatically</option></select></label>' +
      '<label>Amount (USD)<input type="number" name="amount" min="1" max="1000000" step="0.01" value="1.00" required></label>' +
      '<button type="submit" class="button mint">Continue to PayPal'+(location.origin==='https://amqtours.app'?'':' Sandbox')+'</button>' +
      '<button type="button" class="button secondary" data-donator-sync>Check Payment Status</button>' +
      '<p data-donator-status role="status" hidden></p></form>',
    );
    const form = document.getElementById('donator-checkout-form');
    const submit = form.querySelector('[type="submit"]');
    const check = form.querySelector('[data-donator-sync]');
    const status = form.querySelector('[data-donator-status]');
    function showStatus(message) {
      status.textContent = message || '';
      status.hidden = !message;
    }
    async function run(action) {
      if (submit.disabled || account()?.id !== player) return;
      submit.disabled = check.disabled = true;
      showStatus('');
      try {
        await action(form.elements.kind.value);
      } catch (error) {
        showStatus(error.message);
      } finally {
        submit.disabled = check.disabled = false;
      }
    }
    form.addEventListener('submit', event => {
      event.preventDefault();
      event.stopPropagation();
      void run(async kind => {
        const {approval} = await request('start', {kind, amount: form.elements.amount.value});
        if (form.isConnected && form.closest('#modal')?.open && account()?.id === player) location.assign(approval);
      });
    });
    check.addEventListener('click', () => void run(async kind => showStatus(await sync(kind))));
  }

  return {open, sync};
}
