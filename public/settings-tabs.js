export function settingsTabs(panels,initial=0) {
  const tabs=document.createElement("div");
  tabs.className="inbox-tabs";
  tabs.setAttribute("role","tablist");
  tabs.setAttribute("aria-label","Settings");
  const select=index=>{
    panels.forEach(([panel],i)=>{
      panel.hidden=i!==index;
      tabs.children[i].setAttribute("aria-selected",String(i===index));
      tabs.children[i].tabIndex=i===index?0:-1;
    });
  };
  panels.forEach(([panel,label],i)=>{
    const tab=document.createElement("button");
    tab.type="button";
    tab.textContent=label;
    tab.id=panel.id+"-tab";
    tab.setAttribute("role","tab");
    tab.setAttribute("aria-controls",panel.id);
    panel.setAttribute("role","tabpanel");
    panel.setAttribute("aria-labelledby",tab.id);
    tab.onclick=()=>select(i);
    tab.onkeydown=event=>{
      const next={ArrowLeft:(i+panels.length-1)%panels.length,ArrowRight:(i+1)%panels.length,Home:0,End:panels.length-1}[event.key];
      if(next===undefined)return;
      event.preventDefault();
      select(next);
      tabs.children[next].focus();
    };
    tabs.append(tab);
  });
  select(initial);
  return {tabs,select};
}

export function preferencesHeader(title) {
  return `<header class="preferences-header"><img src="amq-tours-logo.png" width="36" height="36" alt=""><h2>${title}</h2></header>`;
}

export function preferencesLayout(prefix,sections) {
  return `<div class="preferences-layout"><div class="preferences-content">${sections.map(([key,,content]) =>
    `<section id="${prefix}-${key}" class="preferences-panel">${content}</section>`).join("")}</div></div>`;
}

export function mountPreferenceTabs(root,sections,start) {
  const layout=root.querySelector(".preferences-layout");
  const content=layout.querySelector(".preferences-content");
  const panels=sections.map(([,label],i)=>[content.children[i],label]);
  const {tabs,select}=settingsTabs(panels,Math.max(0,sections.findIndex(([key])=>key===start)));
  layout.prepend(tabs);
  tabs.addEventListener("click",()=>{ content.scrollTop=0; });
  tabs.addEventListener("keydown",event=>{
    if (["ArrowLeft","ArrowRight","Home","End"].includes(event.key)) content.scrollTop=0;
    if (!["ArrowUp","ArrowDown"].includes(event.key)) return;
    event.preventDefault();
    const buttons=Array.from(tabs.children);
    const step=matchMedia("(max-width:600px)").matches ? 2 : 1;
    const index=buttons.indexOf(event.target)+(event.key==="ArrowDown"?step:-step);
    const next=buttons[(index+buttons.length)%buttons.length];
    next.click();
    next.focus();
  });
  panels.forEach(([panel],i)=>panel.addEventListener("invalid",()=>select(i),true));
}
