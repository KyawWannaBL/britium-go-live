import { useEffect, useId, useState } from "react";
import { ChevronDown } from "lucide-react";
import { filterLocationChoices, locationChoiceLabel, type LocationChoice } from "@/lib/dataEntryLocationChoices";

type Props = {
  label: string;
  placeholder: string;
  inputClass: string;
  options: readonly LocationChoice[];
  value?: LocationChoice;
  disabled?: boolean;
  onSelect: (choice: LocationChoice) => void;
};

export default function RegistrationLocationCombobox({label,placeholder,inputClass,options,value,disabled,onSelect}: Props) {
  const id=useId();
  const [query,setQuery]=useState("");
  const [open,setOpen]=useState(false);
  const [active,setActive]=useState(-1);
  const matches=open?filterLocationChoices(options,query):[];
  const shown=matches.slice(0,50);
  const listId=id+"-options";
  const close=()=>{setOpen(false);setQuery("");setActive(-1);};
  const choose=(choice:LocationChoice)=>{onSelect(choice);close();};

  useEffect(()=>{
    if(open&&active>=0) document.getElementById(id+"-"+active)?.scrollIntoView?.({block:"nearest"});
  },[active,id,open]);

  return <div className="relative" onBlur={event=>{if(!event.currentTarget.contains(event.relatedTarget))close();}}>
    <label className="mb-1 block text-[10px] font-black uppercase tracking-wide text-[#7aa7c6]" htmlFor={id}>{label}</label>
    <div className="relative">
      <input id={id} className={inputClass+" pr-8"} role="combobox" autoComplete="off" aria-autocomplete="list"
        aria-expanded={open} aria-controls={open?listId:undefined} aria-activedescendant={open&&shown[active]?id+"-"+active:undefined}
        disabled={disabled} placeholder={placeholder} value={open?query:value?locationChoiceLabel(value):""}
        onFocus={event=>{setOpen(true);setQuery(event.target.value);event.target.select();}}
        onChange={event=>{setQuery(event.target.value);setOpen(true);setActive(-1);}}
        onKeyDown={event=>{
          if(event.key==="Escape"){close();return;}
          if(event.key==="ArrowDown"||event.key==="ArrowUp"){
            event.preventDefault();
            if(!open){setOpen(true);setQuery("");setActive(options.length?0:-1);return;}
            setActive(current=>event.key==="ArrowDown"?Math.min(current+1,shown.length-1):shown.length?Math.max(0,current-1):-1);
          }
          if(event.key==="Enter"&&open){
            event.preventDefault();
            if(shown[active])choose(shown[active]);
            else if(shown.length===1)choose(shown[0]);
          }
        }}/>
      <button type="button" aria-label={label+" options"} tabIndex={-1} disabled={disabled}
        className="absolute inset-y-0 right-0 px-2 text-slate-600 disabled:opacity-40"
        onMouseDown={event=>event.preventDefault()} onClick={()=>{
          if(open){close();return;}
          document.getElementById(id)?.focus();
          setQuery("");setOpen(true);setActive(-1);
        }}>
        <ChevronDown size={15}/>
      </button>
    </div>
    {open&&<div className="absolute z-50 mt-1 w-full rounded-lg border border-[#3aa7de]/50 bg-[#071b2b] text-white shadow-xl">
      <ul id={listId} role="listbox" aria-label={label} className="max-h-60 overflow-auto p-1">
        {shown.map((choice,index)=><li key={choice.id} id={id+"-"+index} role="option" aria-selected={index===active}
          className={`cursor-pointer rounded px-3 py-2 text-xs ${index===active?"bg-[#12314a]":"hover:bg-[#12314a]"}`}
          onMouseDown={event=>event.preventDefault()} onClick={()=>choose(choice)}>
          {locationChoiceLabel(choice)}{choice.postalCode&&<span className="ml-2 text-cyan-200">{choice.postalCode}</span>}
        </li>)}
      </ul>
      {matches.length===0&&<div role="status" className="px-3 py-2 text-xs text-slate-300">ကိုက်ညီသော နေရာမတွေ့ပါ / No matching locations</div>}
      {matches.length>shown.length&&<div className="px-3 py-2 text-xs text-slate-300">နာမည်ကို ဆက်ရိုက်ပါ / Type more to narrow the list</div>}
    </div>}
  </div>;
}
