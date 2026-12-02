const content = document.getElementById('content');
const nav = document.getElementById('nav');
const sidebar = document.getElementById('sidebar');
const sidebarBackdrop = document.getElementById('sidebarBackdrop');
const modalHost = document.getElementById('modalHost');
const toastHost = document.getElementById('toastHost');
let me = null;
let selectedMethod = null;
let methodsCache = [];
let currentAdminAccounts = [];
let depositPollTimer = null;
let currentDepositRequest = null;

const NAV = {
  ADMIN: [
    ['home','⌂','Home'],['agents','A','Agents'],['users','U','Users'],['payouts','⇧','Payout Requests'],['transactions','↻','Transactions'],['supplements','▤','Supplements'],['methods','◇','Payment Methods'],['support','◎','Support'],['security','◈','Security'],['audit','≡','Audit Log']
  ],
  AGENT: [
    ['home','⌂','Home'],['deposit','+','Deposit'],['withdraw','⇧','USDT Withdrawal'],['cashout','↗','Player Cashout'],['transactions','↻','Transactions'],['users','U','Users'],['support','◎','Support'],['security','◈','Security']
  ],
  USER: [
    ['home','⌂','Home'],['deposit','+','Deposit'],['transactions','↻','Transactions'],['employees','E','Employees'],['support','◎','Support'],['security','◈','Security']
  ],
  EMPLOYEE: [
    ['home','⌂','Home'],['deposit','+','Deposit'],['transactions','↻','Transactions'],['support','◎','Support'],['security','◈','Security']
  ]
};

function toast(message, bad=false){
  const el=document.createElement('div');el.className='toast'+(bad?' bad':'');el.textContent=message;toastHost.appendChild(el);setTimeout(()=>el.remove(),3500);
}
function pageHead(title, subtitle=''){return `<div class="page-head"><h1 class="page-title">${escapeHtml(title)}</h1><p class="page-subtitle">${escapeHtml(subtitle)}</p></div>`}
function statusPill(status){const s=String(status||'').toUpperCase();const cls=['SUCCEEDED','APPROVED','ACTIVE','OPEN'].includes(s)?'good':['PENDING','PROCESSING','CREATED'].includes(s)?'warn':['FAILED','REJECTED','SUSPENDED','CLOSED','EXPIRED'].includes(s)?'bad':'blue';return `<span class="pill ${cls}">${escapeHtml(s)}</span>`}
function dateFmt(v){try{return new Date(v).toLocaleString()}catch{return v||''}}
function activeView(){return (location.hash||'#home').slice(1)}
function setMenuOpen(open){
  sidebar.classList.toggle('open', open);
  sidebarBackdrop?.classList.toggle('open', open);
  document.body.classList.toggle('menu-open', open);
  document.getElementById('menuBtn')?.setAttribute('aria-expanded', open ? 'true' : 'false');
}
function closeMenu(){setMenuOpen(false)}
let payoutQrAdminObjectUrl = null;
function openModal(html){if(payoutQrAdminObjectUrl){URL.revokeObjectURL(payoutQrAdminObjectUrl);payoutQrAdminObjectUrl=null;}modalHost.innerHTML=`<div class="modal-backdrop" id="modalBg"><div class="modal">${html}</div></div>`;document.getElementById('modalBg').addEventListener('click',e=>{if(e.target.id==='modalBg')closeModal()})}
function closeModal(){if(payoutQrAdminObjectUrl){URL.revokeObjectURL(payoutQrAdminObjectUrl);payoutQrAdminObjectUrl=null;}modalHost.innerHTML=''}
window.closeModal=closeModal;

const manualSupplementMethods = new Set(['chime','paypal','venmo']);
const supplementInfoText = 'If you sent a different amount to the supplied Chime, PayPal or Venmo payment destination, submit the sender details and actual amount for review. Not all unmatched payments can be recovered. No balance is credited until the payment is verified.';
function supplementFormHtml() { return `<form id="supplementForm" class="stack" style="margin-top:14px">
  <div class="notice">Enter the sender name used on the payment. Collection tag and amount are optional if different from your original checkout. A submission is not payment confirmation.</div>
  <div class="grid2"><label class="field"><span class="label">First name *</span><input class="input" name="firstName" maxlength="75" autocomplete="given-name" required placeholder="John"></label>
  <label class="field"><span class="label">Last name *</span><input class="input" name="lastName" maxlength="75" autocomplete="family-name" required placeholder="Doe"></label></div>
  <label class="field"><span class="label">Collection tag / recipient email (optional)</span><input class="input" name="collectionTag" maxlength="180" placeholder="The tag or email you paid"></label>
  <label class="field"><span class="label">Amount actually sent (USD, optional)</span><input class="input" name="amount" type="number" min="0.01" max="10000" step="0.01" placeholder="5.00"></label>
  <div class="small muted">Only include details of a payment you really sent. We review it against received payments before any balance is credited.</div>
  <button class="btn btn-primary">Submit supplement</button></form>`; }
function openDepositSupplement(reference, method) {
  if(!manualSupplementMethods.has(String(method||'')))return toast('Supplements are available for Chime, PayPal and Venmo only.',true);
  openModal(`<h3>Submit Supplement</h3><p class="small muted" style="margin-top:9px">Deposit ${escapeHtml(reference)} · ${escapeHtml(method)}</p>${supplementFormHtml()}`);
  const form=document.getElementById('supplementForm');
  form.onsubmit=async e=>{
    e.preventDefault();const button=form.querySelector('button[type="submit"],button.btn-primary');button.disabled=true;
    const data=Object.fromEntries(new FormData(form).entries());
    try{
      const result=await api(`/api/finance/deposits/${encodeURIComponent(reference)}/supplement`,{
        method:'POST',body:{firstName:data.firstName,lastName:data.lastName,collectionTag:data.collectionTag,
          amount:data.amount===''?null:Number(data.amount)}
      });
      closeModal();toast(result.supplement?.status==='SUBMITTED'?'Supplement submitted for review.':'Supplement received.');
      if(activeView()==='transactions')renderTransactions();
    }catch(err){toast(err.message,true)}finally{button.disabled=false}
  };
}
content.addEventListener('click',e=>{
  const button=e.target.closest('[data-supplement-ref]');if(!button)return;
  openDepositSupplement(button.dataset.supplementRef,button.dataset.supplementMethod);
});


async function loadMe(){
  try{const data=await api('/api/auth/me');me=data.user}catch(e){location.href='login.html';return false}
  document.getElementById('signedUser').textContent=me.username;
  document.getElementById('roleBadge').textContent=me.role;
  document.getElementById('avatar').textContent=(me.displayName||me.username||'SP').slice(0,2).toUpperCase();
  return true;
}

function renderNav(){
  nav.innerHTML=(NAV[me.role]||[]).map(([view,ico,label])=>`<button class="nav-btn" data-view="${view}"><span class="nav-ico">${ico}</span>${label}</button>`).join('');
  syncNav();
}
function syncNav(){const v=activeView();document.querySelectorAll('[data-view]').forEach(b=>b.classList.toggle('active',b.dataset.view===v))}

nav.addEventListener('click',e=>{const b=e.target.closest('[data-view]');if(!b)return;location.hash=b.dataset.view;closeMenu()});
document.querySelector('.sidebar-bottom').addEventListener('click',e=>{const b=e.target.closest('[data-view]');if(b){location.hash=b.dataset.view;closeMenu()}});
document.getElementById('menuBtn').setAttribute('aria-expanded','false');
document.getElementById('menuBtn').onclick=()=>setMenuOpen(!sidebar.classList.contains('open'));
sidebarBackdrop?.addEventListener('click',closeMenu);
document.addEventListener('keydown',e=>{if(e.key==='Escape'){closeMenu();if(document.querySelector('.modal-backdrop'))closeModal()}});
window.addEventListener('resize',()=>{if(window.innerWidth>720)closeMenu()});

document.getElementById('logoutBtn').onclick=()=>{
  closeMenu();
  openModal(`<div class="confirm-modal"><div class="confirm-icon" aria-hidden="true">↪</div><h3>Log out of SenkuPayout?</h3><p>Your current session will end on this device. You can sign back in at any time with your assigned account.</p><div class="confirm-actions"><button id="cancelLogout" type="button" class="btn btn-outline">Stay signed in</button><button id="confirmLogout" type="button" class="btn btn-danger">Yes, log out</button></div></div>`);
  document.getElementById('cancelLogout').onclick=closeModal;
  document.getElementById('confirmLogout').onclick=async()=>{
    closeModal();
    showSessionTransition('Signing you out', 'Closing your session securely…');
    try{
      await Promise.all([
        api('/api/auth/logout',{method:'POST'}).catch(()=>null),
        new Promise(resolve=>setTimeout(resolve,560))
      ]);
    }finally{
      window.senkuAuth.clear();
      location.href='login.html';
    }
  };
};

function txTable(rows, admin=false){
  if(!rows?.length)return '<div class="notice">No transactions yet.</div>';
  return `<div class="table-wrap"><table><thead><tr><th>Date</th>${admin?'<th>Account</th>':''}<th>Type</th><th>Method</th><th>Amount</th><th>Fee</th><th>Net</th><th>Status</th><th>Reference</th>${admin?'':'<th>Action</th>'}</tr></thead><tbody>${rows.map(t=>`<tr><td>${escapeHtml(dateFmt(t.createdAt))}</td>${admin?`<td><strong>${escapeHtml(t.owner?.username||'—')}</strong><div class="tiny muted">${escapeHtml(t.owner?.role||'')}</div></td>`:''}<td>${escapeHtml(t.type)}</td><td>${escapeHtml(t.method||'—')}</td><td>${moneyFmt(t.amount)}</td><td>${moneyFmt(t.fee)}</td><td>${moneyFmt(t.net)}</td><td>${t.type==='DEPOSIT' && t.status==='SUCCEEDED'?statusPill('APPROVED'):statusPill(t.status)}</td><td class="tiny">${escapeHtml(t.reference)}</td>${admin?'':`<td>${t.type==='DEPOSIT'&&['chime','paypal','venmo'].includes(t.method)&&t.status!=='SUCCEEDED' ? `<button type="button" class="btn btn-outline btn-sm" data-supplement-ref="${escapeHtml(t.reference)}" data-supplement-method="${escapeHtml(t.method)}" ${t.supplement?.status==='SUBMITTED'?'disabled':''}>${t.supplement?.status==='SUBMITTED'?'In review':t.supplement?.status==='REJECTED'?'Resubmit supplement':'Submit supplement'}</button>`:'—'}</td>`}</tr>`).join('')}</tbody></table></div>`;
}

// This cannot approve a payment from a screenshot; the backend rechecks the
// actual provider deposit with verified reference, method, amount and owner.
function wirePaymentReconcile(){
  content.querySelectorAll('[data-refresh-payments]').forEach(button=>{
    button.onclick=async()=>{
      button.disabled=true;
      const original=button.textContent;
      button.textContent='Checking provider…';
      try{
        const path=me.role==='ADMIN'?'/api/finance/admin/reconcile-deposits':'/api/finance/reconcile-deposits';
        let found=0, checked=0, updated=0, failed=0, eligible=0;
        // Several short batches cover older pending payments without exceeding
        // provider API rate limits or risking a long HTTP timeout.
        for(let batch=0;batch<(me.role==='ADMIN'?4:3);batch++){
          const data=await api(path,{method:'POST'});
          const r=data.reconciliation||{};
          found=r.found||0; eligible=r.eligible||0;
          checked+=r.checked||0; updated+=r.updated||0; failed+=r.failed||0;
          if(!r.remainingUnchecked || !r.checked)break;
        }
        const message=!found?'No matching pending deposits found in SenkuPayout. Check the reference.':checked===0?'No eligible deposits to check yet, or another check is running.':`${checked} deposits checked; ${updated} status changes; ${failed} checks failed.`;
        toast(message,failed>0);
        await renderCurrent();
      }catch(err){toast(err.message,true)}
      finally{if(button.isConnected){button.disabled=false;button.textContent=original}}
    };
  });
}

async function renderHome(){
  if(me.role==='ADMIN')return renderAdminHome();
  const d=await api('/api/finance/dashboard');
  content.innerHTML=`${pageHead(`Good ${new Date().getHours()<12?'morning':new Date().getHours()<18?'afternoon':'evening'}, ${me.displayName||me.username}`,'Your SenkuPayout overview.')}
  <div style="display:flex;justify-content:flex-end;margin-bottom:10px"><button class="btn btn-outline btn-sm" data-refresh-payments>Refresh payment statuses</button></div><div class="balance-grid"><section class="blue-hero"><div class="tiny" style="opacity:.8;font-weight:800">AVAILABLE BALANCE</div><div class="amount-large">${moneyFmt(d.wallet.available)}</div><div class="quick-actions">${(NAV[me.role]||[]).filter(x=>['deposit','withdraw','cashout','transactions'].includes(x[0])).map(([v,i,l])=>`<button class="quick" data-go="${v}"><div style="font-size:20px">${i}</div><strong>${l}</strong></button>`).join('')}</div></section><div class="stat-stack"><div class="card stat-card"><div class="stat-label">Pending</div><div class="stat-value">${d.pendingCount}</div></div><div class="card stat-card"><div class="stat-label">This month</div><div class="stat-value">${moneyFmt(d.thisMonth)}</div></div></div></div>
  <section class="card card-pad" style="margin-top:18px"><div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px"><div><div class="section-title">Recent activity</div><div class="small muted">Latest balance activity</div></div><button class="btn btn-outline btn-sm" data-go="transactions">See all →</button></div>${txTable(d.recent)}</section>`;
  content.querySelectorAll('[data-go]').forEach(b=>b.onclick=()=>location.hash=b.dataset.go);
  wirePaymentReconcile();
}

async function renderAdminHome(){
  const d=await api('/api/admin/dashboard');
  content.innerHTML=`${pageHead('Admin dashboard','Manage SenkuPayout accounts, transactions and operations.')}
  <div class="grid4"><div class="card stat-card"><div class="stat-label">Agents</div><div class="stat-value">${d.agents}</div></div><div class="card stat-card"><div class="stat-label">Users</div><div class="stat-value">${d.users}</div></div><div class="card stat-card"><div class="stat-label">Pending deposits</div><div class="stat-value">${d.pendingDeposits}</div></div><div class="card stat-card"><div class="stat-label">Approved deposits</div><div class="stat-value">${d.approvedDeposits}</div></div></div>
  <div class="grid3" style="margin-top:14px"><div class="card stat-card"><div class="stat-label">Month volume</div><div class="stat-value">${moneyFmt(d.monthVolume)}</div></div><div class="card stat-card"><div class="stat-label">Agent commissions</div><div class="stat-value">${moneyFmt(d.agentCommissions)}</div></div><div class="card stat-card"><div class="stat-label">Estimated site fees (before processing costs)</div><div class="stat-value">${moneyFmt(d.estimatedPlatformRevenue)}</div></div></div>
  <section class="card card-pad" style="margin-top:18px"><div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px"><div class="section-title">Recent transactions</div><button class="btn btn-outline btn-sm" data-refresh-payments>Refresh payment statuses</button></div>${txTable(d.recent,true)}</section>`;
  wirePaymentReconcile();
}

// The server's deposit fee precedence: account override first, method fallback.
// This is the fee deducted from the account balance credit, not the separate
// payment provider processing fee.
function depositEffectiveFeeBps(method) {
  const accountFee = Number(me?.depositFeeBps);
  return Number.isFinite(accountFee) && accountFee >= 0
    ? accountFee
    : (Number(method?.feeBps) || 0);
}
function depositFeeRateLabel(method) {
  const percent = depositEffectiveFeeBps(method) / 100;
  return `${percent.toLocaleString('en-US', { maximumFractionDigits: 2 })}%`;
}
function depositFeeCents(amount, feeBps) {
  // Match the backend's positive-money ROUND_HALF_UP to USD cents.
  return Math.round((amount * feeBps / 10000 + Number.EPSILON) * 100);
}
const DEPOSIT_PRESETS = [10,20,30,40,50,100,200,500,1000];
function depositAmountForPreset(method, nominal) {
  const allowed = method?.allowedAmounts || [];
  if (allowed.includes(nominal)) return nominal;
  const near = Number((nominal - 0.01).toFixed(2));
  return allowed.includes(near) ? near : null;
}
function depositStatusText(status){
  return ({CREATED:'Preparing your payment',PENDING:'Awaiting payment',PROCESSING:'Checking payment',SUCCEEDED:'Payment confirmed',REJECTED:'Payment rejected',EXPIRED:'Payment expired',FAILED:'Payment failed'})[status] || status;
}
function clearDepositPolling(){if(depositPollTimer){clearInterval(depositPollTimer);depositPollTimer=null}}
function showDepositTracking(info){
  const panel = document.getElementById('depositStatusPanel');
  if(!panel)return;
  const t=info.transaction||{};const ref=t.reference||'';
  const status=String(t.status||'PENDING');const done=['SUCCEEDED','REJECTED','EXPIRED','FAILED'].includes(status);
  const oldLink=info.checkoutUrl||t.metadata?.checkoutUrl||'';
  const checkoutUrl=(()=>{try{const u=new URL(oldLink);return u.protocol==='https:'?u.href:null}catch{return null}})();
  const tag=info.tag||t.metadata?.tag||'';
  const email=info.tagEmail||t.metadata?.tagEmail||'';
  const expiry=info.expiresAt||t.metadata?.expiresAt;
  panel.innerHTML=`<div class="card card-pad payment-tracker"><div class="tiny muted">PAYMENT REFERENCE · ${escapeHtml(ref)}</div><h2 style="margin:10px 0">${escapeHtml(depositStatusText(status))}</h2><p class="small muted" id="depositStatusMsg">${status==='SUCCEEDED'?'Your payment has been verified. The credited balance is now available.':status==='PENDING'||status==='CREATED'?'We are checking your payment securely. Keep this page open or return later to view the status.':'This deposit is closed. Please start a new deposit if you still want to pay.'}</p>${!done ? `<div class="payment-actions">${checkoutUrl?`<a class="btn btn-primary" href="${escapeHtml(checkoutUrl)}" target="_blank" rel="noopener noreferrer">Open payment checkout ↗</a><button type="button" class="btn btn-outline" id="copyPaymentLink">Copy payment link</button>`:''}${tag?`<div class="notice">Payment tag: <strong>${escapeHtml(tag)}</strong></div>`:''}${email?`<div class="notice">Payment email: <strong>${escapeHtml(email)}</strong></div>`:''}</div>`:''}${expiry?`<p class="tiny muted">Provider expiration: ${escapeHtml(dateFmt(expiry))}</p>`:''}<div class="small muted">Amount: ${moneyFmt(t.amount)} · Method: ${escapeHtml(t.method||'—')} · Status: <strong>${escapeHtml(status)}</strong></div><div class="payment-actions">${manualSupplementMethods.has(t.method)&&status!=='SUCCEEDED' ? `<button type="button" class="btn btn-outline" data-supplement-ref="${escapeHtml(ref)}" data-supplement-method="${escapeHtml(t.method)}">Submit supplement</button>`:''}<button type="button" class="btn btn-outline" id="newDepositBtn">New deposit</button></div></div>`;
  const copy=panel.querySelector('#copyPaymentLink');if(copy)copy.onclick=async()=>{try{await navigator.clipboard.writeText(checkoutUrl);toast('Payment link copied.')}catch{toast('Unable to copy. Open the checkout link instead.',true)}};
  panel.querySelector('#newDepositBtn').onclick=()=>{clearDepositPolling();sessionStorage.removeItem('senku_deposit_reference');currentDepositRequest=null;renderDeposit()};
  if(done){clearDepositPolling();sessionStorage.removeItem('senku_deposit_reference')}
}
async function trackDeposit(reference){
  if(activeView()!=='deposit')return;
  try{
    const result=await api(`/api/finance/deposits/${encodeURIComponent(reference)}/status`);
    if(!document.getElementById('depositStatusPanel'))return;
    showDepositTracking(result);
    if(!result.providerChecked && result.transaction?.status!=='SUCCEEDED'){
      const hint=document.getElementById('depositStatusMsg');
      if(hint)hint.textContent='Still awaiting confirmation. The provider status check is temporarily unavailable; no payment will be marked successful without verification.';
    }
  }catch(error){if(error.status===404){clearDepositPolling();sessionStorage.removeItem('senku_deposit_reference')}else console.warn('Deposit status polling:',error.message)}
}
function beginDepositTracking(info){
  clearDepositPolling();sessionStorage.setItem('senku_deposit_reference',info.transaction.reference);
  showDepositTracking(info);
  if(['SUCCEEDED','EXPIRED','REJECTED','FAILED'].includes(info.transaction.status))return;
  depositPollTimer=setInterval(()=>{if(!document.hidden)trackDeposit(info.transaction.reference)},8000);
}
async function renderDeposit(){
  clearDepositPolling();
  const [m,w]=await Promise.all([api('/api/finance/methods'),api('/api/finance/wallet')]);
  methodsCache=m.methods;selectedMethod=methodsCache[0]?.code||null;
  content.innerHTML=`${pageHead('Add funds','Generate a secure payment link and track its status.')}
  ${['AGENT','USER'].includes(me.role) ? `<section id="publicSharePanel" class="card card-pad public-link-panel" style="margin-bottom:16px"><div class="label">YOUR PUBLIC DEPOSIT LINK</div><div class="small muted" style="margin:7px 0">Loading your shareable link…</div></section>` : ''}
  <div class="soft-hero" style="margin-bottom:14px"><div class="tiny muted" style="font-weight:900">STEP 1 · CREATE PAYMENT</div><h2 style="margin:8px 0 0">Choose method & amount</h2></div>
  <div class="grid2"><section class="card card-pad"><div class="label" style="margin-bottom:11px">PAYMENT METHOD</div><div id="methodGrid" class="method-grid">${methodsCache.map((x,i)=>`<button class="method-card ${i===0?'active':''}" data-method="${x.code}"><strong>${escapeHtml(x.label)}</strong><span>${depositFeeRateLabel(x)} fee</span></button>`).join('')}</div>
  <form id="depositForm" class="stack" style="margin-top:18px"><div class="label">QUICK AMOUNTS</div><div class="deposit-amounts" id="depositPresets"></div><label class="field"><span class="label">Other amount (USD)</span><input id="depAmount" class="input" type="number" min="0.01" step="0.01" value="10" required></label><div class="small muted" id="allowedAmountInfo"></div><div class="notice" style="line-height:1.6"><strong>Different payment amount?</strong> If you use Chime, PayPal or Venmo and send an amount different from your checkout, choose <strong>Submit supplement</strong> after payment to report it for manual review. Only verified received funds are credited.</div><button id="createDepositBtn" class="btn btn-primary btn-block">Generate payment link</button></form></section>
  <aside class="card card-pad"><div class="label">LIVE SUMMARY</div><div class="live-summary" style="margin-top:16px"><span>You send</span><strong id="depSend">$10.00</strong><span id="depFeeLabel">Account fee</span><span id="depFee">—</span><span>Wallet credited after payment</span><span id="depNet" style="color:var(--blue);font-weight:800">—</span><span>Current balance</span><span>${moneyFmt(w.wallet.available)}</span></div><p class="small muted" style="margin-top:13px;line-height:1.6">The account fee is deducted from the deposit amount. Your balance changes only after the payment is verified.</p></aside></div>
  <div id="depositStatusPanel" style="margin-top:16px"></div>`;
  if (['AGENT','USER'].includes(me.role)) loadPublicDepositLink();
  const methodGrid=content.querySelector('#methodGrid'),amountInput=content.querySelector('#depAmount'),presetRoot=content.querySelector('#depositPresets');
  const form=content.querySelector('#depositForm'),submit=content.querySelector('#createDepositBtn');
  function update(){
    const amt=Number(amountInput.value||0),method=methodsCache.find(x=>x.code===selectedMethod);
    const feeBps=depositEffectiveFeeBps(method);
    const feeCents=depositFeeCents(amt,feeBps);
    const grossCents=Math.round((amt + Number.EPSILON)*100);
    content.querySelector('#depSend').textContent=moneyFmt(amt);
    content.querySelector('#depFeeLabel').textContent=`Account fee (${depositFeeRateLabel(method)})`;
    content.querySelector('#depFee').textContent=moneyFmt(feeCents/100);
    content.querySelector('#depNet').textContent=moneyFmt(Math.max(0,grossCents-feeCents)/100);
    const valid=method?.allowedAmounts?.includes(amt) && amt>=method.minAmount && amt<=method.maxAmount;
    submit.disabled=!valid;
    content.querySelector('#allowedAmountInfo').textContent=valid
      ? `Exact payment amount: ${moneyFmt(amt)}. Your account fee is deducted from the credited balance.`
      : 'Only exact supported amounts work for this method. Options: '+(method?.allowedAmounts||[]).join(', ')+' USD. $500 and $1,000 are unavailable.';
    presetRoot.querySelectorAll('[data-preset]').forEach(b=>b.classList.toggle('active',Number(b.dataset.value)===amt));
  }
  function refreshPresets(){
    const method=methodsCache.find(x=>x.code===selectedMethod);
    presetRoot.innerHTML=DEPOSIT_PRESETS.map(n=>{
      const actual=depositAmountForPreset(method,n),valid=actual!==null&&actual>=method.minAmount&&actual<=method.maxAmount;
      return `<button type="button" class="amount-preset" data-preset="${n}" data-value="${actual??''}" ${valid?'':'disabled'}><strong>${moneyFmt(n)}</strong>${!valid?'<span>Unavailable</span>':''}</button>`;
    }).join('');
    presetRoot.querySelectorAll('[data-preset]').forEach(b=>b.onclick=()=>{if(b.disabled)return;amountInput.value=b.dataset.value;currentDepositRequest=null;update()});
    update();
  }
  methodGrid.onclick=e=>{const b=e.target.closest('[data-method]');if(!b)return;selectedMethod=b.dataset.method;methodGrid.querySelectorAll('.method-card').forEach(x=>x.classList.toggle('active',x===b));const method=methodsCache.find(x=>x.code===selectedMethod);amountInput.value=depositAmountForPreset(method,10)??method.allowedAmounts[0]??'';currentDepositRequest=null;refreshPresets()};
  amountInput.oninput=()=>{currentDepositRequest=null;update()};
  refreshPresets();
  form.onsubmit=async e=>{
    e.preventDefault();if(submit.disabled)return;
    const amount=Number(amountInput.value),method=selectedMethod, fingerprint=method+':'+amount;
    if(!currentDepositRequest||currentDepositRequest.fingerprint!==fingerprint){currentDepositRequest={fingerprint,key:crypto.randomUUID()}}
    submit.disabled=true;submit.textContent='Creating payment…';
    try{
      const d=await api('/api/finance/deposits',{method:'POST',body:{amount,method,requestKey:currentDepositRequest.key}});
      beginDepositTracking(d);trackDeposit(d.transaction.reference);
      toast('Payment generated. Open the checkout link to pay.');
    }catch(error){toast(error.message,true)}finally{submit.textContent='Generate payment link';update()}
  };
  const returnRef=new URLSearchParams(location.search).get('deposit_ref');
  const savedRef=sessionStorage.getItem('senku_deposit_reference')||returnRef;
  if(savedRef&&/^DEP-[A-Z0-9-]{10,60}$/.test(savedRef)){
    sessionStorage.setItem('senku_deposit_reference',savedRef);
    if(returnRef){const cleanUrl=new URL(location.href);cleanUrl.searchParams.delete('deposit_ref');history.replaceState(null,'',cleanUrl.pathname+cleanUrl.search+cleanUrl.hash)}
    beginDepositTracking({transaction:{reference:savedRef,status:'PENDING',method:'',amount:0}});
    trackDeposit(savedRef);
  }
}

// The public checkout URL is owned by the authenticated account, not the browser.
// Dashboard does not expose account IDs or provider credentials to visitors.
async function loadPublicDepositLink() {
  const panel=document.getElementById('publicSharePanel');
  if(!panel) return;
  try{
    const result=await api('/api/public/links/me');
    if(!document.getElementById('publicSharePanel'))return;
    panel.innerHTML=`<div class="label">YOUR PUBLIC DEPOSIT LINK</div>
      <h3 style="margin:8px 0 3px;font-size:18px">Accept payments without customer login</h3>
      <p class="small muted" style="margin:5px 0 16px">Share this link with a customer. Payments are created under your account and appear in your transactions after provider verification.</p>
      <div class="public-link-row"><input class="input" readonly value="${escapeHtml(result.url)}" id="publicLinkField" aria-label="Your public payment link"><button class="btn btn-primary" type="button" id="copyPublicLink">Copy link</button><a class="btn btn-outline" target="_blank" rel="noopener noreferrer" href="${escapeHtml(result.url)}">Open ↗</a></div>
      <div class="public-link-tools"><span class="small" style="color:${result.enabled?'var(--good)':'var(--bad)'}">${result.enabled?'● Link active':'● Link paused'}</span>
      <button class="btn btn-outline btn-sm" type="button" id="togglePublicLink">${result.enabled?'Pause link':'Enable link'}</button>
      <button class="btn btn-outline btn-sm" type="button" id="rotatePublicLink">Replace link</button></div>`;
    panel.querySelector('#copyPublicLink').onclick=async()=>{
      try { await navigator.clipboard.writeText(result.url); toast('Public deposit link copied.'); }
      catch { const input=panel.querySelector('#publicLinkField');input.select();toast('Select and copy the link.'); }
    };
    panel.querySelector('#togglePublicLink').onclick=async()=>{
      try{await api('/api/public/links/me/toggle',{method:'POST',body:{enabled:!result.enabled}});toast(result.enabled?'Link paused.':'Link enabled.');loadPublicDepositLink();}
      catch(e){toast(e.message,true)}
    };
    panel.querySelector('#rotatePublicLink').onclick=async()=>{
      if(!confirm('Replace this public link? Your old share link will stop working, but existing deposits will continue to be tracked.'))return;
      try{await api('/api/public/links/me/rotate',{method:'POST'});toast('Your public link has been replaced.');loadPublicDepositLink();}
      catch(e){toast(e.message,true)}
    };
  }catch(e){panel.innerHTML=`<div class="notice bad">Public link unavailable: ${escapeHtml(e.message)}</div>`}
}

// Only AGENT accounts have these views; the backend enforces that too.
function agentPayoutRows(rows) {
  if (!rows.length) return '<div class="notice">No payout requests yet.</div>';
  return `<div class="table-wrap"><table><thead><tr><th>Requested</th><th>Type</th><th>Receive</th><th>Fee</th><th>Total Held</th><th>Method</th><th>Status</th><th>Reference</th></tr></thead><tbody>${rows.map(t=>`<tr><td>${escapeHtml(dateFmt(t.createdAt))}</td><td>${escapeHtml(t.type)}</td><td>${moneyFmt(t.net)}</td><td>${moneyFmt(t.fee)}</td><td>${moneyFmt(t.amount)}</td><td>${escapeHtml(t.method)}</td><td>${t.type==='DEPOSIT' && t.status==='SUCCEEDED'?statusPill('APPROVED'):statusPill(t.status)}</td><td class="tiny">${escapeHtml(t.reference)}</td></tr>`).join('')}</tbody></table></div>`;
}
function usd(n){return moneyFmt(n)}
function payoutSummary(amount, fee){return `Amount to receive: <strong>${usd(amount)}</strong> · Fee: <strong>${usd(fee)}</strong> · Total held: <strong>${usd(amount+fee)}</strong>`}
// Optional recipient QR attachment for agent-only payout requests.
// Images are resized locally and EXIF removed before sending to our secured API.
function payoutQrField(prefix, label){
  return `<label class="field payout-qr-field"><span class="label">${escapeHtml(label)} (optional)</span>
    <input type="file" id="${prefix}Qr" class="input" accept="image/png,image/jpeg,image/webp" aria-describedby="${prefix}QrHelp">
    <span id="${prefix}QrHelp" class="small muted">PNG, JPG, or WebP. Optional; your destination details above are still required.</span></label>
    <div class="payout-qr-preview hidden" id="${prefix}QrWrap"><img id="${prefix}QrPreview" alt="Selected recipient QR preview"><div class="stack"><span id="${prefix}QrFilename" class="small muted"></span><button id="${prefix}QrClear" type="button" class="btn btn-outline btn-sm">Remove QR</button></div></div>`;
}
function bindPayoutQrPicker(prefix){
  const input=document.getElementById(prefix+'Qr');
  const wrap=document.getElementById(prefix+'QrWrap');
  const preview=document.getElementById(prefix+'QrPreview');
  const filename=document.getElementById(prefix+'QrFilename');
  let previewUrl=null;
  function reset(){
    input.value='';wrap.classList.add('hidden');preview.removeAttribute('src');filename.textContent='';
    if(previewUrl){URL.revokeObjectURL(previewUrl);previewUrl=null;}
  }
  input.addEventListener('change',()=>{
    if(previewUrl){URL.revokeObjectURL(previewUrl);previewUrl=null;}
    const file=input.files?.[0];
    if(!file){reset();return;}
    if(!['image/png','image/jpeg','image/webp'].includes(file.type) || file.size>8_000_000){
      reset();toast('Select a PNG, JPG or WebP image under 8 MB.',true);return;
    }
    previewUrl=URL.createObjectURL(file);
    preview.src=previewUrl;filename.textContent=file.name;wrap.classList.remove('hidden');
  });
  document.getElementById(prefix+'QrClear').onclick=reset;
  return {input,reset};
}
async function payoutQrPayload(input){
  const file=input.files?.[0];
  if(!file)return undefined;
  if(!['image/png','image/jpeg','image/webp'].includes(file.type) || file.size>8_000_000)
    throw new Error('Select a PNG, JPG or WebP image smaller than 8 MB.');
  let bitmap;
  try { bitmap=await createImageBitmap(file); }
  catch {throw new Error('This QR image could not be opened. Try another photo or screenshot.');}
  try {
    const ratio=Math.min(1,1200/Math.max(bitmap.width,bitmap.height));
    const canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(bitmap.width*ratio));
    canvas.height=Math.max(1,Math.round(bitmap.height*ratio));
    const ctx=canvas.getContext('2d');
    if(!ctx)throw new Error('Image processing is unavailable in this browser.');
    ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
    let mimeType='image/png';let base64=canvas.toDataURL(mimeType).split(',')[1];
    if(base64.length*3/4>1_500_000){
      mimeType='image/jpeg';
      for(const quality of [.92,.82,.7,.55]){
        base64=canvas.toDataURL(mimeType,quality).split(',')[1];
        if(base64.length*3/4<=1_500_000)break;
      }
    }
    if(base64.length*3/4>1_500_000)throw new Error('QR image remains too large. Please crop it closer to the QR code.');
    return {mimeType,base64};
  } finally {bitmap.close?.();}
}
async function viewAdminPayoutQr(transactionId){
  try{
    const base=(window.SENKU_CONFIG?.API_BASE||'').replace(/\/$/,'');
    const response=await fetch(`${base}/api/finance/admin/payouts/${encodeURIComponent(transactionId)}/qr`,{
      headers:{Authorization:`Bearer ${window.senkuAuth.get()}`},cache:'no-store'
    });
    if(!response.ok){const d=await response.json().catch(()=>({}));throw new Error(d.error||'Unable to load recipient QR.');}
    const blob=await response.blob();
    openModal(`<h3>Recipient QR image</h3><p class="small muted">Compare this image against the destination shown in the payout request before sending money.</p>
      <img id="adminQrImage" alt="Agent supplied QR code" style="width:min(100%,420px);display:block;margin:12px auto;border-radius:12px;border:1px solid var(--line)">
      <button type="button" id="adminQrClose" class="btn btn-outline">Close</button>`);
    // openModal clears old image URLs, so assign this one only after opening.
    const localUrl=URL.createObjectURL(blob);
    payoutQrAdminObjectUrl=localUrl;
    document.getElementById('adminQrImage').src=localUrl;
    document.getElementById('adminQrClose').onclick=closeModal;
  }catch(e){toast(e.message,true);}
}

async function renderWithdraw(){
  const [w,policy,history]=await Promise.all([api('/api/finance/wallet'),api('/api/finance/payout-options'),api('/api/finance/transactions?type=WITHDRAWAL')]);
  let requestKey=crypto.randomUUID();
  const networkEntries=Object.entries(policy.networks);
  content.innerHTML=`${pageHead('USDT withdrawal','Request a USDT transfer from your available balance.')}
  <section class="soft-hero"><div class="grid2"><div><div class="tiny muted">AVAILABLE BALANCE</div><div class="amount-large" style="color:var(--blue)">${moneyFmt(w.wallet.available)}</div><div class="small muted">Funds on hold: ${moneyFmt(w.wallet.pending)}</div></div><div><div class="tiny muted">USDT WITHDRAWAL</div><h2>Withdraw USDT</h2><p class="small muted">Minimum $${policy.withdrawalMin}. Withdrawal requests are reviewed before funds are transferred.</p></div></div></section>
  <section class="card card-pad" style="margin-top:16px"><form id="withdrawForm" class="stack">
    <div class="grid2"><label class="field"><span class="label">Amount to receive (USD equivalent)</span><input id="wdAmount" class="input" type="number" min="${policy.withdrawalMin}" max="10000" step="0.01" placeholder="50.00" required></label>
      <label class="field"><span class="label">USDT network</span><select id="wdNetwork" class="select">${networkEntries.map(([code,v])=>`<option value="${escapeHtml(code)}">${escapeHtml(v.label)} — ${moneyFmt(v.fee)} fee</option>`).join('')}</select></label></div>
    <label class="field"><span class="label">Receiving USDT wallet address</span><input id="wdDest" class="input" maxlength="120" autocomplete="off" placeholder="0x... (BEP-20/ERC-20)" required></label>
    ${payoutQrField('wd','Receiving wallet QR image')}
    <div id="wdQuote" class="notice">Enter an amount to calculate the total hold.</div>
    <div class="notice"><strong>Before you submit:</strong> Confirm your wallet address and network. The total amount, including fees, will be reserved from your available balance while our payout team reviews the request. You will receive a tracking reference and can follow its status in Withdrawal requests. Never share your private key or recovery phrase.</div>
    <button class="btn btn-primary" id="wdSubmit">Request USDT withdrawal</button>
  </form></section><section class="card card-pad" style="margin-top:16px"><div class="section-title" style="margin-bottom:14px">Withdrawal requests</div>${agentPayoutRows(history.transactions)}</section>`;
  const form=document.getElementById('withdrawForm'), q=document.getElementById('wdQuote');
  const qrPicker=bindPayoutQrPicker('wd');
  function updateQuote(){const amount=Number(wdAmount.value),network=policy.networks[wdNetwork.value];
    q.innerHTML=amount>0&&network?payoutSummary(amount,network.fee):'Enter an amount to calculate the total hold.';
    wdDest.placeholder=wdNetwork.value==='TRC20'?'T... (Tron TRC-20 address)':'0x... (40 hexadecimal characters)';
  }
  wdAmount.addEventListener('input',updateQuote);wdNetwork.addEventListener('change',updateQuote);updateQuote();
  form.onsubmit=async e=>{e.preventDefault();wdSubmit.disabled=true;try{
    const qrImage=await payoutQrPayload(qrPicker.input);
    const result=await api('/api/finance/withdrawals',{method:'POST',body:{amount:Number(wdAmount.value),network:wdNetwork.value,destination:wdDest.value.trim(),requestKey,...(qrImage?{qrImage}:{})}});
    const notification=result.notification?.sent?'Telegram notification sent.':'Telegram alert not delivered — admin can still see and retry this request.';
    toast('Withdrawal request saved. '+notification);
    openModal(`<h3>Withdrawal request received</h3><p>Status: <strong>Awaiting manual processing</strong></p><p>Reference: <strong>${escapeHtml(result.transaction.reference)}</strong></p><p>Receive: ${moneyFmt(result.transaction.net)} · Held: ${moneyFmt(result.transaction.amount)}</p><p class="small muted">${escapeHtml(notification)}</p><button class="btn btn-primary" onclick="closeModal()">Close</button>`);
    requestKey=crypto.randomUUID();
    const [w2,h2]=await Promise.all([api('/api/finance/wallet'),api('/api/finance/transactions?type=WITHDRAWAL')]);
    const box=form.closest('.card');box.nextElementSibling.innerHTML=`<div class="section-title" style="margin-bottom:14px">Withdrawal requests</div>${agentPayoutRows(h2.transactions)}`;
    const hero=content.querySelector('.soft-hero');hero.querySelector('.amount-large').textContent=moneyFmt(w2.wallet.available);
    hero.querySelector('.small.muted').textContent='Funds on hold: '+moneyFmt(w2.wallet.pending); form.reset();qrPicker.reset();updateQuote();
  }catch(err){toast(err.message,true)}finally{wdSubmit.disabled=false}};
}

async function renderCashout(){
  const [w,policy,history]=await Promise.all([api('/api/finance/wallet'),api('/api/finance/payout-options'),api('/api/finance/transactions?type=CASHOUT')]);
  let requestKey=crypto.randomUUID();
  const methods=Object.entries(policy.cashoutMethods);
  content.innerHTML=`${pageHead('Player cashout','Request a payment to a supported recipient account.')}
  <section class="soft-hero"><div class="grid2"><div><div class="tiny muted">AVAILABLE BALANCE</div><div class="amount-large" style="color:var(--blue)">${moneyFmt(w.wallet.available)}</div><div class="small muted">Funds on hold: ${moneyFmt(w.wallet.pending)}</div></div><div><div class="tiny muted">PLAYER CASHOUT</div><h2>Request player payment</h2><p class="small muted">Minimum $${policy.cashoutMin}. Chime, Cash App, PayPal and Venmo. Our payouts team reviews requests before processing.</p></div></div></section>
  <section class="card card-pad" style="margin-top:16px"><form id="cashoutForm" class="stack">
    <div class="grid2"><label class="field"><span class="label">Amount player should receive (USD)</span><input id="coAmount" class="input" type="number" min="${policy.cashoutMin}" max="10000" step="0.01" placeholder="30.00" required></label>
    <label class="field"><span class="label">Payment platform</span><select id="coMethod" class="select">${methods.map(([code,v])=>`<option value="${escapeHtml(code)}">${escapeHtml(v.label)} — ${v.flatFee?usd(v.flatFee)+' flat fee':v.ratePercent+'% fee'}</option>`).join('')}</select></label></div>
    <label class="field"><span class="label" id="coDestLabel">Player tag / username</span><input id="coDest" class="input" maxlength="180" autocomplete="off" placeholder="Recipient tag or handle" required></label>
    ${payoutQrField('co','Player tag / payment QR image')}
    <div id="coQuote" class="notice">Enter an amount to calculate the total hold.</div>
    <div class="notice"><strong>Before you submit:</strong> Check the recipient's details carefully. The requested amount and fee will be reserved from your available balance while our payout team reviews the request. You'll receive a tracking reference and can follow its status in Cashout requests.</div>
    <button class="btn btn-primary" id="coSubmit">Request player cashout</button>
  </form></section><section class="card card-pad" style="margin-top:16px"><div class="section-title" style="margin-bottom:14px">Cashout requests</div>${agentPayoutRows(history.transactions)}</section>`;
  const form=document.getElementById('cashoutForm'),q=document.getElementById('coQuote');
  const qrPicker=bindPayoutQrPicker('co');
  function updateQuote(){const amount=Number(coAmount.value),method=policy.cashoutMethods[coMethod.value];
    const fee=method ? Math.round((method.flatFee+amount*method.ratePercent/100)*100)/100:0;
    q.innerHTML=amount>0&&method?payoutSummary(amount,fee):'Enter an amount to calculate the total hold.';
    const paypal=coMethod.value==='paypal';document.getElementById('coDestLabel').textContent=paypal?'Player PayPal email':'Player tag / username';coDest.placeholder=paypal?'player@example.com':'Recipient tag / handle';
  }
  coAmount.addEventListener('input',updateQuote);coMethod.addEventListener('change',updateQuote);updateQuote();
  form.onsubmit=async e=>{e.preventDefault();coSubmit.disabled=true;try{
    const qrImage=await payoutQrPayload(qrPicker.input);
    const result=await api('/api/finance/cashouts',{method:'POST',body:{amount:Number(coAmount.value),method:coMethod.value,destination:coDest.value.trim(),requestKey,...(qrImage?{qrImage}:{})}});
    const notification=result.notification?.sent?'Telegram notification sent.':'Telegram alert not delivered — admin can still see and retry this request.';
    toast('Player cashout request saved. '+notification);
    openModal(`<h3>Cashout request received</h3><p>Status: <strong>Awaiting manual processing</strong></p><p>Reference: <strong>${escapeHtml(result.transaction.reference)}</strong></p><p>Player receives: ${moneyFmt(result.transaction.net)} · Held: ${moneyFmt(result.transaction.amount)}</p><p class="small muted">${escapeHtml(notification)}</p><button class="btn btn-primary" onclick="closeModal()">Close</button>`);
    requestKey=crypto.randomUUID();
    const [w2,h2]=await Promise.all([api('/api/finance/wallet'),api('/api/finance/transactions?type=CASHOUT')]);
    const box=form.closest('.card');box.nextElementSibling.innerHTML=`<div class="section-title" style="margin-bottom:14px">Cashout requests</div>${agentPayoutRows(h2.transactions)}`;
    const hero=content.querySelector('.soft-hero');hero.querySelector('.amount-large').textContent=moneyFmt(w2.wallet.available);
    hero.querySelector('.small.muted').textContent='Funds on hold: '+moneyFmt(w2.wallet.pending);form.reset();qrPicker.reset();updateQuote();
  }catch(err){toast(err.message,true)}finally{coSubmit.disabled=false}};
}

async function renderRecharge(){
  content.innerHTML=`${pageHead('Recharge','Top up your SenkuPayout balance with USDT.')}
  <section class="card card-pad"><h3>Recharge your SenkuPayout balance</h3><p class="small muted">Fee: $5 for amounts under $300, $10 for $300 and above. Minimum $100 · Maximum $10,000.</p><form id="rechargeForm" class="stack" style="margin-top:18px"><label class="field"><span class="label">Amount (USD)</span><input id="rcAmount" class="input" type="number" min="100" max="10000" step="0.01" value="100"></label><div class="method-grid"><label class="method-card"><strong>USDT TRC-20</strong><span>Tron</span><input type="radio" name="network" value="TRC20" checked></label><label class="method-card"><strong>USDT BEP-20</strong><span>BNB Chain</span><input type="radio" name="network" value="BEP20"></label><label class="method-card"><strong>USDT ERC-20</strong><span>Ethereum</span><input type="radio" name="network" value="ERC20"></label></div><button class="btn btn-primary btn-block">Generate payment address</button></form></section>`;
  rechargeForm.onsubmit=async e=>{e.preventDefault();const network=new FormData(rechargeForm).get('network');try{const d=await api('/api/finance/recharges',{method:'POST',body:{amount:Number(rcAmount.value),network}});location.href=d.checkoutUrl}catch(err){toast(err.message,true)}};
}

async function renderTransactions(){
  const endpoint=me.role==='ADMIN'?'/api/finance/admin/transactions':'/api/finance/transactions';
  const d=await api(endpoint);
  content.innerHTML=`${pageHead('Transactions','Every deposit and commission in one place.')}<section class="soft-hero" style="margin-bottom:16px"><div class="tiny muted">TRANSACTIONS</div><h2 style="margin:7px 0">Your payment history</h2><p class="small muted">Records are generated by the backend, not the browser.</p><button class="btn btn-outline btn-sm" style="margin-top:12px" data-refresh-payments>Refresh payment statuses</button></section><section class="card card-pad">${txTable(d.transactions,me.role==='ADMIN')}</section>`;
  wirePaymentReconcile();
}

function accountForm(role, agents=[]){
  const agentCreatingUser = role==='USER' && me.role==='AGENT';
  const defaultUserFee = agentCreatingUser ? (Number(me.depositFeeBps||0) + Number(me.commissionBps||0)) : 1700;
  const minimumUserFee = agentCreatingUser ? Number(me.depositFeeBps||0) : 0;
  const feeHint = agentCreatingUser
    ? `<div class="small muted">Minimum ${(minimumUserFee/100).toFixed(2)}%. Your commission on a user's successful deposit is that user's Deposit Fee minus your Deposit Fee. The default starts at ${((defaultUserFee)/100).toFixed(2)}%.</div>`
    : '';

  return `<form id="accountCreateForm" class="stack"><div class="grid2"><label class="field"><span class="label">Username</span><input name="username" class="input" required minlength="3"></label><label class="field"><span class="label">Display name</span><input name="displayName" class="input"></label><label class="field"><span class="label">Temporary password</span><input name="password" type="password" class="input" required minlength="8"></label><label class="field"><span class="label">Deposit fee (basis points)</span><input name="depositFeeBps" type="number" class="input" value="${defaultUserFee}" min="${minimumUserFee}" max="9000">${feeHint}</label>${role==='AGENT'?`<label class="field"><span class="label">Agent commission (basis points)</span><input name="commissionBps" type="number" class="input" value="300" min="0" max="9000"><div class="small muted">Example: Deposit Fee 1500 + Commission 200 makes the default user fee 1700.</div></label>`:''}${role==='USER'&&me.role==='ADMIN'?`<label class="field"><span class="label">Assign to agent (optional)</span><select name="agentId" class="select"><option value="">Direct user</option>${agents.map(a=>`<option value="${a.id}" data-deposit-fee="${a.depositFeeBps||0}" data-commission="${a.commissionBps||0}">${escapeHtml(a.username)} · ${(a.depositFeeBps||0)/100}% fee</option>`).join('')}</select></label>`:''}</div><button class="btn btn-primary">Create ${role.toLowerCase()}</button><div class="small muted">New accounts must change their temporary password after signing in.</div></form>`;
}

async function renderAgents(){
  const d=await api('/api/accounts/admin/agents');
  currentAdminAccounts = d.agents;
  content.innerHTML=`${pageHead('Agents','Only admin can create agents. Agents can create users, but cannot create other agents.')}<section class="card card-pad"><div class="section-title">Create agent</div><div style="margin-top:14px">${accountForm('AGENT')}</div></section><section class="card card-pad" style="margin-top:16px"><div class="section-title" style="margin-bottom:14px">Agents</div>${accountTable(d.agents,true)}</section>`;
  wireAccountCreate('/api/accounts/admin/agents');wireAccountActions();
}

async function renderUsers(){
  if(me.role==='AGENT'){
    const d=await api('/api/accounts/agent/users');
    content.innerHTML=`${pageHead('Users',`Your Deposit Fee is ${(me.depositFeeBps||0)/100}% and Commission is ${(me.commissionBps||0)/100}%. A user's fee cannot be lower than your Deposit Fee. Your actual commission on each successful user deposit is User Deposit Fee minus your Deposit Fee.`)}<section class="card card-pad"><div class="section-title">Create user</div><div style="margin-top:14px">${accountForm('USER')}</div></section><section class="card card-pad" style="margin-top:16px"><div class="section-title" style="margin-bottom:14px">My users</div>${accountTable(d.users,false)}</section>`;
    wireAccountCreate('/api/accounts/agent/users');return;
  }
  const [u,a]=await Promise.all([api('/api/accounts/admin/users'),api('/api/accounts/admin/agents')]);
  currentAdminAccounts = u.users;
  content.innerHTML=`${pageHead('Users','Admin can create/manage users and view each user’s employee accounts from Manage.')}<section class="card card-pad"><div class="section-title">Create user</div><div style="margin-top:14px">${accountForm('USER',a.agents)}</div></section><section class="card card-pad" style="margin-top:16px"><div class="section-title" style="margin-bottom:14px">Users</div>${accountTable(u.users,true)}</section>`;
  wireAccountCreate('/api/accounts/admin/users');wireAccountActions();
}

function accountTable(rows,adminActions){
  if(!rows?.length)return '<div class="notice">No accounts yet.</div>';
  const showBalance=me.role==='ADMIN';
  const commissionText=u=>{
    if(u.role==='AGENT')return `${(u.commissionBps||0)/100}%`;
    if(u.role==='USER'&&u.agent)return `${Math.max(0,(u.depositFeeBps||0)-(u.agent.depositFeeBps||0))/100}%`;
    if(u.role==='USER'&&me.role==='AGENT')return `${Math.max(0,(u.depositFeeBps||0)-(me.depositFeeBps||0))/100}%`;
    return '—';
  };
  return `<div class="table-wrap"><table><thead><tr><th>Username</th><th>Role</th><th>Status</th>${showBalance?'<th>Available</th>':''}<th>Deposit fee</th><th>Commission</th><th>Created</th>${adminActions?'<th>Actions</th>':''}</tr></thead><tbody>${rows.map(u=>`<tr><td><strong>${escapeHtml(u.username)}</strong><div class="tiny muted">${escapeHtml(u.displayName||'')}</div></td><td>${u.role}</td><td>${statusPill(u.status)}</td>${showBalance?`<td>${moneyFmt(u.wallet?.available||0)}</td>`:''}<td>${(u.depositFeeBps||0)/100}%</td><td>${commissionText(u)}</td><td>${escapeHtml(dateFmt(u.createdAt))}</td>${adminActions?`<td><div class="row-actions"><button class="btn btn-outline btn-sm" data-manage-id="${u.id}">Manage</button><button class="btn btn-outline btn-sm" data-status-id="${u.id}" data-status-next="${u.status==='ACTIVE'?'SUSPENDED':'ACTIVE'}">${u.status==='ACTIVE'?'Suspend':'Activate'}</button></div></td>`:''}</tr>`).join('')}</tbody></table></div>`;
}
function wireAccountCreate(endpoint){
  const f=document.getElementById('accountCreateForm');if(!f)return;
  const agentSelect=f.elements.agentId;
  const feeInput=f.elements.depositFeeBps;
  if(agentSelect&&feeInput){
    agentSelect.onchange=()=>{
      const option=agentSelect.selectedOptions[0];
      if(!option?.value){feeInput.min='0';feeInput.value='1700';return;}
      const agentFee=Number(option.dataset.depositFee||0);
      const commission=Number(option.dataset.commission||0);
      feeInput.min=String(agentFee);
      feeInput.value=String(agentFee+commission);
    };
  }
  f.onsubmit=async e=>{e.preventDefault();const fd=new FormData(f);const body=Object.fromEntries(fd.entries());body.depositFeeBps=Number(body.depositFeeBps||1700);if(body.commissionBps!==undefined)body.commissionBps=Number(body.commissionBps||0);if(!body.agentId)delete body.agentId;try{await api(endpoint,{method:'POST',body});toast('Account created.');renderCurrent()}catch(err){toast(err.message,true)}};
}
function wireAccountActions(){
  content.querySelectorAll('[data-status-id]').forEach(b=>b.onclick=async()=>{try{await api(`/api/accounts/admin/accounts/${b.dataset.statusId}/status`,{method:'PATCH',body:{status:b.dataset.statusNext}});toast('Account status updated.');renderCurrent()}catch(err){toast(err.message,true)}});
  content.querySelectorAll('[data-manage-id]').forEach(b=>b.onclick=()=>showAccountManage(b.dataset.manageId));
}
async function showAccountManage(id){
  const u=currentAdminAccounts.find(x=>x.id===id);if(!u)return;
  let employeeData=null;
  if(u.role==='USER'){
    try{employeeData=await api(`/api/accounts/admin/users/${u.id}/employees`)}catch(err){toast(err.message,true);return}
  }
  const employeeSection=u.role==='USER'?`<hr style="border:0;border-top:1px solid var(--line)"><div><div class="section-title">Employees (${employeeData?.user?.employeeCount??u.employeeCount??0})</div><p class="small muted">Read-only view. Admin can see employee usernames but cannot manage employee accounts or their balances.</p>${employeeData?.employees?.length?`<div class="table-wrap" style="margin-top:10px"><table><thead><tr><th>Username</th><th>Display name</th><th>Status</th><th>Created</th></tr></thead><tbody>${employeeData.employees.map(e=>`<tr><td><strong>${escapeHtml(e.username)}</strong></td><td>${escapeHtml(e.displayName||'—')}</td><td>${statusPill(e.status)}</td><td>${escapeHtml(dateFmt(e.createdAt))}</td></tr>`).join('')}</tbody></table></div>`:'<div class="notice" style="margin-top:10px">This user has no employees.</div>'}</div>`:'';
  openModal(`<h3>Manage ${escapeHtml(u.username)}</h3><p class="small muted">Change account pricing, adjust this Agent/User balance with an audit note, or assign a temporary password.${u.role==='USER'?' Employee accounts are shown below as read-only.':''}</p><div class="stack"><form id="feeManage" class="grid2"><label class="field"><span class="label">Deposit fee BPS</span><input name="depositFeeBps" type="number" class="input" value="${u.depositFeeBps||0}"></label><label class="field"><span class="label">Commission BPS</span><input name="commissionBps" type="number" class="input" value="${u.commissionBps||0}" ${u.role==='AGENT'?'':'disabled'}></label><button class="btn btn-primary">Save pricing</button></form><hr style="border:0;border-top:1px solid var(--line)"><form id="balanceManage" class="stack"><label class="field"><span class="label">Balance adjustment (+ credit / - debit)</span><input name="amount" type="number" step="0.01" class="input" placeholder="Example: 50 or -20" required></label><label class="field"><span class="label">Audit note</span><input name="note" class="input" placeholder="Reason for adjustment" required></label><button class="btn btn-outline">Apply balance adjustment</button></form><hr style="border:0;border-top:1px solid var(--line)"><form id="resetManage" class="stack"><label class="field"><span class="label">New temporary password</span><input name="password" type="password" minlength="8" class="input" required></label><button class="btn btn-danger">Reset password</button></form>${employeeSection}<button class="btn btn-outline" onclick="closeModal()">Close</button></div>`);
  const feeForm=document.getElementById('feeManage');
  const balanceForm=document.getElementById('balanceManage');
  const resetForm=document.getElementById('resetManage');
  feeForm.onsubmit=async e=>{e.preventDefault();const fd=new FormData(feeForm);const body={depositFeeBps:Number(fd.get('depositFeeBps'))};if(u.role==='AGENT')body.commissionBps=Number(fd.get('commissionBps'));try{await api(`/api/accounts/admin/accounts/${u.id}/fees`,{method:'PATCH',body});toast('Pricing updated.');closeModal();renderCurrent()}catch(err){toast(err.message,true)}};
  balanceForm.onsubmit=async e=>{e.preventDefault();const fd=new FormData(balanceForm);try{await api('/api/finance/admin/adjust-balance',{method:'POST',body:{userId:u.id,amount:Number(fd.get('amount')),note:fd.get('note')}});toast('Balance adjusted.');closeModal();renderCurrent()}catch(err){toast(err.message,true)}};
  resetForm.onsubmit=async e=>{e.preventDefault();try{await api(`/api/accounts/admin/accounts/${u.id}/reset-password`,{method:'POST',body:{password:new FormData(resetForm).get('password')}});toast('Temporary password set.');closeModal()}catch(err){toast(err.message,true)}};
}

async function renderEmployees(){
  const d=await api('/api/accounts/employees');
  content.innerHTML=`${pageHead('Employees','Create limited login accounts for your staff. Agent accounts see Users here instead.')}<section class="card card-pad"><div class="section-title">Add employee</div><p class="small muted">Employees can create deposits and use their limited staff dashboard, but cannot create player cashouts, withdraw, recharge, create users or manage account settings.</p><form id="empForm" class="grid3" style="margin-top:14px"><label class="field"><span class="label">Username</span><input name="username" class="input" required></label><label class="field"><span class="label">Password</span><input name="password" type="password" class="input" minlength="8" required></label><label class="field"><span class="label">Display name</span><input name="displayName" class="input"></label><button class="btn btn-primary">Create employee</button></form></section><section class="card card-pad" style="margin-top:16px"><div class="section-title" style="margin-bottom:14px">Active employees</div>${accountTable(d.employees,false)}</section>`;
  empForm.onsubmit=async e=>{e.preventDefault();const body=Object.fromEntries(new FormData(empForm).entries());body.depositFeeBps=me.depositFeeBps||1700;try{await api('/api/accounts/employees',{method:'POST',body});toast('Employee created.');renderEmployees()}catch(err){toast(err.message,true)}};
}

async function renderPayouts(){
  const d=await api('/api/finance/admin/transactions');
  const rows=d.transactions.filter(t=>['WITHDRAWAL','CASHOUT'].includes(t.type));
  const pending=rows.filter(t=>t.status==='PENDING').length;
  content.innerHTML=`${pageHead('Payout requests','Review agent payout requests and record the outcome after each transfer.')}
  <section class="soft-hero" style="margin-bottom:16px"><div class="tiny muted">PENDING MANUAL PAYOUTS</div><h2>${pending} request(s) awaiting action</h2><p class="small muted">First complete the real transfer, then enter its external transaction reference and Mark Paid. Reject refunds all held funds.</p><button type="button" id="testTgBtn" class="btn btn-outline btn-sm">Send test Telegram alert</button></section>
  <section class="card card-pad">${rows.length?`<div class="table-wrap"><table><thead><tr><th>Agent</th><th>Type</th><th>Receive</th><th>Fee</th><th>Total Held</th><th>Method</th><th>Destination</th><th>Status</th><th>Telegram</th><th>Reference</th><th>Actions</th></tr></thead><tbody>${rows.map(t=>`<tr><td>${escapeHtml(t.owner?.username||'')}</td><td>${escapeHtml(t.type)}</td><td>${moneyFmt(t.net)}</td><td>${moneyFmt(t.fee)}</td><td>${moneyFmt(t.amount)}</td><td>${escapeHtml(t.method||'—')}</td><td style="max-width:190px;overflow-wrap:anywhere">${escapeHtml(t.destination||'—')}${t.metadata?.hasPayoutQr?`<div style="margin-top:7px"><button type="button" class="btn btn-outline btn-sm" data-view-payout-qr="${escapeHtml(t.id)}">View QR</button></div>`:''}</td><td>${statusPill(t.status)}</td><td>${t.payoutAlert?.sentAt?'<span class="pill good">Sent</span>':'<span class="pill warn">Unsent</span>'}</td><td class="tiny">${escapeHtml(t.reference)}</td><td>${t.status==='PENDING'?`<div class="row-actions"><button class="btn btn-good btn-sm" data-paid="${escapeHtml(t.id)}">Mark Paid</button><button class="btn btn-danger btn-sm" data-reject="${escapeHtml(t.id)}">Reject</button>${!t.payoutAlert?.sentAt?`<button class="btn btn-outline btn-sm" data-notify="${escapeHtml(t.id)}">Retry alert</button>`:''}</div>`:'—'}</td></tr>`).join('')}</tbody></table></div>`:'<div class="notice">No agent payout requests yet.</div>'}</section>`;
  content.querySelectorAll('[data-view-payout-qr]').forEach(b=>b.onclick=()=>viewAdminPayoutQr(b.dataset.viewPayoutQr));
  document.getElementById('testTgBtn').onclick=async()=>{try{await api('/api/finance/admin/telegram/test',{method:'POST'});toast('Test message sent to Telegram.')}catch(err){toast(err.message,true)}};
  content.querySelectorAll('[data-paid]').forEach(b=>b.onclick=()=>payoutAction(b.dataset.paid,'approve'));
  content.querySelectorAll('[data-reject]').forEach(b=>b.onclick=()=>payoutAction(b.dataset.reject,'reject'));
  content.querySelectorAll('[data-notify]').forEach(b=>b.onclick=async()=>{
    b.disabled=true;try{const result=await api(`/api/finance/admin/payouts/${b.dataset.notify}/notify`,{method:'POST'});
      if(!result.notification.sent)throw new Error(result.notification.error||'Telegram alert failed');toast('Telegram notification sent.');renderPayouts();
    }catch(e){toast(e.message,true)}finally{b.disabled=false}
  });
}
async function payoutAction(id,action){
  const paid=action==='approve';
  openModal(`<h3>${paid?'Mark request as PAID':'Reject payout request'}</h3>
    <p class="small muted">${paid?'ONLY do this after manually sending the actual payment outside SenkuPayout. Mark Paid does not transfer money. The held wallet balance will then be settled.':'Rejecting releases all held funds back to the agent wallet.'}</p>
    <form id="payoutDecisionForm" class="stack" style="margin-top:12px"><label class="field"><span class="label">${paid?'External payment reference / transfer confirmation':'Rejection reason'}</span>
    <input name="${paid?'externalReference':'reason'}" class="input" required minlength="${paid?4:3}" maxlength="${paid?140:300}" placeholder="${paid?'Real transaction reference from payment provider':'Reason for rejecting the request'}"></label>
    <div class="row-actions"><button type="button" id="cancelDecision" class="btn btn-outline">Cancel</button><button type="submit" id="submitDecision" class="btn ${paid?'btn-good':'btn-danger'}">${paid?'Confirm — money already sent':'Reject and refund hold'}</button></div></form>`);
  document.getElementById('cancelDecision').onclick=closeModal;
  document.getElementById('payoutDecisionForm').onsubmit=async e=>{
    e.preventDefault();submitDecision.disabled=true;
    try{await api(`/api/finance/admin/payouts/${id}/${action}`,{method:'POST',body:Object.fromEntries(new FormData(e.target).entries())});
      toast(paid?'Marked paid after manual transfer.':'Request rejected and held funds returned.');closeModal();await renderPayouts();
    }catch(err){toast(err.message,true);submitDecision.disabled=false}
  };
}

async function renderMethods(){
  const d=await api('/api/finance/admin/payment-methods');
  content.innerHTML=`${pageHead('Payment methods','Enable methods and control method limits. User-specific deposit fee can be controlled on each account.')}<div class="stack">${d.methods.map(m=>`<form class="card card-pad methodEdit" data-id="${m.id}"><div class="grid4"><label class="field"><span class="label">Label</span><input name="label" class="input" value="${escapeHtml(m.label)}"></label><label class="field"><span class="label">Fee BPS</span><input name="feeBps" type="number" class="input" value="${m.feeBps}"></label><label class="field"><span class="label">Min amount</span><input name="minAmount" type="number" step="0.01" class="input" value="${m.minAmount}"></label><label class="field"><span class="label">Max amount</span><input name="maxAmount" type="number" step="0.01" class="input" value="${m.maxAmount}"></label></div><div style="display:flex;justify-content:space-between;align-items:center;margin-top:13px"><label class="small"><input name="enabled" type="checkbox" ${m.enabled?'checked':''}> Enabled</label><button class="btn btn-primary btn-sm">Save ${escapeHtml(m.code)}</button></div></form>`).join('')}</div>`;
  content.querySelectorAll('.methodEdit').forEach(f=>f.onsubmit=async e=>{e.preventDefault();const fd=new FormData(f);const body={label:fd.get('label'),feeBps:Number(fd.get('feeBps')),minAmount:Number(fd.get('minAmount')),maxAmount:Number(fd.get('maxAmount')),enabled:f.elements.enabled.checked};try{await api(`/api/finance/admin/payment-methods/${f.dataset.id}`,{method:'PATCH',body});toast('Payment method saved.')}catch(err){toast(err.message,true)}})
}

async function renderSupport(){
  const d=await api('/api/support/tickets');
  const first=d.tickets[0];
  content.innerHTML=`${pageHead('Support',me.role==='ADMIN'?'Review and reply to account tickets.':'Open a ticket and keep the conversation in one place.')}
  ${me.role!=='ADMIN'?`<section class="card card-pad" style="margin-bottom:16px"><div class="section-title">New support ticket</div><form id="ticketForm" class="grid2" style="margin-top:12px"><label class="field"><span class="label">Subject</span><input name="subject" class="input" required></label><label class="field"><span class="label">Message</span><input name="message" class="input" required></label><button class="btn btn-primary">Open ticket</button></form></section>`:''}
  <div class="grid2"><section class="card card-pad"><div class="section-title">Tickets</div><div class="stack" style="margin-top:12px">${d.tickets.length?d.tickets.map(t=>`<button class="btn btn-outline" data-ticket="${t.id}" style="justify-content:space-between"><span>${escapeHtml(t.subject)}${me.role==='ADMIN'?` · ${escapeHtml(t.owner?.username||'')}`:''}</span>${statusPill(t.status)}</button>`).join(''):'<div class="notice">No tickets yet.</div>'}</div></section><section class="card card-pad" id="threadPane">${first?threadHtml(first):'<div class="notice">Select a ticket.</div>'}</section></div>`;
  if(document.getElementById('ticketForm'))ticketForm.onsubmit=async e=>{e.preventDefault();const body=Object.fromEntries(new FormData(ticketForm).entries());try{await api('/api/support/tickets',{method:'POST',body});toast('Ticket opened.');renderSupport()}catch(err){toast(err.message,true)}};
  content.querySelectorAll('[data-ticket]').forEach(b=>b.onclick=()=>{const t=d.tickets.find(x=>x.id===b.dataset.ticket);document.getElementById('threadPane').innerHTML=threadHtml(t);wireThread(t)});if(first)wireThread(first);
}
function threadHtml(t){return `<div style="display:flex;justify-content:space-between;align-items:center"><div><div class="section-title">${escapeHtml(t.subject)}</div><div class="tiny muted">${escapeHtml(t.owner?.username||'')} · ${escapeHtml(t.status)}</div></div>${me.role==='ADMIN'?`<button class="btn btn-outline btn-sm" id="toggleTicket">${t.status==='OPEN'?'Close':'Reopen'}</button>`:''}</div><div class="support-thread" style="margin-top:12px">${t.messages.map(m=>`<div class="message ${m.senderId===me.id?'mine':'other'}">${escapeHtml(m.message)}<div class="message-meta">${escapeHtml(m.sender?.username||'')} · ${escapeHtml(dateFmt(m.createdAt))}</div></div>`).join('')}</div><form id="replyForm" style="display:flex;gap:8px;margin-top:10px"><input name="message" class="input" placeholder="Type a message..." required><button class="btn btn-primary">Send</button></form>`}
function wireThread(t){const f=document.getElementById('replyForm');if(f)f.onsubmit=async e=>{e.preventDefault();try{await api(`/api/support/tickets/${t.id}/messages`,{method:'POST',body:{message:new FormData(f).get('message')}});renderSupport()}catch(err){toast(err.message,true)}};const tb=document.getElementById('toggleTicket');if(tb)tb.onclick=async()=>{try{await api(`/api/support/tickets/${t.id}/status`,{method:'PATCH',body:{status:t.status==='OPEN'?'CLOSED':'OPEN'}});renderSupport()}catch(err){toast(err.message,true)}}}

async function renderSecurity(){
  content.innerHTML=`${pageHead('Security','Password and authenticator-based two-factor authentication.')}
  <div class="grid3"><section class="card card-pad"><div style="text-align:center"><div class="feature-icon" style="margin:auto">✓</div><h3>Two-Factor Authentication</h3><p class="small muted">${me.twoFactorEnabled?'2FA is enabled.':'Add an extra layer of security with an authenticator app.'}</p><button id="twofaBtn" class="btn ${me.twoFactorEnabled?'btn-danger':'btn-primary'} btn-block">${me.twoFactorEnabled?'Disable 2FA':'Enable 2FA'}</button></div></section><section class="card card-pad"><div class="section-title">Change Password</div><form id="passwordForm" class="stack" style="margin-top:15px"><input name="currentPassword" type="password" class="input" placeholder="Current password" required><input name="newPassword" type="password" class="input" minlength="8" placeholder="New password" required><button class="btn btn-primary">Update password</button></form></section><section class="card card-pad"><div class="section-title">Session</div><p class="small muted">Signed in as <strong>${escapeHtml(me.username)}</strong> with role <strong>${me.role}</strong>.</p><p class="small muted">Sessions are stored in an HttpOnly cookie. Provider API keys never enter the browser.</p></section></div>`;
  passwordForm.onsubmit=async e=>{e.preventDefault();const body=Object.fromEntries(new FormData(passwordForm).entries());try{await api('/api/auth/change-password',{method:'POST',body});toast('Password changed.');me.mustChangePassword=false;passwordForm.reset()}catch(err){toast(err.message,true)}};
  twofaBtn.onclick=()=>me.twoFactorEnabled?showDisable2fa():start2fa();
}
async function start2fa(){try{const d=await api('/api/security/2fa/start',{method:'POST'});openModal(`<h3>Enable 2FA</h3><p class="small muted">In your authenticator app choose manual setup and enter this key:</p><div class="codebox">${escapeHtml(d.secret)}</div><form id="confirm2fa" class="stack" style="margin-top:14px"><input name="code" class="input" placeholder="6-digit authenticator code" required><button class="btn btn-primary">Confirm and enable</button><button type="button" class="btn btn-outline" onclick="closeModal()">Cancel</button></form>`);confirm2fa.onsubmit=async e=>{e.preventDefault();try{await api('/api/security/2fa/confirm',{method:'POST',body:{code:new FormData(confirm2fa).get('code')}});toast('2FA enabled.');closeModal();await loadMe();renderSecurity()}catch(err){toast(err.message,true)}}}catch(err){toast(err.message,true)}}
function showDisable2fa(){openModal(`<h3>Disable 2FA</h3><form id="disable2fa" class="stack"><input name="password" type="password" class="input" placeholder="Password" required><input name="code" class="input" placeholder="Authenticator code" required><button class="btn btn-danger">Disable 2FA</button><button type="button" class="btn btn-outline" onclick="closeModal()">Cancel</button></form>`);disable2fa.onsubmit=async e=>{e.preventDefault();const body=Object.fromEntries(new FormData(disable2fa).entries());try{await api('/api/security/2fa/disable',{method:'POST',body});toast('2FA disabled.');closeModal();await loadMe();renderSecurity()}catch(err){toast(err.message,true)}}}


async function renderSupplements(){
  const result=await api('/api/admin/deposit-supplements');
  const rows=result.supplements||[];
  content.innerHTML=`${pageHead('Deposit supplements','Review payments that may have been sent with different amounts or sender information.')}
  <div class="notice" style="margin-bottom:16px">A supplement is a customer report, not proof of receipt. Check your merchant's actual received-payment record before approving. Never approve using only the sender's entered details.</div>
  <section class="card card-pad"><div class="table-wrap"><table><thead><tr><th>Submitted</th><th>Account</th><th>Deposit</th><th>Method</th><th>Sender</th><th>Tag / email</th><th>Claimed</th><th>Status</th><th>Review</th></tr></thead><tbody>${rows.length?rows.map(x=>`<tr><td>${escapeHtml(dateFmt(x.createdAt))}</td><td>${escapeHtml(x.transaction?.owner?.username||'—')}</td><td class="tiny">${escapeHtml(x.reference||'—')}<div class="muted">Requested: ${moneyFmt(x.transaction?.amount)}</div></td><td>${escapeHtml(x.transaction?.method||'')}</td><td>${escapeHtml(x.firstName)} ${escapeHtml(x.lastName)}</td><td>${escapeHtml(x.collectionTag||'—')}</td><td>${x.claimedAmount==null?'Not stated':moneyFmt(x.claimedAmount)}</td><td>${statusPill(x.status)}</td><td>${x.status==='SUBMITTED'?`<button class="btn btn-outline btn-sm" data-review-supplement="${escapeHtml(x.id)}">Review</button>`:`<span class="tiny muted">${escapeHtml(x.reviewNote||'Reviewed')}</span>`}</td></tr>`).join(''):'<tr><td colspan="9">No supplement submissions yet.</td></tr>'}</tbody></table></div></section>`;
  const byId=new Map(rows.map(x=>[x.id,x]));
  content.querySelectorAll('[data-review-supplement]').forEach(b=>b.onclick=()=>{
    const x=byId.get(b.dataset.reviewSupplement);if(!x)return;
    openModal(`<h3>Review Supplement</h3><div class="small muted" style="margin:9px 0">Reference: ${escapeHtml(x.reference||'')}<br>Sender: ${escapeHtml(x.firstName)} ${escapeHtml(x.lastName)}<br>Collection: ${escapeHtml(x.collectionTag||'Not provided')}<br>Requested: ${moneyFmt(x.transaction?.amount)} · Reported: ${x.claimedAmount==null?'Not provided':moneyFmt(x.claimedAmount)}</div>
      <div class="notice">Verify the payment independently in your merchant records. Enter the actual received amount and its unique external payment ID. Confirming credits the wallet and closes the original deposit, including expired deposits.</div>
      <form id="supplementVerify" class="stack" style="margin-top:14px">
      <label class="field"><span class="label">Verified amount received (USD) *</span><input class="input" type="number" name="verifiedAmount" step="0.01" min="0.01" max="10000" value="${x.claimedAmount ?? ''}" required></label>
      <label class="field"><span class="label">Actual external payment transaction ID *</span><input class="input" name="externalPaymentReference" minlength="6" maxlength="160" required></label>
      <label class="field"><span class="label">Review note (optional)</span><input class="input" name="note" maxlength="350"></label>
      <label class="small"><input type="checkbox" name="confirmed" required> I independently verified this specific received payment and its amount in the merchant account.</label>
      <button class="btn btn-primary">Verified — Credit actual amount</button></form>
      <div style="margin-top:12px"><button class="btn btn-outline" id="rejectSupplement" type="button">Reject supplement</button></div>`);
    const f=document.getElementById('supplementVerify');
    f.onsubmit=async e=>{
      e.preventDefault();const data=Object.fromEntries(new FormData(f).entries());
      if(data.confirmed!=='on')return toast('Verify the actual payment first.',true);
      const button=f.querySelector('button');button.disabled=true;
      try{
        await api(`/api/admin/deposit-supplements/${encodeURIComponent(x.id)}/verify`,{
          method:'POST',body:{verifiedAmount:Number(data.verifiedAmount),externalPaymentReference:data.externalPaymentReference,note:data.note,confirmed:true}
        });
        closeModal();toast('Verified received amount credited once.');renderSupplements();
      }catch(err){toast(err.message,true)}finally{button.disabled=false}
    };
    document.getElementById('rejectSupplement').onclick=async()=>{
      const reason=prompt('Reason for rejecting this supplement:');if(reason==null)return;
      try{await api(`/api/admin/deposit-supplements/${encodeURIComponent(x.id)}/reject`,{
        method:'POST',body:{reason}
      });closeModal();toast('Supplement rejected. No wallet credit made.');renderSupplements();}
      catch(err){toast(err.message,true)}
    };
  });
}

async function renderAudit(){const d=await api('/api/admin/audit');content.innerHTML=`${pageHead('Audit log','Recent administrative and security actions.')}<section class="card card-pad"><div class="table-wrap"><table><thead><tr><th>Date</th><th>Actor</th><th>Action</th><th>Target</th><th>IP</th></tr></thead><tbody>${d.logs.map(x=>`<tr><td>${escapeHtml(dateFmt(x.createdAt))}</td><td>${escapeHtml(x.actor?.username||'system')}</td><td>${escapeHtml(x.action)}</td><td>${escapeHtml(x.target||'—')}</td><td>${escapeHtml(x.ip||'—')}</td></tr>`).join('')}</tbody></table></div></section>`}

function renderGuide(){
  content.innerHTML=`${pageHead('Guide','SenkuPayout role and transaction workflow reference.')}
  <div class="stack"><div class="guide-card"><h3>Account hierarchy</h3><div class="codebox">ADMIN\n├── AGENT\n│   ├── USER\n│   └── USER\n└── DIRECT USER\n    └── EMPLOYEE</div><p class="small muted">Only ADMIN can create AGENT accounts. AGENT can create USER accounts assigned to that agent and cannot view or manage those users’ balances. USER can create EMPLOYEE accounts. EMPLOYEE can create deposits for their parent user. Admin may view a User’s employees from the User Manage tab, but employee accounts are read-only for Admin. There is no public registration route.</p></div><div class="guide-card"><h3>Payment flow</h3><div class="codebox">Browser → SenkuPayout API → Provider adapter → Hosted checkout\nProvider confirmation/webhook → backend verification → transaction succeeds → wallet credit → optional agent commission</div></div><div class="guide-card"><h3>Payment processing</h3><p class="small muted">Deposits use a secure checkout and are credited only after verified payment confirmation. Only agents may request USDT withdrawals and player cashouts. Requested funds remain on hold while the payout team reviews the request. Admins can review, mark paid after a real transfer, or reject a payout and release the held funds. Notifications do not transfer money.</p></div><div class="guide-card"><h3>No image assets</h3><p class="small muted">This project uses CSS, text and native browser UI only. There are no PNG/JPG/WebP image assets and no external font or icon package in the frontend.</p></div></div>`;
}

async function renderCurrent(){
  syncNav();const view=activeView();
  if(me.mustChangePassword && view!=='security'){location.hash='security';toast('Change your temporary password before continuing.');return;}
  content.innerHTML='<div class="notice">Loading…</div>';
  const allowed=(NAV[me.role]||[]).map(x=>x[0]).concat('guide');if(!allowed.includes(view)){location.hash='home';return}
  try{
    const map={home:renderHome,deposit:renderDeposit,withdraw:renderWithdraw,cashout:renderCashout,recharge:renderRecharge,transactions:renderTransactions,supplements:renderSupplements,agents:renderAgents,users:renderUsers,employees:renderEmployees,payouts:renderPayouts,methods:renderMethods,support:renderSupport,security:renderSecurity,audit:renderAudit,guide:renderGuide};
    await map[view]();
  }catch(err){if(err.status===401){location.href='login.html';return}content.innerHTML=`${pageHead('Something went wrong')}<div class="notice bad">${escapeHtml(err.message)}</div>`}
}

window.addEventListener('hashchange',()=>{clearDepositPolling();renderCurrent()});
(async()=>{if(!await loadMe())return;renderNav();if(!location.hash)location.hash='home';else renderCurrent()})();
