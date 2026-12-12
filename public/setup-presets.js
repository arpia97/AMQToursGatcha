// Settings stay on this device. Never persist a lobby password.
export function setupPresets(bar,user,kind,capture,restore){
  if(!user){bar.hidden=true;return;}
  const key='amq-presets-v1-'+kind+'-'+user;
  bar.className='setup-presets';
  bar.innerHTML='<select aria-label="Saved presets"></select><button type="button">Save preset</button><button type="button">Load</button><button type="button">Delete</button><small role="status"></small>';
  const [select,save,load,remove,status]=bar.children;
  const read=()=>new Map(JSON.parse(localStorage.getItem(key)||'[]'));
  function refresh(items,name){
    select.replaceChildren(new Option('Saved presets',''),...Array.from(items.keys(),k=>new Option(k,k)));
    select.value=name||'';select.onchange();
  }
  select.onchange=()=>{load.disabled=remove.disabled=!select.value;status.textContent='';};
  try{refresh(read());}catch{bar.textContent='Saved presets unavailable on this device.';return;}
  bar.onclick=async event=>{
    const b=event.target.closest('button');
    if(!b)return;
    try{
      const items=read();let name=select.value;
      if(b===load){
        bar.inert=true;
        if(!items.has(name))throw Error('Preset no longer available.');
        await restore(items.get(name));status.textContent='Loaded';
        return;
      }
      if(b===save){
        const data=capture();
        name=prompt('Preset name',name)?.trim();
        if(!name||items.has(name)&&!confirm('Replace '+name+'?'))return;
        items.set(name,data);
      }else if(b===remove&&confirm('Delete '+name+'?')){items.delete(name);name='';}
      else return;
      localStorage.setItem(key,JSON.stringify([...items]));
      refresh(items,name);status.textContent=name?'Saved on this device':'Deleted';
    }catch(err){status.textContent=err.message;}
    finally{bar.inert=false;}
  };
}
