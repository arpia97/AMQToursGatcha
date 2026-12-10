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
