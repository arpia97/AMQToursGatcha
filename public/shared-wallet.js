// A ledger ID orders committed balances even when requests arrive out of order.
export function latestWallet(current, incoming) {
  if (!incoming?.id || !Number.isSafeInteger(incoming.balance)) return current;
  const samePlayer = current?.id === incoming.id;
  if (samePlayer && Number.isSafeInteger(current.wallet_revision) &&
      (!Number.isSafeInteger(incoming.wallet_revision) || incoming.wallet_revision <= current.wallet_revision))
    return current;
  const wallet = {id: incoming.id, balance: incoming.balance};
  if (Number.isSafeInteger(incoming.earned)) wallet.earned = incoming.earned;
  if (Number.isSafeInteger(incoming.wallet_revision)) wallet.wallet_revision = incoming.wallet_revision;
  if (samePlayer && wallet.balance === current.balance && wallet.earned === current.earned &&
      wallet.wallet_revision === current.wallet_revision) return current;
  return wallet;
}

export function installSharedWallet(parent, account, draw) {
  let wallet;
  function apply(snapshot) {
    const me = account();
    if (!me || me.id !== snapshot?.id) return;
    wallet = latestWallet(wallet?.id === me.id ? wallet : undefined, snapshot);
    if (!wallet) return;
    Object.assign(me, wallet);
    draw(me.balance);
  }
  window.addEventListener('amq-wallet-change', event => {
    if (parent()) apply(event.detail);
  });
  return function sync() {
    const me = account();
    if (!me) {
      wallet = undefined;
      return;
    }
    apply(parent()?.syncWallet?.(window, me) ?? me);
  };
}
