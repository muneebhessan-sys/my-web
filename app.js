const STORE='ams-local-v1';
const OWNER_SYNC_META='ams-owner-sync-v1';
const COMPANY={name:'ASHFAQ MUGHAL & SONS',urdu:'اشفاق مغل اینڈ سنز',address:'Gujranwala, Pakistan',phone:'03086555653'};
const $=(s,r=document)=>r.querySelector(s);
const $$=(s,r=document)=>[...r.querySelectorAll(s)];
const money=n=>'PKR '+Number(n||0).toLocaleString('en-PK',{minimumFractionDigits:2,maximumFractionDigits:2});
const dashboardBalanceVisibility={
 visible:false,
 format(value){return this.visible?money(value):'PKR ••••••';},
 toggle(){this.visible=!this.visible;},
 reset(){this.visible=false;}
};
const uid=()=>Date.now().toString(36).toUpperCase();
const now=()=>new Intl.DateTimeFormat('en-PK',{day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit'}).format(new Date());
let state={lang:'en',theme:'light',bills:[],parties:[],products:[],payments:[],setup:false};
try{state={...state,...JSON.parse(localStorage.getItem(STORE)||'{}')};}catch(e){}
state.parties=(state.parties||[]).map(p=>{const type=p.type||'Customer',legacy=Number(p.balance||0),toSupplier=type==='Supplier'||p.openingDirection==='Dena';return {...p,type,customerBalance:Number(p.customerBalance??(toSupplier?0:legacy)),supplierBalance:Number(p.supplierBalance??(toSupplier?legacy:0))};});
let tab='home';
let partyPage='clients';
let activeBillImageUrl='';
let ownerSession={authenticated:false,email:'',csrfToken:'',available:null};
let ownerDataRevision=null;
let ownerDataReady=false;
let ownerSyncDirty=false;
let ownerSyncConflict=false;
let ownerSyncedFingerprint=null;
let ownerSyncTimer=null;
let ownerSyncInFlight=false;
let ownerSyncPending=false;

function save(){
 localStorage.setItem(STORE,JSON.stringify(state));
 if(!ownerSession.authenticated)return;
 ownerSyncDirty=true;
 writeOwnerSyncMeta();
 if(ownerDataRevision!==null&&!ownerSyncConflict)scheduleOwnerSync();
}
function toast(t){const el=$('#toast');el.textContent=t;el.classList.add('show');clearTimeout(toast.timer);toast.timer=setTimeout(()=>el.classList.remove('show'),2600);}
function billTotal(b){return (b.items||[]).reduce((s,i)=>s+(Number(i.qty)||0)*Number(i.rate||0),0)-Number(b.discount||0)+Number(b.delivery||0);}

function readOwnerSyncMeta(){
 try{return JSON.parse(localStorage.getItem(OWNER_SYNC_META)||'null');}
 catch(error){return null;}
}
function writeOwnerSyncMeta(){
 localStorage.setItem(OWNER_SYNC_META,JSON.stringify({email:ownerSession.email,revision:ownerDataRevision,dirty:ownerSyncDirty,fingerprint:ownerSyncedFingerprint}));
}
function ownerBusinessFingerprint(value=state){
 const text=JSON.stringify({bills:value.bills||[],parties:value.parties||[],products:value.products||[],payments:value.payments||[]});
 let hash=2166136261;
 for(let index=0;index<text.length;index++)hash=Math.imul(hash^text.charCodeAt(index),16777619);
 return `${hash>>>0}:${text.length}`;
}
function hasLocalBusinessData(){
 return Boolean(state.bills.length||state.parties.length||state.products.length||state.payments.length);
}
function replaceWithOwnerState(remoteState){
 state={...state,...remoteState};
 state.parties=(state.parties||[]).map(p=>{const type=p.type||'Customer',legacy=Number(p.balance||0),toSupplier=type==='Supplier'||p.openingDirection==='Dena';return {...p,type,customerBalance:Number(p.customerBalance??(toSupplier?0:legacy)),supplierBalance:Number(p.supplierBalance??(toSupplier?legacy:0))};});
 localStorage.setItem(STORE,JSON.stringify(state));
 render();
}
function downloadStateSnapshot(snapshot,filename){
 const blob=new Blob([JSON.stringify(snapshot,null,2)],{type:'application/json'});
 const url=URL.createObjectURL(blob),link=document.createElement('a');
 link.href=url;link.download=filename;link.click();
 setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function showOwnerDataConflict(remoteState,revision,message){
 ownerSyncConflict=true;
 ownerDataReady=false;
 ownerDataRevision=null;
 ownerSyncPending=false;
 writeOwnerSyncMeta();
 dialog('Owner data needs a choice',`<div class="notice">${esc(message)} Your current device copy has been preserved in this browser and will not overwrite the cloud copy.</div><p class="form-help">Download a backup before replacing either copy. If both copies contain unique records, save the backup and reconcile them before continuing.</p><div class="form-footer owner-sync-conflict-actions"><button class="button outline" id="downloadLocalOwnerCopy" type="button">Download this device backup</button><button class="button gold" id="useCloudOwnerCopy" type="button">Load owner cloud data</button><button class="button danger" id="replaceCloudOwnerCopy" type="button">Replace cloud with this copy</button><button class="button" id="leaveOwnerCopiesAlone" type="button">Cancel</button></div>`);
 $('#downloadLocalOwnerCopy').onclick=()=>downloadStateSnapshot(state,`AMS-local-before-cloud-${new Date().toISOString().slice(0,10)}.json`);
 $('#useCloudOwnerCopy').onclick=()=>{
  downloadStateSnapshot(state,`AMS-local-before-cloud-${new Date().toISOString().slice(0,10)}.json`);
  replaceWithOwnerState(remoteState);
  ownerDataRevision=revision;ownerDataReady=true;ownerSyncDirty=false;ownerSyncConflict=false;
  ownerSyncedFingerprint=ownerBusinessFingerprint();
  writeOwnerSyncMeta();closeDialog();toast('Owner cloud records loaded; local backup downloaded');
 };
 $('#replaceCloudOwnerCopy').onclick=async()=>{
  if(!window.confirm('This will replace the owner cloud snapshot for every device with this device copy. A JSON backup will be downloaded first. Continue?'))return;
  downloadStateSnapshot(state,`AMS-local-before-cloud-${new Date().toISOString().slice(0,10)}.json`);
  try{
   const latest=await getOwnerCloudState();
   ownerDataRevision=latest.revision;ownerDataReady=true;ownerSyncConflict=false;ownerSyncDirty=true;
   writeOwnerSyncMeta();await pushOwnerState();
   if(!ownerSyncConflict){closeDialog();toast('This device copy replaced the owner cloud data');}
  }catch(error){ownerSyncConflict=true;toast(`Cloud replacement failed: ${error.message}`);}
 };
 $('#leaveOwnerCopiesAlone').onclick=()=>{closeDialog();toast('Device copies were left unchanged; cloud sync is paused');};
}

async function getOwnerCloudState(){
 const response=await fetch('/api/owner/state',{credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json'}});
 const result=await response.json();
 if(!response.ok)throw new Error(result.error||'Could not load owner cloud data.');
 return result;
}

async function synchronizeOwnerData(){
 if(!ownerSession.authenticated)return;
 const cloud=await getOwnerCloudState();
 const meta=readOwnerSyncMeta();
 const linked=meta?.email===ownerSession.email;
 const localDirty=ownerSyncDirty||(linked&&meta?.dirty===true);
 if(cloud.revision===0){
  ownerDataRevision=0;ownerDataReady=true;ownerSyncConflict=false;ownerSyncDirty=true;
  ownerSyncedFingerprint=null;
  writeOwnerSyncMeta();
  await pushOwnerState();
  return;
 }
 const localFingerprint=ownerBusinessFingerprint();
 const cloudFingerprint=ownerBusinessFingerprint(cloud.state||{});
 const changedSinceLastSync=linked&&(typeof meta.fingerprint==='string'
  ?meta.fingerprint!==localFingerprint
  :hasLocalBusinessData());
 const hasUnsyncedLocalState=localDirty||changedSinceLastSync;
 if(!linked&&hasLocalBusinessData()){
  showOwnerDataConflict(cloud.state,cloud.revision,'This device has records that are not linked to the owner cloud account.');
  return;
 }
 if(linked&&hasUnsyncedLocalState&&localFingerprint===cloudFingerprint){
  ownerDataRevision=cloud.revision;ownerDataReady=true;ownerSyncDirty=false;ownerSyncConflict=false;
  ownerSyncedFingerprint=localFingerprint;writeOwnerSyncMeta();
  return;
 }
 if(linked&&hasUnsyncedLocalState&&meta.revision!==cloud.revision){
  showOwnerDataConflict(cloud.state,cloud.revision,'This device has unsynchronized edits and the cloud copy has changed since its last sync.');
  return;
 }
 if(linked&&hasUnsyncedLocalState){
  ownerDataRevision=cloud.revision;ownerDataReady=true;ownerSyncConflict=false;ownerSyncDirty=true;
  writeOwnerSyncMeta();
  await pushOwnerState();
  return;
 }
 replaceWithOwnerState(cloud.state);
 ownerDataRevision=cloud.revision;ownerDataReady=true;ownerSyncDirty=false;ownerSyncConflict=false;
 ownerSyncedFingerprint=ownerBusinessFingerprint();
 writeOwnerSyncMeta();
}

function scheduleOwnerSync(){
 clearTimeout(ownerSyncTimer);
 ownerSyncTimer=setTimeout(()=>{pushOwnerState().catch(error=>toast(`Cloud sync failed: ${error.message}`));},500);
}

async function pushOwnerState(){
 if(!ownerSession.authenticated||!ownerDataReady||ownerDataRevision===null||ownerSyncConflict)return;
 if(ownerSyncInFlight){ownerSyncPending=true;return;}
 ownerSyncInFlight=true;
 ownerSyncPending=false;
 const snapshot=JSON.stringify(state);
 let writeCompleted=false;
 try{
  const response=await fetch('/api/owner/state',{method:'PUT',credentials:'same-origin',headers:{'Content-Type':'application/json',Accept:'application/json','X-CSRF-Token':ownerSession.csrfToken},body:JSON.stringify({expectedRevision:ownerDataRevision,state:JSON.parse(snapshot)})});
  const result=await response.json();
  if(response.status===409){
   const cloud=await getOwnerCloudState();
   showOwnerDataConflict(cloud.state,cloud.revision,'Another device saved changes while this device also had edits.');
   return;
  }
  if(!response.ok)throw new Error(result.error||'Could not save owner cloud data.');
  ownerDataRevision=result.revision;
  ownerSyncDirty=JSON.stringify(state)!==snapshot;
  ownerSyncedFingerprint=ownerBusinessFingerprint(JSON.parse(snapshot));
  writeOwnerSyncMeta();
  writeCompleted=true;
 }finally{
  ownerSyncInFlight=false;
  if(ownerSyncPending&&!ownerSyncConflict){ownerSyncPending=false;if(writeCompleted)scheduleOwnerSync();}
 }
}

function syncOwnerAccountButton(){
 const button=$('#ownerAccount');
 if(!button)return;
 const label=ownerSession.authenticated?(state.lang==='ur'?'مالک':'Owner'):(state.lang==='ur'?'مالک لاگ اِن':'Owner login');
 button.innerHTML=`<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="3.5"></circle><path d="M5 20a7 7 0 0 1 14 0"></path></svg><span class="owner-account-label">${label}</span>`;
 button.setAttribute('aria-label',ownerSession.authenticated?`Owner session: ${ownerSession.email}`:'Sign in to owner account');
 button.title=ownerSession.authenticated?ownerSession.email:(state.lang==='ur'?'مالک اکاؤنٹ میں داخل ہوں':'Sign in to owner account');
 button.classList.toggle('is-authenticated',ownerSession.authenticated);
}

async function refreshOwnerSession(){
 try{
  const response=await fetch('/api/auth/session',{credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json'}});
  const result=await response.json();
  if(!response.ok)throw new Error(result.error||'Could not verify the owner session.');
  ownerSession={authenticated:result.authenticated===true,email:result.owner?.email||'',csrfToken:result.csrfToken||'',available:true};
  if(ownerSession.authenticated){
   ownerSyncDirty=false;ownerSyncConflict=false;ownerDataReady=false;ownerDataRevision=null;
   await synchronizeOwnerData();
  }
 }catch(error){
  if(ownerSession.authenticated){ownerSyncConflict=true;toast(`Owner cloud sync failed: ${error.message}`);}
  else ownerSession={authenticated:false,email:'',csrfToken:'',available:false,error:error instanceof TypeError?'Owner sign-in service is unavailable.':error.message};
 }
 syncOwnerAccountButton();
}

function ownerAccountDialog(){
 const urdu=state.lang==='ur';
 if(ownerSession.authenticated){
  const syncStatus=ownerSyncConflict?'Needs attention':ownerSyncDirty?'Sync pending':ownerDataReady?'Synced to owner cloud':'Connecting';
  dialog(urdu?'مالک اکاؤنٹ':'Owner account',`<div class="owner-account-summary"><span class="owner-session-mark">✓</span><div><strong>${esc(ownerSession.email)}</strong><small>Cloud data: ${syncStatus}</small></div></div><div class="notice owner-data-notice">Your bills, clients, suppliers, products and receipts sync through the owner account. Keep using the same account on every device.</div><div class="form-footer"><button class="button outline" id="syncOwnerNow" type="button">Sync now</button><button class="button danger" id="ownerLogout" type="button">${urdu?'سائن آؤٹ':'Sign out'}</button></div>`);
  $('#syncOwnerNow').onclick=async()=>{
   const button=$('#syncOwnerNow');button.disabled=true;
   try{ownerSyncConflict=false;ownerDataReady=false;ownerDataRevision=null;await synchronizeOwnerData();if(!ownerSyncConflict)toast('Owner data sync checked');}
   catch(error){toast(`Cloud sync failed: ${error.message}`);}
   finally{const current=$('#syncOwnerNow');if(current)current.disabled=false;}
  };
  $('#ownerLogout').onclick=async()=>{
   const button=$('#ownerLogout');
   button.disabled=true;
   try{
    const response=await fetch('/api/auth/logout',{method:'POST',credentials:'same-origin',headers:{'X-CSRF-Token':ownerSession.csrfToken}});
    if(!response.ok)throw new Error('Sign-out could not be completed. Try again.');
    ownerSession={authenticated:false,email:'',csrfToken:'',available:true};
    ownerDataReady=false;ownerDataRevision=null;ownerSyncDirty=false;ownerSyncConflict=false;
    dashboardBalanceVisibility.reset();
    closeDialog();
    syncOwnerAccountButton();
    if(tab==='home')home();
    toast(urdu?'سائن آؤٹ ہوگیا':'Signed out');
   }catch(error){
    button.disabled=false;
    toast(error.message||'Sign-out could not be completed.');
   }
  };
  return;
 }

 const title=urdu?'مالک سائن اِن':'Owner Sign in';
 const submitLabel=urdu?'سائن اِن':'Sign in';
 dialog(title,`<form id="ownerLoginForm" class="owner-login-form"><div class="form-field"><label for="ownerEmail">${urdu?'ای میل':'Email address'}</label><input id="ownerEmail" name="email" type="email" autocomplete="username" autocapitalize="none" spellcheck="false" required maxlength="254"></div><div class="form-field"><label for="ownerPassword">${urdu?'پاس ورڈ':'Password'}</label><input id="ownerPassword" name="password" type="password" autocomplete="current-password" required maxlength="1024"></div><p id="ownerLoginError" class="form-error" role="alert" hidden></p><div class="form-footer"><span></span><button class="button gold" id="ownerLoginSubmit" type="submit">${submitLabel}</button></div></form>`);
 $('#ownerLoginForm').addEventListener('submit',async event=>{
  event.preventDefault();
  const submit=$('#ownerLoginSubmit');
  const errorBox=$('#ownerLoginError');
  submit.disabled=true;
  errorBox.hidden=true;
  try{
   const response=await fetch('/api/auth/login',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify({email:$('#ownerEmail').value.trim(),password:$('#ownerPassword').value})});
   const result=await response.json();
   if(!response.ok)throw new Error(result.error||'Sign-in failed.');
   ownerSession={authenticated:true,email:result.owner.email,csrfToken:result.csrfToken,available:true};
   closeDialog();
   syncOwnerAccountButton();
   ownerSyncDirty=false;ownerSyncConflict=false;ownerDataReady=false;ownerDataRevision=null;
   try{
    await synchronizeOwnerData();
    if(!ownerSyncConflict)toast(urdu?'مالک اکاؤنٹ میں داخل ہوگئے':'Owner account signed in and data synced');
   }catch(syncError){
    ownerSyncConflict=true;
    toast(`Signed in, but cloud sync failed: ${syncError.message}`);
   }
  }catch(error){
   errorBox.textContent=error instanceof TypeError
    ?(urdu?'سرور دستیاب نہیں۔ AMS server چلائیں اور دوبارہ کوشش کریں۔':'Sign-in server is unavailable. Start the AMS server and try again.')
    :error.message;
   errorBox.hidden=false;
  }finally{
   submit.disabled=false;
  }
 });
}

function nav(){
 const items=state.lang==='ur'?[
  ['home','⌂','ہوم'],['khata','♙','خاتہ'],['bills','▤','بل'],['stock','▦','اسٹاک'],['more','•••','مزید']
 ]:[['home','⌂','Home'],['khata','♙','Khata'],['bills','▤','Bills'],['stock','▦','Stock'],['more','•••','More']];
 $('#bottomNav').innerHTML=items.map(([id,icon,label])=>`<button class="nav-item ${tab===id?'active':''}" data-tab="${id}"><span class="nav-icon">${icon}</span><span>${label}</span></button>`).join('');
 $$('[data-tab]').forEach(b=>b.onclick=()=>{tab=b.dataset.tab;render();});
}

function shellHeader(title,sub,action=''){return `<div class="page-heading"><div><p class="eyebrow">${state.lang==='ur'?'ای ایم ایس':'AMS BUSINESS'}</p><h1>${title}</h1>${sub?`<p class="subheading">${sub}</p>`:''}</div>${action}</div>`;}

function render(){
 document.documentElement.dir=state.lang==='ur'?'rtl':'ltr';
 document.documentElement.lang=state.lang==='ur'?'ur':'en';
 document.documentElement.dataset.theme=state.theme;
 $('#languageToggle').textContent=state.lang==='ur'?'EN':'اردو';
 syncOwnerAccountButton();
 nav();
 if(tab!=='home')dashboardBalanceVisibility.reset();
 if(tab==='home')home(); else if(tab==='khata')khata(); else if(tab==='bills')bills(); else if(tab==='stock')stock(); else more();
}

function home(){
 const receivable=state.parties.reduce((s,p)=>s+Number(p.customerBalance||0),0);
 const payable=state.parties.reduce((s,p)=>s+Number(p.supplierBalance||0),0);
 const totalSales=state.bills.filter(b=>b.kind==='sale').reduce((s,b)=>s+billTotal(b),0);
 const paid=state.bills.filter(b=>b.kind==='sale').reduce((s,b)=>s+Number(b.paid||0),0)+state.payments.filter(p=>p.type==='INBOUND').reduce((s,p)=>s+Number(p.amount||0),0);
 const eyeIcon=dashboardBalanceVisibility.visible
  ?'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 3l18 18M10.6 10.6a2 2 0 002.8 2.8"/><path d="M9.9 5.2A10.7 10.7 0 0112 5c5.4 0 9 7 9 7a15.7 15.7 0 01-3.1 3.8M6.2 6.2C3.9 7.8 3 12 3 12s3.6 7 9 7c1 0 1.9-.2 2.8-.6"/></svg>'
  :'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12s3.6-7 9-7 9 7 9 7-3.6 7-9 7-9-7-9-7z"/><circle cx="12" cy="12" r="3"/></svg>';
 const visibilityLabel=dashboardBalanceVisibility.visible?'Hide dashboard balances':'Show dashboard balances';
 const storageSubtitle=ownerSession.authenticated?'Owner data syncs to your private account':'Records stay on this device until you sign in';
 $('#mainContent').innerHTML=`${shellHeader(state.lang==='ur'?'آج کا خلاصہ':'Today at a glance',state.lang==='ur'?'مالک اکاؤنٹ میں داخل ہوں تو ریکارڈ ہم وقت ہوتے ہیں':storageSubtitle,`<div class="dashboard-heading-actions"><button class="balance-visibility-toggle" id="toggleDashboardBalances" type="button" aria-label="${visibilityLabel}" title="${visibilityLabel}" aria-pressed="${dashboardBalanceVisibility.visible}">${eyeIcon}</button><button class="button gold" id="quickBill"><span class="plus">＋</span> ${state.lang==='ur'?'نیا بل':'New Bill'}</button></div>`)}
 <div class="dashboard-grid"><section class="panel balances-panel"><div class="panel-head"><div><h2>${state.lang==='ur'?'خاتہ اور لینا دینا':'Clients & Khata'}</h2><p>${state.lang==='ur'?'گاہک کے کھاتے':'Customer account balances'}</p></div><span class="status paid">${state.parties.length} active</span></div><div class="balance-grid"><div class="balance-item"><div class="balance-label"><i class="balance-dot"></i>${state.lang==='ur'?'کل لینا':'Total Lena'}</div><strong class="balance-value positive">${dashboardBalanceVisibility.format(receivable)}</strong><div class="balance-foot">${state.lang==='ur'?'آپ کو وصولی ہے':'Receivable'}</div></div><div class="balance-item"><div class="balance-label"><i class="balance-dot red"></i>${state.lang==='ur'?'کل دینا':'Total Dena'}</div><strong class="balance-value negative">${dashboardBalanceVisibility.format(payable)}</strong><div class="balance-foot">${state.lang==='ur'?'سپلائرز کو ادائیگی':'Supplier payable'}</div></div></div></section>
 <aside class="panel quick-actions"><div><p class="eyebrow">${state.lang==='ur'?'فوری عمل':'QUICK ACTIONS'}</p><h2>${state.lang==='ur'?'بل بنائیں':'Create & send'}</h2><p>${state.lang==='ur'?'گاہک منتخب کریں، اشیاء شامل کریں اور WhatsApp پر بل بھیجیں۔':'Select a customer, add items and send the bill on WhatsApp.'}</p></div><div class="quick-buttons"><button class="button" id="quickClient">＋ ${state.lang==='ur'?'گاہک':'Add Client'}</button><button class="button outline" id="quickStock">＋ ${state.lang==='ur'?'نیا اشیا':'Add Item'}</button><button class="button outline" id="quickReceivePayment">＋ Receive Payment</button></div></aside></div>
 <div class="stat-strip"><div class="mini-stat"><span>${state.lang==='ur'?'کل فروخت':'Total Sales'}</span><strong>${dashboardBalanceVisibility.format(totalSales)}</strong></div><div class="mini-stat"><span>${state.lang==='ur'?'رقم وصول':'Collected'}</span><strong>${dashboardBalanceVisibility.format(paid)}</strong></div><div class="mini-stat"><span>${state.lang==='ur'?'محفوظ بل':'Saved Bills'}</span><strong>${state.bills.length}</strong></div></div>
 <div class="section-row"><h2>${state.lang==='ur'?'حالیہ بل':'Recent Bills'}</h2><button class="text-button" id="viewBills">${state.lang==='ur'?'سب دیکھیں':'View all'}</button></div>${recentTable()}`;
 $('#toggleDashboardBalances').onclick=()=>{dashboardBalanceVisibility.toggle();home();};
 $('#quickBill').onclick=()=>openBill();$('#quickClient').onclick=()=>openParty();$('#quickStock').onclick=()=>openProduct();$('#quickReceivePayment').onclick=()=>openCustomerPayment();$('#viewBills').onclick=()=>{tab='bills';render();};const emptyBill=$('#emptyBill');if(emptyBill)emptyBill.onclick=()=>openBill();
}

function recentTable(){
 if(!state.bills.length)return `<div class="panel empty-state"><div class="empty-icon">A</div><h2>No bills yet</h2><p>Your first saved bill will appear here.</p><button class="button" id="emptyBill">＋ Make a Bill</button></div>`;
 const rows=state.bills.slice().reverse().slice(0,8).map(b=>`<tr><td><span class="table-title">${esc(b.id)}</span><span class="table-meta">${esc(b.party||'Walk-in')}</span></td><td>${esc(b.date)}</td><td><span class="status paid">Saved</span></td><td class="amount">${dashboardBalanceVisibility.format(billTotal(b))}</td></tr>`).join('');

 return `<div class="panel table-wrap"><table><thead><tr><th>Bill</th><th>Date</th><th>Status</th><th>Amount</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

function khata(){
 const isSupplier=partyPage==='suppliers';
 const parties=state.parties.filter(p=>isSupplier?p.type==='Supplier'||p.type==='Both':p.type==='Customer'||p.type==='Both');
 const balance=p=>isSupplier?Number(p.supplierBalance||0):Number(p.customerBalance||0);
 const rows=parties.map(p=>`<article class="party-card"><div class="party-top"><div><div class="party-name">${esc(p.name)}</div><div class="party-phone">${esc(p.phone||'No phone')}</div></div><span class="stock-count">${isSupplier?'Supplier':'Customer'}</span></div><div class="party-balance ${balance(p)>=0?'positive':'negative'}">${money(Math.abs(balance(p)))}</div><div class="card-actions">${isSupplier?`<button class="button small" data-pay-supplier="${p.id}">Record payment</button>`:`<button class="button small outline" data-party-bill="${p.id}">Make Bill</button><button class="button small" data-receive-customer="${p.id}">Receive Payment</button>`}<button class="button small outline" data-party-ledger="${p.id}">Ledger</button></div></article>`).join('');
 const pageTitle=isSupplier?'Suppliers & Purchases':'Clients & Khata';
 $('#mainContent').innerHTML=`${shellHeader(pageTitle,isSupplier?'Suppliers who provide materials and production supplies':'Customer accounts and receivables',`<button class="button gold" id="addParty">＋ Add ${isSupplier?'Supplier':'Client'}</button>`)}<div class="party-switch" role="tablist"><button class="filter-tab ${!isSupplier?'active':''}" id="clientsTab" role="tab" aria-selected="${!isSupplier}">Clients (${state.parties.filter(p=>p.type==='Customer'||p.type==='Both').length})</button><button class="filter-tab ${isSupplier?'active':''}" id="suppliersTab" role="tab" aria-selected="${isSupplier}">Suppliers (${state.parties.filter(p=>p.type==='Supplier'||p.type==='Both').length})</button></div><div class="toolbar"><div class="search-wrap"><input class="search-input" id="partySearch" placeholder="Search name or phone"></div></div><div class="party-grid">${rows||`<div class="panel empty-state"><div class="empty-icon">A</div><h2>No ${isSupplier?'suppliers':'clients'} yet</h2><p>Add your first ${isSupplier?'supplier':'customer'} to keep the directory and balance here.</p></div>`}</div>`;
 $('#clientsTab').onclick=()=>{partyPage='clients';khata();};$('#suppliersTab').onclick=()=>{partyPage='suppliers';khata();};
 $('#addParty').onclick=()=>openParty(isSupplier?'Supplier':'Customer');const search=$('#partySearch');if(search)search.oninput=()=>{const q=search.value.toLowerCase();$$('.party-card').forEach(c=>c.style.display=c.textContent.toLowerCase().includes(q)?'block':'none');};
 $$('[data-party-bill]').forEach(b=>b.onclick=()=>openBill(b.dataset.partyBill));$$('[data-receive-customer]').forEach(b=>b.onclick=()=>openCustomerPayment(state.parties.find(p=>p.id===b.dataset.receiveCustomer)));$$('[data-pay-supplier]').forEach(b=>b.onclick=()=>openSupplierPayment(state.parties.find(p=>p.id===b.dataset.paySupplier)));$$('[data-party-ledger]').forEach(b=>b.onclick=()=>openPartyLedger(state.parties.find(p=>p.id===b.dataset.partyLedger),isSupplier));
}

function bills(){
 const documentType=b=>b.kind==='supplier-payment'?'Payment voucher':b.kind==='customer-receipt'?'Payment receipt':'Invoice';
 const rows=state.bills.slice().reverse().map(b=>`<tr><td><button class="text-button bill-open" data-preview="${b.id}">${esc(b.id)}</button><span class="table-meta">${esc(b.party||'Walk-in')} · ${documentType(b)}</span></td><td>${esc(b.date)}</td><td class="amount">${money(billTotal(b))}</td><td><button class="text-button" data-image="${b.id}">Share image</button> <button class="text-button" data-pdf="${b.id}">Save PDF</button></td></tr>`).join('');
 $('#mainContent').innerHTML=`${shellHeader('Bills, Receipts & Vouchers','Saved invoices, customer receipts and supplier payment vouchers',`<button class="button gold" id="newBill">＋ New Bill</button>`)}<div class="panel table-wrap">${rows?`<table><thead><tr><th>Document</th><th>Date</th><th>Amount</th><th>Action</th></tr></thead><tbody>${rows}</tbody></table>`:'<div class="empty-state"><div class="empty-icon">A</div><h2>No bills yet</h2><p>Saved bills and payment vouchers will appear here.</p></div>'}</div>`;
 $('#newBill').onclick=()=>openBill();$$('[data-preview]').forEach(b=>b.onclick=()=>openBillPreview(state.bills.find(x=>x.id===b.dataset.preview)));$$('[data-image]').forEach(b=>b.onclick=()=>shareBillImage(state.bills.find(x=>x.id===b.dataset.image)));$$('[data-pdf]').forEach(b=>b.onclick=()=>printBill(state.bills.find(x=>x.id===b.dataset.pdf)));
}

function stock(){
 const rows=state.products.map(p=>`<article class="product-card"><div class="product-top"><div><div class="product-name">${esc(p.name)}</div><div class="product-meta">Stock: ${Number(p.stock||0)}</div></div><strong>${money(p.rate)}</strong></div><div class="card-actions"><button class="button small outline" data-edit-product="${esc(p.id)}">Edit item</button></div></article>`).join('');
 $('#mainContent').innerHTML=`${shellHeader(state.lang==='ur'?'اسٹاک':'Stock & Items','Saved products',`<button class="button gold" id="addProduct">＋ ${state.lang==='ur'?'اشیا':'Add Item'}</button>`)}<div class="product-grid">${rows||'<div class="panel empty-state"><div class="empty-icon">A</div><h2>No items yet</h2><p>Add items once and reuse them in every bill.</p></div>'}</div>`;
 $('#addProduct').onclick=openProduct;
 $$('[data-edit-product]').forEach(button=>button.onclick=()=>openProduct(state.products.find(p=>p.id===button.dataset.editProduct)));
}

function more(){
 const options=[["backup","↥","Local Backup","Export or restore JSON"],["language","文","Language","English / Urdu"],["theme","◐","Theme","Light / Dark"],["company","A","Company","Profile and address"],["about","i","About","Privacy and app details"]];
 $('#mainContent').innerHTML=`${shellHeader(state.lang==='ur'?'مزید':'More','Business tools')}<div class="more-grid">${options.map(([id,icon,title,sub])=>`<button class="more-option" data-more="${id}"><span class="option-icon">${icon}</span><strong>${title}</strong><small>${sub}</small></button>`).join('')}</div>`;
 $$('[data-more]').forEach(b=>b.onclick=()=>{const id=b.dataset.more;if(id==='backup')backupDialog();else if(id==='language')openLanguage();else if(id==='theme')toggleTheme();else if(id==='company')companyDialog();else toast(ownerSession.authenticated?'Private owner account • cloud sync enabled':'Private offline app • sign in to enable owner sync');});
}

function dialog(title,body,wide=false){$('#dialogRoot').innerHTML=`<div class="dialog-backdrop"><section class="dialog ${wide?'wide':''}"><header class="dialog-head"><h2>${title}</h2><button class="close-button" aria-label="Close">×</button></header><div class="dialog-body">${body}</div></section></div>`;$('.close-button').onclick=closeDialog;$('.dialog-backdrop').onclick=e=>{if(e.target.classList.contains('dialog-backdrop'))closeDialog();};}
function closeDialog(){if(activeBillImageUrl){URL.revokeObjectURL(activeBillImageUrl);activeBillImageUrl='';}$('#dialogRoot').innerHTML='';}
async function openBillPreview(b){if(!b)return;dialog('Bill image',`<div class="bill-image-loading" id="billImageLoading">Preparing image…</div><img class="bill-image-preview" id="billImagePreview" alt="${esc(b.id)} invoice preview" hidden><div class="form-footer"><a class="button outline" id="downloadBillImage" download="${esc(b.id)}.png">Download PNG</a><button class="button gold" id="shareBillPreview">Share image</button></div>`);$('#shareBillPreview').onclick=()=>shareBillImage(b);try{const {blob}=await drawBillCanvas(b);activeBillImageUrl=URL.createObjectURL(blob);const image=$('#billImagePreview');image.src=activeBillImageUrl;image.hidden=false;$('#billImageLoading').remove();$('#downloadBillImage').href=activeBillImageUrl;}catch(error){$('#billImageLoading').textContent='Could not create bill image';}}
function openParty(defaultType='Customer'){dialog(`Add ${defaultType}`,`<div class="form-grid"><div class="form-field"><label>Name *</label><input id="pName" required></div><div class="form-field"><label>Phone / WhatsApp</label><input id="pPhone" inputmode="tel"></div><div class="form-field"><label>Type</label><select id="pType"><option ${defaultType==='Customer'?'selected':''}>Customer</option><option ${defaultType==='Supplier'?'selected':''}>Supplier</option><option>Both</option></select></div><div class="form-field"><label>Opening balance</label><input id="pBalance" type="number" min="0" value="0"></div><div class="form-field"><label>Balance direction</label><select id="pDirection"><option value="Lena">Lena — customer owes us</option><option value="Dena" ${defaultType==='Supplier'?'selected':''}>Dena — we owe supplier</option></select></div><div class="form-field full"><label>Address</label><textarea id="pAddress"></textarea></div></div><div class="form-footer"><span></span><button class="button" id="saveParty">Save ${defaultType}</button></div>`);$('#saveParty').onclick=()=>{const name=$('#pName').value.trim();if(!name)return toast('Name required');let type=$('#pType').value;const direction=$('#pDirection').value,opening=Number($('#pBalance').value||0);if((type==='Customer'&&direction==='Dena')||(type==='Supplier'&&direction==='Lena'))type='Both';state.parties.push({id:'P-'+uid(),name,phone:$('#pPhone').value.trim(),type,openingDirection:direction,customerBalance:direction==='Lena'?opening:0,supplierBalance:direction==='Dena'?opening:0,address:$('#pAddress').value.trim()});save();closeDialog();render();toast(`${type} saved`);};}
function openCustomerPayment(customer=null){
 const customers=state.parties.filter(p=>p.type==='Customer'||p.type==='Both');
 if(customer&&!customers.some(p=>p.id===customer.id))return toast('Select a customer account');
 if(!customers.length){toast('Add a customer before receiving payment');return;}
 const customerOptions=customers.map(p=>`<option value="${esc(p.id)}" ${customer?.id===p.id?'selected':''}>${esc(p.name)}${p.phone?` · ${esc(p.phone)}`:''}</option>`).join('');
 dialog('Receive Payment',`<div class="form-grid"><div class="form-field full"><label for="customerPaymentParty">Customer *</label><select id="customerPaymentParty" ${customer?'disabled':''}>${customerOptions}</select></div><div class="form-field full"><label for="customerPaymentAmount">Amount received (PKR) *</label><input id="customerPaymentAmount" type="number" min="0.01" step="0.01" inputmode="decimal" required></div><div class="form-field"><label for="customerPaymentMethod">Payment method</label><select id="customerPaymentMethod"><option>Cash</option><option>Bank Transfer</option><option>JazzCash</option><option>Easypaisa</option></select></div><div class="form-field full"><label for="customerPaymentNote">Reference / note</label><input id="customerPaymentNote" maxlength="160" placeholder="Optional payment reference"></div></div><p class="form-help">Any amount above the current receivable is kept as customer credit. This receipt does not create a bill or add products.</p><div class="form-footer"><span></span><button class="button gold" id="saveCustomerPayment" type="button">Record Payment</button></div>`);
 $('#saveCustomerPayment').onclick=()=>{
  const amountValue=Number($('#customerPaymentAmount').value),amountPaisa=Math.round((amountValue+Number.EPSILON)*100);
  if(!Number.isFinite(amountPaisa)||amountPaisa<=0)return toast('Enter a valid payment amount');
  const selectedCustomer=customers.find(p=>p.id===$('#customerPaymentParty').value);
  if(!selectedCustomer)return toast('Select a customer account');
  const previousBalance=Number(selectedCustomer.customerBalance??selectedCustomer.balance??0);
  if(!Number.isFinite(previousBalance))return toast('Customer balance is invalid; payment was not saved');
  const amount=amountPaisa/100,remainingBalance=previousBalance-amount,date=now(),timestamp=Date.now();
  const payment={id:`REC-${uid()}-${state.payments.length+1}`,partyId:selectedCustomer.id,party:selectedCustomer.name,type:'INBOUND',amount,amountPaisa,method:$('#customerPaymentMethod').value,note:$('#customerPaymentNote').value.trim(),date,timestamp,previousBalance,remainingBalance,unallocatedAmount:Math.max(0,amount-Math.max(0,previousBalance))};
  const receipt={id:payment.id,kind:'customer-receipt',party:payment.party,partyId:payment.partyId,phone:selectedCustomer.phone||'',items:[{name:'Customer payment received',qty:1,rate:amount}],discount:0,delivery:0,paid:amount,paymentMethod:payment.method,note:payment.note,previousBalance,remainingBalance,date,timestamp};
  selectedCustomer.customerBalance=remainingBalance;
  selectedCustomer.balance=remainingBalance;
  state.payments.push(payment);
  state.bills.push(receipt);
  save();
  closeDialog();
  if(tab==='home')home();else khata();
  openCustomerPaymentReceipt(payment);
 };
}
function openCustomerPaymentReceipt(payment){
 const receipt=state.bills.find(b=>b.id===payment.id&&b.kind==='customer-receipt');
 dialog('Payment received',`<section class="payment-receipt"><div class="payment-receipt-mark" aria-hidden="true">✓</div><p class="eyebrow">PAYMENT RECEIPT</p><strong class="payment-receipt-amount">${money(payment.amount)}</strong><dl><div><dt>Receipt number</dt><dd>${esc(payment.id)}</dd></div><div><dt>Customer</dt><dd>${esc(payment.party)}</dd></div><div><dt>Received</dt><dd>${esc(payment.date)}</dd></div><div><dt>Method</dt><dd>${esc(payment.method)}</dd></div>${payment.note?`<div><dt>Reference</dt><dd>${esc(payment.note)}</dd></div>`:''}</dl><p class="form-help">Saved under Bills as a payment receipt. Check Owner account for cloud sync status.</p></section><div class="form-footer"><button class="button outline" id="sharePaymentReceipt" type="button">Share receipt image</button><button class="button gold" id="savePaymentReceiptPdf" type="button">Save PDF</button><button class="button" id="closePaymentReceipt" type="button">Done</button></div>`);
 $('#sharePaymentReceipt').onclick=()=>shareBillImage(receipt);
 $('#savePaymentReceiptPdf').onclick=()=>printBill(receipt);
 $('#closePaymentReceipt').onclick=closeDialog;
}
function openSupplierPayment(supplier){if(!supplier)return;dialog(`Pay ${esc(supplier.name)}`,`<div class="form-grid"><div class="form-field full"><label>Amount paid (PKR) *</label><input id="supplierPayAmount" type="number" min="0.01" step="0.01" inputmode="decimal"></div><div class="form-field"><label>Payment method</label><select id="supplierPayMethod"><option>Cash</option><option>Bank Transfer</option><option>JazzCash</option><option>Easypaisa</option></select></div><div class="form-field full"><label>Items / payment note</label><input id="supplierPayNote" placeholder="Goods or purchase reference"></div></div><div class="notice">Current payable: ${money(supplier.supplierBalance||0)}</div><div class="form-footer"><span></span><button class="button gold" id="saveSupplierPayment">Save & Make Voucher</button></div>`);$('#saveSupplierPayment').onclick=()=>{const amount=Number($('#supplierPayAmount').value);if(!Number.isFinite(amount)||amount<=0)return toast('Enter a payment amount');const note=$('#supplierPayNote').value.trim(),previousPayable=Number(supplier.supplierBalance||0),remainingPayable=previousPayable-amount;const voucher={id:'PAY-'+uid(),kind:'supplier-payment',party:supplier.name,partyId:supplier.id,supplierId:supplier.id,phone:supplier.phone||'',items:[{name:note||'Payment to supplier',qty:1,rate:amount}],discount:0,delivery:0,paid:amount,previousPayable,remainingPayable,paymentMethod:$('#supplierPayMethod').value,note,date:now(),timestamp:Date.now()};supplier.supplierBalance=remainingPayable;state.bills.push(voucher);state.payments.push({id:voucher.id,partyId:supplier.id,party:supplier.name,type:'OUTBOUND',amount,method:voucher.paymentMethod,note,date:voucher.date,previousPayable,remainingPayable});save();closeDialog();tab='bills';render();shareBillImage(voucher);};}
function openPartyLedger(party,isSupplier){if(!party)return;const field=isSupplier?'supplierId':'partyId',paymentType=isSupplier?'OUTBOUND':'INBOUND',payments=state.payments.filter(p=>p.partyId===party.id&&p.type===paymentType),bills=state.bills.filter(b=>b[field]===party.id&&b.kind!=='supplier-payment'&&b.kind!=='customer-receipt'),records=[...payments,...bills].sort((a,b)=>(a.timestamp||Date.parse(a.date)||0)-(b.timestamp||Date.parse(b.date)||0));const rows=records.map(r=>`<tr><td>${esc(r.date||'')}</td><td>${esc(r.id)}</td><td>${money(r.amount??billTotal(r))}</td></tr>`).join('');dialog(`${esc(party.name)} ledger`,`<div class="notice">Balance: ${money(isSupplier?party.supplierBalance:party.customerBalance)}</div><div class="panel table-wrap"><table><thead><tr><th>Date</th><th>Entry</th><th>Amount</th></tr></thead><tbody>${rows||'<tr><td colspan="3">No entries yet</td></tr>'}</tbody></table></div>`);}
function openProduct(product=null){const editing=!!product;dialog(editing?'Edit Item':'Add Item',`<div class="form-grid"><div class="form-field full"><label>Item name *</label><input id="iName" value="${esc(product?.name||'')}"></div><div class="form-field"><label>Selling rate (PKR)</label><input id="iRate" type="number" min="0" step="0.01" value="${esc(product?.rate??'')}"></div><div class="form-field"><label>Stock quantity</label><input id="iStock" type="number" step="0.001" value="${esc(product?.stock??'0')}"></div></div><div class="form-footer"><span></span><button class="button" id="saveProduct">${editing?'Update Item':'Save Item'}</button></div>`);$('#saveProduct').onclick=()=>{const name=$('#iName').value.trim();if(!name)return toast('Item name required');if(editing)Object.assign(product,{name,rate:Number($('#iRate').value||0),stock:Number($('#iStock').value||0)});else state.products.push({id:'I-'+uid(),name,rate:Number($('#iRate').value||0),stock:Number($('#iStock').value||0)});save();closeDialog();render();toast(editing?'Item updated':'Item saved');};}

function openBillLegacy(partyId){
 const party=state.parties.find(p=>p.id===partyId);
 const options=state.parties.map(p=>`<option value="${p.id}" ${partyId===p.id?'selected':''}>${esc(p.name)} - ${esc(p.phone||'')}</option>`).join('');
 const catalog=state.products.map(p=>`<option value="${p.id}">${esc(p.name)} — ${money(p.rate)}</option>`).join('');
 dialog('Quick Bill',`<div class="form-grid"><div class="form-field"><label>Customer</label><select id="bParty"><option value="">Walk-in customer</option>${options}</select></div><div class="form-field"><label>Bill date / time</label><input id="bDate" value="${esc(now())}" readonly></div><div class="form-field full"><label>WhatsApp number</label><input id="bPhone" inputmode="tel" placeholder="0308XXXXXXX" value="${esc(party?.phone||'')}"></div></div><div class="line-items" id="billLines"><div class="line-item"><div class="form-field product-field"><label>Item</label><input id="lineName" list="catalogItems"><datalist id="catalogItems">${catalog}</datalist></div><div class="form-field"><label>Qty</label><input id="lineQty" type="number" value="1" min="0"></div><div class="form-field"><label>Rate</label><input id="lineRate" type="number" value="0"></div><button class="remove-line" id="addLine" title="Add line">＋</button></div></div><div class="form-grid" style="margin-top:14px"><div class="form-field"><label>Discount</label><input id="bDiscount" type="number" value="0"></div><div class="form-field"><label>Delivery</label><input id="bDelivery" type="number" value="0"></div><div class="form-field"><label>Paid now</label><input id="bPaid" type="number" value="0"></div></div><div class="live-preview"><div class="preview-caption">Live bill preview • <span id="liveTime"></span></div><div class="invoice-paper" id="billPreview"></div></div><div class="form-footer"><button class="button outline" id="previewOnly">Preview</button><button class="button" id="saveBill">Save & Send WhatsApp</button></div>`,true);
 let lines=[]; const refresh=()=>{const name=$('#lineName').value.trim();const draft=name?[{name,qty:Number($('#lineQty').value||1),rate:Number($('#lineRate').value||0)},...lines]:lines;const disc=Number($('#bDiscount').value||0),delivery=Number($('#bDelivery').value||0),paid=Number($('#bPaid').value||0);const subtotal=draft.reduce((s,i)=>s+i.qty*i.rate,0);const total=subtotal-disc+delivery;const remaining=Math.max(0,total-paid);const partyId=$('#bParty').value;const party=state.parties.find(p=>p.id===partyId);$('#liveTime').textContent=now();$('#billPreview').innerHTML=invoicePreview(draft,party||null,subtotal,disc,delivery,total,paid,remaining);};
 $('#addLine').onclick=()=>{const name=$('#lineName').value.trim(),qty=Number($('#lineQty').value||1),rate=Number($('#lineRate').value||0);if(!name)return toast('Enter item name');lines.push({name,qty,rate});const product=state.products.find(p=>p.name===name);if(product&&Number($('#lineQty').value)>0)product.stock=Math.max(0,Number(product.stock||0)-Number($('#lineQty').value));$('#lineName').value='';$('#lineQty').value='1';$('#lineRate').value='0';refresh();};
 ['#lineName','#lineQty','#lineRate','#bDiscount','#bDelivery','#bPaid','#bParty','#bPhone'].forEach(s=>$(s).addEventListener('input',refresh));
 $('#bParty').addEventListener('change',()=>{const selected=state.parties.find(p=>p.id===$('#bParty').value);$('#bPhone').value=selected?.phone||'';refresh();});
 refresh(); const timer=setInterval(()=>{if($('#liveTime'))$('#liveTime').textContent=now();else clearInterval(timer)},1000);
 $('#previewOnly').onclick=()=>{const name=$('#lineName').value.trim();if(name&&!lines.some(i=>i.name===name))lines.push({name,qty:Number($('#lineQty').value||1),rate:Number($('#lineRate').value||0)});if(!lines.length)return toast('Add at least one item');const partyId=$('#bParty').value;const party=state.parties.find(p=>p.id===partyId);const bill={id:'AMS-'+uid(),party:party?.name||'Walk-in',partyId:partyId||'',phone:$('#bPhone').value.trim()||party?.phone||'',items:[...lines],discount:Number($('#bDiscount').value||0),delivery:Number($('#bDelivery').value||0),paid:Number($('#bPaid').value||0),date:now(),timestamp:Date.now()};printBill(bill);};
 $('#saveBill').onclick=()=>{const name=$('#lineName').value.trim();if(name&&!lines.some(i=>i.name===name))lines.push({name,qty:Number($('#lineQty').value||1),rate:Number($('#lineRate').value||0)});if(!lines.length)return toast('Add at least one item');const partyId=$('#bParty').value;const party=state.parties.find(p=>p.id===partyId);const bill={id:'AMS-'+uid(),party:party?.name||'Walk-in',partyId:partyId||'',phone:$('#bPhone').value.trim()||party?.phone||'',items:lines,discount:Number($('#bDiscount').value||0),delivery:Number($('#bDelivery').value||0),paid:Number($('#bPaid').value||0),date:now(),timestamp:Date.now()};state.bills.push(bill);for(const item of lines){const product=state.products.find(p=>p.name===item.name);if(!product)state.products.push({id:'I-'+uid(),name:item.name,rate:item.rate,stock:0});}if(party){party.balance=Number(party.balance||0)+(billTotal(bill)-Number(bill.paid||0));}save();closeDialog();tab='bills';render();toast('Bill saved on this phone');shareOptions(bill);};
}

function invoicePreview(items,party,subtotal,discount,delivery,total,paid,remaining){const rows=items.map(i=>`<tr><td>${esc(i.name)}</td><td>${i.qty}</td><td>${money(i.rate)}</td><td>${money(i.qty*i.rate)}</td></tr>`).join('');return `<div class="invoice-brand"><div><h2>ASHFAQ MUGHAL <span style="color:#c8a15a">&amp;</span> <span style="font-size:.82em">SON<sup style="font-size:.55em;color:#c8a15a">'</sup>S</span></h2><p>MANUFACTURING & TRADING • ${COMPANY.address.toUpperCase()}</p></div><img class="invoice-seal" src="ams_company_logo.png" alt="AMS crest"></div><div class="invoice-details"><div><strong>Bill to</strong><p>${esc(party?.name||'Walk-in Customer')}</p><p>${esc(party?.phone||'')}</p></div><div style="text-align:right"><strong>${now()}</strong><p>03086555653</p></div></div><div class="table-wrap"><table><thead><tr><th>Item</th><th>Qty</th><th>Rate</th><th>Amount</th></tr></thead><tbody>${rows}</tbody></table></div><div class="receipt-totals"><div><span>Subtotal</span><b>${money(subtotal)}</b></div><div><span>Discount</span><b>${money(discount)}</b></div><div><span>Delivery</span><b>${money(delivery)}</b></div><div class="receipt-grand"><span>Grand Total</span><b>${money(total)}</b></div><div><span>Paid Now</span><b>${money(paid)}</b></div><div><span>Remaining</span><b>${money(remaining)}</b></div></div><p class="invoice-note">Gujranwala, Pakistan • 03086555653</p><div class="invoice-signature"><div class="authorized-signature"><strong>𝓐𝓼𝓱𝓯𝓪𝓺 𝓜𝓾𝓰𝓱𝓪𝓵</strong><span>Authorized Signature</span></div></div>`;}

function whatsappUrl(b){const phone=(b.phone||'').replace(/\D/g,'');const intl=phone.startsWith('92')?phone:phone.startsWith('0')?'92'+phone.slice(1):phone;return intl?`https://wa.me/${intl}`:'https://wa.me/';}
drawBillCanvas=function drawContentSizedBillImage(b){return new Promise((resolve,reject)=>{const scale=2,width=1240,pad=84,rowHeight=76,items=b.items||[],total=billTotal(b),subtotal=items.reduce((sum,item)=>sum+item.qty*item.rate,0),remaining=Math.max(0,total-Number(b.paid||0)),adjustment=total-subtotal,isVoucher=b.kind==='supplier-payment',supplier=state.parties.find(p=>p.id===b.supplierId),remainingPayable=Number(b.remainingPayable??supplier?.supplierBalance??0),previousPayable=Number(b.previousPayable??(remainingPayable+Number(b.paid||0)));const summary=isVoucher?[['PAYABLE BEFORE PAYMENT',previousPayable],['PAYMENT MADE',Number(b.paid||0)],['PAYMENT METHOD',b.paymentMethod||'Cash'],['REMAINING PAYABLE',remainingPayable]]:[['Subtotal',subtotal],...(adjustment?[['Adjustments',adjustment]]:[]),['GRAND TOTAL',total],['Paid',Number(b.paid||0)],['REMAINING',remaining]];const summaryHeight=44+summary.length*38,height=Math.max(880+Math.max(1,items.length)*rowHeight,508+Math.max(1,items.length)*rowHeight+28+summaryHeight+130),canvas=document.createElement('canvas');canvas.width=width*scale;canvas.height=height*scale;const ctx=canvas.getContext('2d');ctx.scale(scale,scale);ctx.save();ctx.beginPath();ctx.roundRect(0,0,width,height,34);ctx.clip();ctx.fillStyle='#fffefa';ctx.fillRect(0,0,width,height);ctx.fillStyle='#10243b';ctx.fillRect(0,0,width,18);ctx.fillStyle='#c8a15a';ctx.fillRect(0,18,width,7);const logo=new Image();logo.onload=()=>{ctx.drawImage(logo,pad,64,174,174);ctx.fillStyle='#10243b';ctx.font='700 43px Georgia, serif';ctx.fillText("ASHFAQ MUGHAL & SON'S",pad+205,112);ctx.fillStyle='#a47d38';ctx.font='600 19px Arial, sans-serif';ctx.fillText('MANUFACTURING & TRADING  •  GUJRANWALA, PAKISTAN',pad+207,153);ctx.fillStyle='#526170';ctx.font='20px Arial, sans-serif';ctx.fillText(`${COMPANY.address}  •  ${COMPANY.phone}`,pad+207,190);ctx.strokeStyle='#c8a15a';ctx.lineWidth=3;ctx.beginPath();ctx.moveTo(pad,258);ctx.lineTo(width-pad,258);ctx.stroke();ctx.fillStyle='#526170';ctx.font='700 16px Arial, sans-serif';ctx.fillText(isVoucher?'PAID TO SUPPLIER':'BILL TO',pad,300);ctx.fillStyle='#10243b';ctx.font='600 24px Arial, sans-serif';ctx.fillText(String(b.party||'Walk-in Customer').slice(0,46),pad,336);ctx.fillStyle='#526170';ctx.font='18px Arial, sans-serif';ctx.fillText(b.phone||'',pad,365);if(isVoucher&&b.note)ctx.fillText(String(b.note).slice(0,50),pad,392);ctx.textAlign='right';ctx.fillStyle='#526170';ctx.font='18px Arial, sans-serif';ctx.fillText(`${isVoucher?'VOUCHER':'BILL'} # ${b.id}`,width-pad,300);ctx.fillText(b.date||'',width-pad,334);ctx.textAlign='left';let y=420;ctx.fillStyle='#10243b';ctx.fillRect(pad,y,width-pad*2,58);ctx.fillStyle='#fff';ctx.font='700 17px Arial, sans-serif';ctx.fillText('ITEM',pad+20,y+36);ctx.textAlign='right';ctx.fillText('QTY',width-pad-390,y+36);ctx.fillText('RATE',width-pad-210,y+36);ctx.fillText('AMOUNT',width-pad-20,y+36);ctx.textAlign='left';y+=58;items.forEach((item,index)=>{ctx.fillStyle=index%2?'#fffefa':'#f6f3eb';ctx.fillRect(pad,y,width-pad*2,rowHeight);ctx.fillStyle='#182d43';ctx.font='20px Arial, sans-serif';ctx.fillText(String(item.name).slice(0,52),pad+20,y+46,520);ctx.textAlign='right';ctx.fillText(String(item.qty),width-pad-390,y+46);ctx.fillText(money(item.rate),width-pad-210,y+46);ctx.font='700 20px Arial, sans-serif';ctx.fillText(money(item.qty*item.rate),width-pad-20,y+46);ctx.textAlign='left';y+=rowHeight;});y+=28;const boxX=width-470,boxWidth=width-pad-boxX,boxHeight=summaryHeight;ctx.fillStyle='#f3efe4';ctx.fillRect(boxX,y,boxWidth,boxHeight);ctx.fillStyle='#10243b';ctx.fillRect(boxX,y,7,boxHeight);summary.forEach(([label,value],index)=>{const yy=y+32+index*38;const emphasis=label==='GRAND TOTAL'||label==='REMAINING'||label==='REMAINING PAYABLE';ctx.fillStyle=emphasis?'#10243b':'#526170';ctx.font=emphasis?'700 19px Arial, sans-serif':'18px Arial, sans-serif';ctx.textAlign='left';ctx.fillText(label,boxX+24,yy,boxWidth-100);ctx.textAlign='right';ctx.fillText(typeof value==='number'?money(value):String(value),boxX+boxWidth-22,yy);});ctx.textAlign='left';ctx.fillStyle='#526170';ctx.font='17px Arial, sans-serif';ctx.fillText("ASHFAQ MUGHAL & SON'S · Gujranwala, Pakistan",pad,height-62);ctx.strokeStyle='#9d8662';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(width-330,height-90);ctx.lineTo(width-pad,height-90);ctx.stroke();ctx.textAlign='center';ctx.fillStyle='#10243b';ctx.font='italic 700 24px Georgia, serif';ctx.fillText('𝓐𝓼𝓱𝓯𝓪𝓺 𝓜𝓾𝓰𝓱𝓪𝓵',(width-330+width-pad)/2,height-108);ctx.fillStyle='#526170';ctx.font='700 15px Arial, sans-serif';ctx.fillText('AUTHORIZED SIGNATURE',(width-330+width-pad)/2,height-62);ctx.textAlign='left';ctx.restore();ctx.strokeStyle='rgba(200,161,90,.72)';ctx.lineWidth=2;ctx.beginPath();ctx.roundRect(1,1,width-2,height-2,34);ctx.stroke();canvas.toBlob(blob=>blob?resolve({canvas,blob}):reject(new Error('Could not render bill image')),'image/png');};logo.onerror=()=>reject(new Error('Company logo could not be loaded'));logo.src=new URL('ams_company_logo.png',location.href).href;});};
const standardBillCanvasRenderer=drawBillCanvas;
drawBillCanvas=function drawBillCanvasWithSupplierBalance(b){return standardBillCanvasRenderer(b).then(({canvas})=>{if(b.kind!=='supplier-payment')return new Promise(resolve=>canvas.toBlob(blob=>resolve({canvas,blob}),'image/png'));const scale=2,width=1240,pad=84,rowHeight=76,boxX=width-470,boxWidth=width-pad-boxX,rowCount=6,boxHeight=44+rowCount*38,summaryY=(506+Math.max(1,(b.items||[]).length)*rowHeight)*scale,ctx=canvas.getContext('2d'),payableAfter=Number(b.remainingPayable??state.parties.find(p=>p.id===b.supplierId)?.supplierBalance??0),payableBefore=Number(b.previousPayable??payableAfter+Number(b.paid||0));ctx.save();ctx.scale(scale,scale);ctx.fillStyle='#f3efe4';ctx.fillRect(boxX,summaryY/scale,boxWidth,boxHeight);ctx.fillStyle='#10243b';ctx.fillRect(boxX,summaryY/scale,7,boxHeight);const rows=[['PAYMENT MADE',Number(b.paid||0)],['PAYMENT METHOD',b.paymentMethod||'Cash'],['PAYABLE BEFORE PAYMENT',payableBefore],['REMAINING PAYABLE',payableAfter]];rows.forEach(([label,value],index)=>{const y=summaryY/scale+34+index*48;ctx.fillStyle=index===3?'#10243b':'#526170';ctx.font=index===3?'700 19px Arial, sans-serif':'17px Arial, sans-serif';ctx.textAlign='left';ctx.fillText(label,boxX+22,y);ctx.textAlign='right';ctx.fillText(typeof value==='number'?money(value):String(value),boxX+boxWidth-18,y);});ctx.restore();return new Promise(resolve=>canvas.toBlob(blob=>resolve({canvas,blob}),'image/png'));});};
const standardBillImageRenderer=drawBillCanvas;
drawBillCanvas=function drawVoucherAwareBillCanvas(b){if(b.kind!=='supplier-payment')return standardBillImageRenderer(b);return standardBillImageRenderer(b).then(({canvas})=>new Promise(resolve=>{const scale=canvas.width/1240,items=b.items||[],rowHeight=76,boxX=1240-470,boxWidth=1240-84-boxX,boxY=506+Math.max(1,items.length)*rowHeight,boxHeight=44+6*38,previous=Number(b.previousPayable??b.remainingPayable+Number(b.paid||0)),remaining=Number(b.remainingPayable??0),ctx=canvas.getContext('2d');ctx.save();ctx.scale(scale,scale);ctx.fillStyle='#f3efe4';ctx.fillRect(boxX,boxY,boxWidth,boxHeight);ctx.fillStyle='#10243b';ctx.fillRect(boxX,boxY,7,boxHeight);const rows=[['PAYABLE BEFORE PAYMENT',previous],['PAYMENT MADE',Number(b.paid||0)],['PAYMENT METHOD',b.paymentMethod||'Cash'],['REMAINING PAYABLE',remaining]];rows.forEach(([label,value],index)=>{const y=boxY+40+index*49;ctx.fillStyle=index===3?'#10243b':'#526170';ctx.font=index===3?'700 17px Arial, sans-serif':'15px Arial, sans-serif';ctx.textAlign='left';ctx.fillText(label,boxX+20,y,boxWidth-150);ctx.textAlign='right';ctx.font=index===3?'700 18px Arial, sans-serif':'16px Arial, sans-serif';ctx.fillText(typeof value==='number'?money(value):String(value),boxX+boxWidth-18,y);});ctx.restore();canvas.toBlob(blob=>resolve({canvas,blob}),'image/png');}));};
drawBillCanvas=function drawBillCanvasWithoutDuplicateVoucherOverlays(b){return standardBillCanvasRenderer(b);};
const standardDocumentCanvasRenderer=drawBillCanvas;
function drawCustomerReceiptCanvas(receipt){
 return new Promise((resolve,reject)=>{
  const scale=2,width=1240,height=1000,pad=84,canvas=document.createElement('canvas');
  canvas.width=width*scale;canvas.height=height*scale;
  const ctx=canvas.getContext('2d');
  ctx.scale(scale,scale);
  ctx.fillStyle='#fffefa';ctx.fillRect(0,0,width,height);
  ctx.fillStyle='#10243b';ctx.fillRect(0,0,width,20);
  ctx.fillStyle='#c8a15a';ctx.fillRect(0,20,width,7);
  const logo=new Image();
  logo.onload=()=>{
   ctx.drawImage(logo,pad,58,150,150);
   ctx.fillStyle='#10243b';ctx.font='700 42px Georgia, serif';ctx.fillText("ASHFAQ MUGHAL & SON'S",pad+180,112);
   ctx.fillStyle='#a47d38';ctx.font='600 18px Arial, sans-serif';ctx.fillText('MANUFACTURING & TRADING · GUJRANWALA, PAKISTAN',pad+182,151);
   ctx.fillStyle='#526170';ctx.font='19px Arial, sans-serif';ctx.fillText(`${COMPANY.address} · ${COMPANY.phone}`,pad+182,185);
   ctx.strokeStyle='#c8a15a';ctx.lineWidth=3;ctx.beginPath();ctx.moveTo(pad,245);ctx.lineTo(width-pad,245);ctx.stroke();
   ctx.fillStyle='#237b60';ctx.font='700 20px Arial, sans-serif';ctx.fillText('PAYMENT RECEIVED',pad,298);
   ctx.fillStyle='#526170';ctx.font='700 17px Arial, sans-serif';ctx.textAlign='right';ctx.fillText(`RECEIPT # ${receipt.id}`,width-pad,298);ctx.fillText(receipt.date||'',width-pad,330);ctx.textAlign='left';
   ctx.fillStyle='#10243b';ctx.font='700 25px Arial, sans-serif';ctx.fillText(String(receipt.party||'Customer').slice(0,52),pad,370);
   ctx.fillStyle='#526170';ctx.font='18px Arial, sans-serif';ctx.fillText(receipt.phone||'',pad,402);
   ctx.fillStyle='#f3efe4';ctx.fillRect(pad,445,width-pad*2,185);
   ctx.fillStyle='#c8a15a';ctx.fillRect(pad,445,8,185);
   ctx.fillStyle='#526170';ctx.font='700 17px Arial, sans-serif';ctx.fillText('AMOUNT RECEIVED',pad+32,490);
   ctx.fillStyle='#10243b';ctx.font='700 46px Arial, sans-serif';ctx.fillText(money(receipt.paid),pad+32,552);
   ctx.fillStyle='#526170';ctx.font='18px Arial, sans-serif';ctx.fillText(`Payment method: ${receipt.paymentMethod||'Cash'}`,pad+32,596);
   let detailY=690;
   [['Previous balance',receipt.previousBalance],['Balance after receipt',receipt.remainingBalance],...(receipt.note?[['Reference',receipt.note]]:[])].forEach(([label,value])=>{
    ctx.fillStyle='#526170';ctx.font='19px Arial, sans-serif';ctx.fillText(label,pad,detailY);
    ctx.textAlign='right';ctx.fillStyle='#10243b';ctx.font='700 19px Arial, sans-serif';ctx.fillText(typeof value==='number'?money(value):String(value),width-pad,detailY);ctx.textAlign='left';
    ctx.strokeStyle='rgba(82,97,112,.18)';ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(pad,detailY+17);ctx.lineTo(width-pad,detailY+17);ctx.stroke();detailY+=58;
   });
   ctx.fillStyle='#526170';ctx.font='17px Arial, sans-serif';ctx.fillText("ASHFAQ MUGHAL & SON'S · Gujranwala, Pakistan",pad,height-74);
   ctx.textAlign='right';ctx.fillStyle='#237b60';ctx.font='700 20px Arial, sans-serif';ctx.fillText('Thank you',width-pad,height-74);ctx.textAlign='left';
   canvas.toBlob(blob=>blob?resolve({canvas,blob}):reject(new Error('Could not render payment receipt')),'image/png');
  };
  logo.onerror=()=>reject(new Error('Company logo could not be loaded'));
  logo.src=new URL('ams_company_logo.png',location.href).href;
 });
}
drawBillCanvas=function drawReceiptAwareBillCanvas(documentRecord){
 return documentRecord.kind==='customer-receipt'
  ?drawCustomerReceiptCanvas(documentRecord)
  :standardDocumentCanvasRenderer(documentRecord);
};
function sendPreparedBillImage(b,blob){const file=new File([blob],`${b.id}.png`,{type:'image/png'});if(navigator.share&&navigator.canShare?.({files:[file]})){navigator.share({files:[file],title:`${COMPANY.name} ${b.id}`}).catch(error=>{if(error.name!=='AbortError')toast('Could not share the bill image.');});return;}const whatsappTab=window.open('about:blank','_blank');if(whatsappTab)whatsappTab.opener=null;const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=`${b.id}.png`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);if(whatsappTab)whatsappTab.location.replace(whatsappUrl(b));toast(whatsappTab?'PNG downloaded; WhatsApp chat opened. Attach the image.':'PNG downloaded. Attach it in WhatsApp.');}
async function shareBillImage(b){if(!b)return;dialog('Send bill image',`<div class="bill-image-loading" id="sendImageLoading">Preparing rounded bill image…</div><img class="bill-image-preview" id="sendImagePreview" alt="${esc(b.id)} bill image" hidden><div class="form-footer"><button class="button gold" id="sendImageButton" disabled>Preparing image</button></div>`);try{const {blob}=await drawBillCanvas(b),url=URL.createObjectURL(blob);activeBillImageUrl=url;const preview=$('#sendImagePreview');preview.src=url;preview.hidden=false;$('#sendImageLoading').remove();const button=$('#sendImageButton');button.textContent='Send Bill Image';button.disabled=false;button.onclick=()=>sendPreparedBillImage(b,blob);}catch(error){const loading=$('#sendImageLoading');if(loading)loading.textContent='Could not create image; try Save PDF.';}}
function printBill(b){if(!b)return toast('Open a saved bill first');const party=state.parties.find(p=>p.id===b.partyId||p.id===b.supplierId)||null;const total=billTotal(b),remaining=b.kind==='supplier-payment'?Number(b.remainingPayable??party?.supplierBalance??0):Math.max(0,total-b.paid||0);const title=b.kind==='supplier-payment'?'Supplier Payment Voucher':b.kind==='customer-receipt'?'Customer Payment Receipt':'Official Bill';dialog(title,invoicePreview(b.items,party,b.items.reduce((s,i)=>s+i.qty*i.rate,0),b.discount||0,b.delivery||0,total,b.paid||0,remaining,{id:b.id,date:b.date,phone:b.phone,kind:b.kind,party:b.party,paymentMethod:b.paymentMethod,remainingPayable:remaining,previousBalance:b.previousBalance,remainingBalance:b.remainingBalance,note:b.note}),true);setTimeout(()=>window.print(),250);}

function exportCsv(){
 const header=['Bill','Date','Client','Phone','Items','Subtotal','Discount','Delivery','Paid','Grand Total','Remaining'];
 const rows=state.bills.map(b=>{const total=billTotal(b);return [b.id,b.date,b.party,b.phone,b.items.map(i=>`${i.name} x${i.qty}`).join(' | '),total+b.discount-b.delivery,b.discount,b.delivery,b.paid,total,Math.max(0,total-b.paid)].map(v=>`"${String(v??'').replace(/"/g,'""')}"`).join(',');});
 const csv='\ufeff'+[header.join(','),...rows].join('\r\n');
 const blob=new Blob([csv],{type:'text/csv;charset=utf-8'});const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=`AMS-bills-${new Date().toISOString().slice(0,10)}.csv`;a.click();URL.revokeObjectURL(a.href);toast('CSV downloaded; open in Google Sheets');window.open('https://sheets.new','_blank','noopener');
}

function backupDialog(){dialog('Local Backup',`<div class="backup-row"><div><strong>Export JSON</strong><p>Download all bills, items and clients for full restore.</p></div><button class="button small" id="exportBackup">Export JSON</button></div><div class="backup-row"><div><strong>Export CSV</strong><p>Open the list in Google Sheets or spreadsheet apps.</p></div><button class="button small outline" id="exportCsv">CSV / Sheets</button></div><div class="backup-row"><div><strong>Google Drive</strong><p>Upload the downloaded JSON, PDF or CSV yourself.</p></div><button class="button small outline" id="openDrive">Open Drive</button></div><div class="backup-row"><div><strong>Google Keep</strong><p>Copy app summary into a Google Keep note.</p></div><button class="button small outline" id="openKeep">Open Keep</button></div><div class="backup-row"><div><strong>Restore JSON</strong><p>Choose a previously exported backup.</p></div><label class="button small outline" style="cursor:pointer">Restore<input id="importBackup" type="file" accept="application/json" hidden></label></div>`);$('#exportBackup').onclick=()=>{const blob=new Blob([JSON.stringify(state,null,2)],{type:'application/json'});const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=`AMS-backup-${new Date().toISOString().slice(0,10)}.json`;a.click();URL.revokeObjectURL(a.href);toast('Backup downloaded');};$('#exportCsv').onclick=()=>exportCsv();
$('#openDrive').onclick=()=>window.open('https://drive.google.com/drive/my-drive','_blank','noopener');
$('#openKeep').onclick=()=>{const summary=`${COMPANY.name}\nSaved bills: ${state.bills.length}\nProducts: ${state.products.length}\nClients: ${state.parties.length}\nAddress: ${COMPANY.address}\nPhone: ${COMPANY.phone}`;if(navigator.clipboard?.writeText){navigator.clipboard.writeText(summary).then(()=>toast('Summary copied; paste it in Keep')).catch(()=>{});}window.open('https://keep.google.com/','_blank','noopener');};
$('#importBackup').onchange=e=>{const f=e.target.files[0];if(!f)return;const r=new FileReader;r.onload=()=>{try{state={...state,...JSON.parse(r.result)};save();closeDialog();render();toast('Backup restored');}catch(err){toast('Invalid backup file');}};r.readAsText(f);};}
function openLanguage(){dialog('Language',`<div class="card-actions"><button class="button ${state.lang==='en'?'':'outline'}" id="langEn">English</button><button class="button ${state.lang==='ur'?'':'outline'}" id="langUr">اردو</button></div>`);$('#langEn').onclick=()=>setLang('en');$('#langUr').onclick=()=>setLang('ur');}
function setLang(lang){state.lang=lang;save();closeDialog();render();}
function toggleTheme(){state.theme=state.theme==='dark'?'light':'dark';save();render();syncThemeIcon();toast(`${state.theme==='dark'?'Dark':'Light'} theme`);}
function companyDialog(){dialog('Company Profile',`<div class="notice">Official name and address are fixed for every bill.</div><div class="form-grid" style="margin-top:14px"><div class="form-field full"><label>Company</label><input value="${COMPANY.name}" readonly></div><div class="form-field full"><label>Address</label><input value="${COMPANY.address}" readonly></div><div class="form-field full"><label>Phone</label><input value="${COMPANY.phone}" readonly></div></div>`);}
function esc(v=''){return String(v).replace(/[&<>'"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;' ,'"':'&quot;'}[c]));}

function openBill(partyId){
 const party=state.parties.find(p=>p.id===partyId);
 const customers=state.parties.filter(p=>p.type==='Customer'||p.type==='Both');
 const customerOptions=customers.map(p=>`<option value="${esc(p.id)}" ${partyId===p.id?'selected':''}>${esc(p.name)}${p.phone?` · ${esc(p.phone)}`:''}</option>`).join('');
 const productOptions=state.products.map(p=>`<option value="${esc(p.name)}"></option>`).join('');
 dialog('New Bill',`<div class="form-grid bill-customer-fields"><div class="form-field"><label>Customer</label><select id="bParty"><option value="">Walk-in customer</option>${customerOptions}</select></div><div class="form-field"><label>WhatsApp number</label><input id="bPhone" inputmode="tel" placeholder="0308XXXXXXX" value="${esc(party?.phone||'')}"></div><div class="form-field full"><label>Bill date</label><input id="bDate" value="${esc(now())}" readonly></div></div><section class="bill-items-section"><div class="section-row"><h2>Items</h2><button class="button small outline" id="addBillLine">＋ Add Item</button></div><datalist id="catalogItems">${productOptions}</datalist><div class="line-items" id="billLines"></div></section><div class="form-grid bill-payment-fields"><div class="form-field"><label>Paid now (PKR)</label><input id="bPaid" type="number" min="0" step="0.01" value="0"></div><div class="form-field"><label>Payment method</label><select id="bMethod"><option>Cash</option><option>Bank Transfer</option><option>JazzCash</option><option>Easypaisa</option></select></div></div><label class="stock-deduction"><input id="bDeductStock" type="checkbox" checked> Deduct available stock when saving</label><div class="live-preview"><div class="preview-caption">Live bill preview · <span id="liveTime"></span></div><div class="invoice-paper" id="billPreview"></div></div><div class="form-footer"><button class="button gold" id="saveBill">Save & Send Bill Image</button></div>`,true);
 const container=$('#billLines');
 const readItems=()=>[...container.querySelectorAll('.line-item')].map(row=>{const name=row.querySelector('.item-name').value.trim(),product=state.products.find(p=>p.name.toLowerCase()===name.toLowerCase());return {name,qty:Number(row.querySelector('.item-qty').value||0),rate:Number(row.querySelector('.item-rate').value||0),productId:product?.id||row.dataset.productId||''};}).filter(item=>item.name&&item.qty>0&&item.rate>=0);
 const refresh=()=>{if(!$('#billPreview'))return;const items=readItems(),subtotal=items.reduce((sum,item)=>sum+item.qty*item.rate,0),paid=Number($('#bPaid').value||0),customer=customers.find(p=>p.id===$('#bParty').value);$('#liveTime').textContent=now();$('#billPreview').innerHTML=invoicePreview(items,customer||null,subtotal,0,0,subtotal,paid,Math.max(0,subtotal-paid),{id:'NEW',date:$('#bDate').value,phone:$('#bPhone').value});};
 const addLine=(item={})=>{const row=document.createElement('div');row.className='line-item';row.innerHTML=`<div class="form-field product-field"><label>Item name</label><input class="item-name" list="catalogItems" placeholder="Type or choose product" value="${esc(item.name||'')}"></div><div class="form-field"><label>Qty</label><input class="item-qty" type="number" min="0.001" step="0.001" value="${esc(item.qty??'1')}"></div><div class="form-field"><label>Rate (PKR)</label><input class="item-rate" type="number" min="0" step="0.01" value="${esc(item.rate??'0')}"></div><button class="remove-line" type="button" aria-label="Remove item">×</button>`;container.append(row);row.querySelectorAll('input').forEach(input=>input.addEventListener('input',refresh));row.querySelector('.item-name').addEventListener('change',event=>{const product=state.products.find(p=>p.name.toLowerCase()===event.target.value.trim().toLowerCase());if(product){row.querySelector('.item-rate').value=String(product.rate);row.dataset.productId=product.id;refresh();}});row.querySelector('.remove-line').onclick=()=>{row.remove();if(!container.children.length)addLine();refresh();};refresh();};
 $('#addBillLine').onclick=()=>addLine();$('#bPaid').addEventListener('input',refresh);$('#bPhone').addEventListener('input',refresh);$('#bParty').addEventListener('change',()=>{const selected=customers.find(p=>p.id===$('#bParty').value);$('#bPhone').value=selected?.phone||'';refresh();});addLine();
 const clock=setInterval(()=>{if(!$('#liveTime')){clearInterval(clock);return;}$('#liveTime').textContent=now();},1000);
 $('#saveBill').onclick=()=>{const items=readItems();if(!items.length)return toast('Add items with a valid quantity and rate');const customer=customers.find(p=>p.id===$('#bParty').value),paid=Number($('#bPaid').value||0),bill={id:'AMS-'+uid(),kind:'sale',party:customer?.name||'Walk-in',partyId:customer?.id||'',phone:$('#bPhone').value.trim()||customer?.phone||'',items:items.map(({productId,...item})=>item),discount:0,delivery:0,paid,paymentMethod:$('#bMethod').value,stockDeducted:$('#bDeductStock').checked,date:now(),timestamp:Date.now()};items.forEach(item=>{let product=state.products.find(p=>p.id===item.productId)||state.products.find(p=>p.name.toLowerCase()===item.name.toLowerCase());if(!product){product={id:'I-'+uid(),name:item.name,rate:item.rate,stock:0};state.products.push(product);}else if(bill.stockDeducted)product.stock=Number(product.stock||0)-item.qty;});if(customer){customer.customerBalance=Number(customer.customerBalance||0)+Math.max(0,billTotal(bill)-paid);customer.balance=customer.customerBalance;}state.bills.push(bill);save();closeDialog();tab='bills';render();shareBillImage(bill);};
}

invoicePreview=function invoicePreviewWithVoucher(items,party,subtotal,discount,delivery,total,paid,remaining,meta={}){const voucher=meta.kind==='supplier-payment',receipt=meta.kind==='customer-receipt',documentTitle=receipt?'PAYMENT RECEIPT':voucher?'PAYMENT VOUCHER':'BILL',rows=items.map(item=>`<tr><td>${esc(item.name)}</td><td>${item.qty}</td><td>${money(item.rate)}</td><td>${money(item.qty*item.rate)}</td></tr>`).join(''),adjustment=total-subtotal;return `<div class="invoice-brand"><div><h2>ASHFAQ MUGHAL <span style="color:#c8a15a">&amp;</span> <span style="font-size:.82em">SON<sup style="font-size:.55em;color:#c8a15a">'</sup>S</span></h2><p>MANUFACTURING & TRADING · GUJRANWALA, PAKISTAN</p><p>${COMPANY.address} · ${COMPANY.phone}</p></div><img class="invoice-seal" src="ams_company_logo.png" alt="AMS crest"></div><div class="invoice-details"><div><strong>${receipt?'PAYMENT RECEIVED':voucher?'PAID TO SUPPLIER':'BILL TO'}</strong><p>${esc(party?.name||meta.party||'Walk-in Customer')}</p><p>${esc(meta.phone||party?.phone||'')}</p></div><div style="text-align:right"><strong>${documentTitle} # ${esc(meta.id||'NEW')}</strong><p>${esc(meta.date||now())}</p>${voucher||receipt?`<p>${esc(meta.paymentMethod||'')}</p>`:''}</div></div><div class="table-wrap"><table><thead><tr><th>${receipt?'Payment':'Item'}</th><th>Qty</th><th>Rate</th><th>Amount</th></tr></thead><tbody>${rows||'<tr><td colspan="4">No items yet</td></tr>'}</tbody></table></div><div class="receipt-totals">${receipt?`<div class="receipt-grand"><span>Amount Received</span><b>${money(total)}</b></div><div><span>Previous balance</span><b>${money(meta.previousBalance||0)}</b></div><div><span>Balance after receipt</span><b>${money(meta.remainingBalance||0)}</b></div><div><span>Method</span><b>${esc(meta.paymentMethod||'Cash')}</b></div>${meta.note?`<div><span>Reference</span><b>${esc(meta.note)}</b></div>`:''}`:`<div><span>Subtotal</span><b>${money(subtotal)}</b></div>${adjustment?`<div><span>Adjustments</span><b>${money(adjustment)}</b></div>`:''}<div class="receipt-grand"><span>Grand Total</span><b>${money(total)}</b></div><div><span>${voucher?'Payment made':'Paid now'}</span><b>${money(paid)}</b></div><div><span>${voucher?'Remaining payable':'Remaining'}</span><b>${money(remaining)}</b></div>`}</div><p class="invoice-note">ASHFAQ MUGHAL &amp; SON'S · Gujranwala, Pakistan</p><div class="invoice-signature"><div class="authorized-signature"><strong>𝓐𝓼𝓱𝓯𝓪𝓺 𝓜𝓾𝓰𝓱𝓪𝓵</strong><span>Authorized Signature</span></div></div>`;};

$('#languageToggle').onclick=()=>setLang(state.lang==='en'?'ur':'en');
$('#themeToggle').onclick=toggleTheme;
function syncThemeIcon(){const icon=$('#themeIcon');if(icon)icon.textContent=state.theme==='dark'?'☾':'☼';}
syncThemeIcon();
$('#backupShortcut').onclick=backupDialog;
$('#ownerAccount').onclick=ownerAccountDialog;
let installPrompt=null;
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installPrompt=e;const button=$('#installApp');if(button)button.hidden=false;});
window.addEventListener('appinstalled',()=>{const button=$('#installApp');if(button)button.hidden=true;toast('App installed');});
const installButton=$('#installApp');
if(installButton)installButton.onclick=async()=>{if(!installPrompt)return toast('Browser menu se Add to Home Screen choose karein');await installPrompt.prompt();await installPrompt.userChoice;installPrompt=null;installButton.hidden=true;};
document.addEventListener('keydown',e=>{if(e.key==='Escape')closeDialog();});
window.addEventListener('pagehide',()=>dashboardBalanceVisibility.reset());
window.addEventListener('pageshow',e=>{if(e.persisted&&tab==='home')home();});
if('serviceWorker' in navigator)window.addEventListener('load',()=>navigator.serviceWorker.register('./sw.js'));
window.addEventListener('online',()=>{if(ownerSession.authenticated){ownerSyncConflict=false;ownerDataReady=false;ownerDataRevision=null;synchronizeOwnerData().catch(error=>toast(`Cloud sync failed: ${error.message}`));}});
render();
syncOwnerAccountButton();
refreshOwnerSession();
