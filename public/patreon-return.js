const params = new URLSearchParams(location.search);
history.replaceState(null, '', location.pathname);
const message = document.getElementById('status');
const code = params.get('code');
const state = params.get('state');
if (params.has('error')) {
  message.textContent =
    'Patreon authorization was cancelled. You can connect again from your profile settings.';
} else if (!code || !state) {
  message.textContent = 'Start from Connect Patreon in your AMQ Tours profile settings.';
} else {
  try {
    const response = await fetch('/gacha/api/patreon-complete', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, state }),
      signal: AbortSignal.timeout(30000),
    });
    const result = await response.json();
    if (!response.ok)
      throw new Error(result.error || 'Open your profile settings and try connecting again.');
    message.textContent = result.paid
      ? 'Patreon connected. Your Donator perks are active.'
      : 'Patreon connected. Join any paid AMQ Tours tier to unlock Donator.';
    document.getElementById('back').href = result.back === 'play' ? '/play/overview' : '/gacha/';
  } catch (error) {
    message.textContent = error.message;
  }
}
