import React, { useEffect, useMemo, useRef, useState } from 'react';
import Logo from './Logo.jsx';
import { ChatClient } from './chatClient.js';
import { getUsers } from './api.js';
import './chat.css';

const valid = /^[A-Za-z0-9_]{1,20}$/;
const time = m => new Date(m.ts ? m.ts * 1000 : m.timestamp || Date.now()).toLocaleTimeString([], {hour:'2-digit', minute:'2-digit'});
const peerOf = (m,user) => m.from === user ? m.to : m.from;
function Icon({name}) {
 const paths = {chat:'M21 11a9 9 0 0 1-9 9H4l2-4a9 9 0 1 1 15-5Z', plus:'M12 5v14M5 12h14', search:'M16 16l5 5M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0Z', send:'M3 3l19 9-19 9 4-9-4-9ZM7 12h15', lock:'M6 10V7a6 6 0 0 1 12 0v3M4 10h16v11H4z', settings:'M4 6h16M4 12h16M4 18h16M8 3v6M16 9v6M9 15v6', back:'M15 5l-7 7 7 7', close:'M6 6l12 12M18 6L6 18'};
 return <svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]}/></svg>;
}
export default function Chat({session,onLogout}) {
 const client = useMemo(()=>new ChatClient(session.user,session.token,session.protocol || 'ws'),[session]);
 const [revision,refresh]=useState(0), [history,setHistory]=useState([]), [users,setUsers]=useState([]), [online,setOnline]=useState([]);
 const [peer,setPeer]=useState(''), [manual,setManual]=useState([]), [search,setSearch]=useState(''), [draft,setDraft]=useState('');
 const [panel,setPanel]=useState(''), [recipient,setRecipient]=useState(''), [secret,setSecret]=useState(''), [error,setError]=useState(''), [busy,setBusy]=useState(false), [display,setDisplay]=useState({});
 const bottom=useRef(null);
 useEffect(()=>{const unsubscribe=client.subscribe(()=>refresh(n=>n+1)); client.start(); return ()=>{unsubscribe();client.stop();};},[client]);
 useEffect(()=>{let active=true; const load=()=>getUsers().then(data=>{if(active){setUsers(data.known || []);setOnline(data.online || []);}}).catch(()=>{}); load();const timer=setInterval(load,4000);return()=>{active=false;clearInterval(timer);};},[]);
 const connectionStatus=client.status;
 const connectionGeneration=client.generation;
 useEffect(()=>{
   if(!session.token || connectionStatus!=='connected')return;
   let active=true;
   const load=()=>fetch('/history?token='+encodeURIComponent(session.token),{cache:'no-store'}).then(r=>{if(!r.ok)throw Error('Unable to load history');return r.json();}).then(data=>{
     if(!active)return;
     const incoming=Array.isArray(data)?data:data.messages || [];
     setHistory(old=>{const merged=new Map(old.map(m=>[m.id,m]));for(const m of incoming)merged.set(m.id,m);return [...merged.values()];});
   }).catch(e=>{if(active)setError(e.message);});
   load();
   const timer=setTimeout(load,3000);
   return()=>{active=false;clearTimeout(timer);};
 },[session.token,connectionStatus,connectionGeneration]);
 const messages=useMemo(()=>{const map=new Map();for(const m of history){map.set(m.id,{...m,direction:m.from===session.user?'outgoing':'incoming',status:m.from===session.user?'sent':'received'});}for(const m of client.getMessages())map.set(m.id,m);return [...map.values()].sort((a,b)=>(a.ts?a.ts*1000:a.timestamp||0)-(b.ts?b.ts*1000:b.timestamp||0));},[client,revision,history,session.user]);
 useEffect(()=>{let active=true;Promise.all(messages.map(async m=>[m.id,await client.getDisplayBody(m)])).then(entries=>{if(active)setDisplay(Object.fromEntries(entries));}).catch(()=>{});return()=>{active=false;};},[messages,client,revision]);
 const peers=[...new Set([...messages.map(m=>peerOf(m,session.user)),...manual,...users])].filter(p=>p&&p!==session.user&&p.toLowerCase().includes(search.toLowerCase()));
 const thread=messages.filter(m=>peerOf(m,session.user)===peer);
 useEffect(()=>{bottom.current?.scrollIntoView({block:'end'});},[peer,thread.length]);
 function choose(p){setPeer(p);setDraft('');setError('');setPanel('');}
 function add(e){e.preventDefault();const p=recipient.trim();if(!valid.test(p)||p===session.user){setError('Enter another valid username (1–20 letters, numbers or underscores).');return;}setManual(old=>[...new Set([...old,p])]);choose(p);setRecipient('');}
 async function send(e){e.preventDefault();if(!draft.trim()||!peer||busy)return;setBusy(true);setError('');try{if(client.hasSecret(peer))await client.sendEncrypted(peer,draft);else client.send(peer,draft);setDraft('');}catch(e){setError(e.message);}finally{setBusy(false);}}
 function open(p){setPanel(p);setError('');setSecret('');}
 async function saveSecret(e){e.preventDefault();try{if(!secret.trim())throw Error('Enter a shared secret.');await client.setSecret(peer,secret);setSecret('');setPanel('');}catch(e){setError(e.message);}}
 const preview=m=>!m?'Start a conversation':m.body.startsWith('v1.')?'Encrypted message':m.body;
 return <main className={'sc-shell '+(peer?'sc-has-peer':'')}>
 <nav className="sc-rail"><div className="sc-gold"><Logo size={43}/></div><button title="Messages" aria-label="Messages" className="sc-active" onClick={()=>{setPeer('');setPanel('');}}><Icon name="chat"/></button><button title="New chat" aria-label="New chat" onClick={()=>open('new')}><Icon name="plus"/></button><div className="sc-spacer"/><button title="Settings" aria-label="Settings" onClick={()=>open('settings')}><Icon name="settings"/></button><div className="sc-avatar" title={session.user}>{session.user[0].toUpperCase()}</div></nav>
 <aside className="sc-list"><header><div className="sc-word">sechat</div><div className="sc-list-title"><h2>Messages</h2><button title="New chat" aria-label="New chat" onClick={()=>open('new')}><Icon name="plus"/></button></div><div className="sc-search"><Icon name="search"/><input aria-label="Search chats" placeholder="Search chats" value={search} onChange={e=>setSearch(e.target.value)}/></div></header><div className="sc-peers">{peers.map(p=>{const last=messages.filter(m=>peerOf(m,session.user)===p).at(-1);return <button key={p} className={'sc-peer '+(p===peer?'selected':'')} onClick={()=>choose(p)}><span className="sc-avatar">{p[0].toUpperCase()}</span><span className="sc-peer-text"><strong>{p}</strong><small>{preview(last)}</small></span>{last&&<small>{time(last)}</small>}</button>;})}{!peers.length&&<p className="sc-muted sc-pad">No conversations yet. Start a new chat.</p>}</div><footer><span className={'sc-dot '+(client.status==='connected'?'online':'')}/>{client.status==='connected'?'Connected':client.status==='connecting'?'Connecting…':'Reconnecting…'}</footer></aside>
 <section className="sc-conversation">{peer?<><header className="sc-thread-head"><button className="sc-back" aria-label="Back to chats" onClick={()=>setPeer('')}><Icon name="back"/></button><span className="sc-avatar">{peer[0].toUpperCase()}</span><div className="sc-spacer"><strong>{peer}</strong><small>{online.includes(peer)?'Online':'Offline'}</small></div><button aria-label="Conversation encryption" title="Conversation encryption" className={client.hasSecret(peer)?'sc-gold':''} onClick={()=>open('secret')}><Icon name="lock"/></button></header><div className="sc-thread"><div className="sc-thread-note">{client.hasSecret(peer)?'Encryption enabled for this conversation':'Your conversation starts here'}</div>{thread.map(m=><div key={m.id} className={'sc-message '+(m.direction==='outgoing'?'out':'in')}><div className="sc-bubble"><div>{display[m.id] ?? (m.body.startsWith('v1.')?'Encrypted message':m.body)}</div><small>{time(m)} {m.direction==='outgoing'&&(m.status==='sent'?' · Sent':m.status==='retrying'?' · Retrying':' · Pending')}</small></div></div>)}<div ref={bottom}/></div>{!panel&&(error||client.error)&&<div role="alert" className="sc-error">{error||client.error}</div>}<form className="sc-compose" onSubmit={send}><textarea aria-label="Message" placeholder="Type a message…" rows={2} value={draft} maxLength={client.hasSecret(peer)?450:2000} onChange={e=>setDraft(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing&&e.keyCode!==229){e.preventDefault();if(!e.repeat)e.currentTarget.form.requestSubmit();}}}/><button className="sc-send" aria-label="Send message" disabled={busy||!draft.trim()}><Icon name="send"/></button></form></>:<div className="sc-empty"><Logo size={94}/><h1>Every message, a legacy.</h1><p>Select a conversation or start something new.</p><button className="sc-primary" onClick={()=>open('new')}>New conversation</button></div>}</section>
 {panel&&<div className="sc-overlay" onClick={()=>setPanel('')}><section role="dialog" aria-modal="true" aria-label={panel} className="sc-dialog" onClick={e=>e.stopPropagation()}><header><h2>{panel==='new'?'New conversation':panel==='secret'?'Conversation encryption':'Settings'}</h2><button aria-label="Close" onClick={()=>setPanel('')}><Icon name="close"/></button></header>{panel==='new'?<form onSubmit={add}><label>Recipient username<input autoFocus value={recipient} onChange={e=>setRecipient(e.target.value)} placeholder="e.g. bob" required/></label><button className="sc-primary">Start chat</button></form>:panel==='secret'?<form onSubmit={saveSecret}><p>Both participants must enter the same secret. Share it privately outside this chat. Keys are kept in memory for this session.</p><label>Shared secret<input value={secret} onChange={e=>setSecret(e.target.value)} autoComplete="off" required/></label><button type="button" onClick={()=>{try{setSecret(client.generateSecret());}catch(e){setError(e.message);}}}>Generate secret</button><button className="sc-primary">Enable encryption</button>{client.hasSecret(peer)&&<button type="button" onClick={()=>{client.removeSecret(peer);setPanel('');}}>Disable encryption</button>}</form>:<div className="sc-settings"><p>Signed in as <strong>{session.user}</strong></p><details><summary>Advanced network settings</summary><label>Connection protocol<select value={client.protocol} onChange={e=>client.setProtocol(e.target.value)}><option value="ws">WebSocket</option><option value="sse">HTTP + SSE</option></select></label><p>Status: {client.status}</p><p>Pending messages: {client.outbox.size}</p></details><button className="sc-primary" onClick={()=>{if(!client.outbox.size||window.confirm('Pending messages will be lost. Sign out?'))onLogout();}}>Sign out</button></div>}{error&&<p role="alert" className="sc-error">{error}</p>}</section></div>}
 </main>;
}
