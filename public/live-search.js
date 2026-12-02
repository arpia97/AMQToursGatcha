// Search only read-only fields. Pressing Enter cancels the pending keystroke.
export function liveSearch(root,selector,update){
  let timer;
  const changed=event=>{
    const input=event.target;
    if(!input.matches?.(selector))return;
    clearTimeout(timer);
    if(event.isComposing)return;
    const value=input.value;
    timer=setTimeout(()=>{
      const current=input.isConnected?input:root.querySelector(selector);
      if(current?.value===value)update(current);
    },250);
  };
  root.addEventListener('input',changed);
  root.addEventListener('compositionend',changed);
  root.addEventListener('keydown',event=>{
    if(event.key==='Enter'&&event.target.matches?.(selector))clearTimeout(timer);
  });
}
export function preserveSearch(root,selector){
  const input=document.activeElement;
  if(!root.contains(input)||!input?.matches(selector))return ()=>{};
  const {value,selectionStart,selectionEnd}=input;
  return ()=>{
    if(input.isConnected)return;
    const next=root.querySelector(selector);
    if(!next)return;
    next.value=value;
    next.focus({preventScroll:true});
    next.setSelectionRange(selectionStart,selectionEnd);
  };
}
