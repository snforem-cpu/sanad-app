import { createIdentity, createPost, verifyOperation, missingIds, chunk } from "./peer-core.mjs";
(() => {
"use strict";
const $ = id => document.getElementById(id);
const DB_NAME = "sanad-peer-lab-v2";
const DB_VERSION = 2;
const OPS = "operations";
const IDENTITIES = "identities";
const MAX_MESSAGE_CHARS = 300000;
const peers = new Set();
let db, identity, nextSeq = 1, pendingPc = null, pendingRole = null;
function status(message, kind="") { $("status").textContent = message; $("status").dataset.kind = kind; }
function openDb() {
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open(DB_NAME,DB_VERSION);
    request.onupgradeneeded=()=>{
      const d=request.result;
      if(!d.objectStoreNames.contains(OPS)) d.createObjectStore(OPS,{keyPath:"id"});
      if(!d.objectStoreNames.contains(IDENTITIES)) d.createObjectStore(IDENTITIES,{keyPath:"id"});
    };
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
  });
}
function store(name,mode="readonly") { return db.transaction(name,mode).objectStore(name); }
function requestValue(request) {
  return new Promise((resolve,reject)=>{request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});
}
async function allOps() { return requestValue(store(OPS).getAll()); }
async function putOp(op) { return requestValue(store(OPS,"readwrite").put(op)); }
async function loadIdentity() {
  const saved=await requestValue(store(IDENTITIES).get("local"));
  if(saved) return saved.value;
  const created=await createIdentity();
  await requestValue(store(IDENTITIES,"readwrite").put({id:"local",value:created}));
  return created;
}
function openChannels() {
  return [...peers].filter(pc=>pc.connectionState==="connected" && pc._sanadChannel?.readyState==="open").map(pc=>pc._sanadChannel);
}
function updatePeerStatus() {
  const connected=openChannels().length;
  $("peerCount").textContent=String(connected);
}
function send(channel,obj) {
  if(channel?.readyState!=="open") return false;
  const data=JSON.stringify(obj);
  if(data.length>MAX_MESSAGE_CHARS || channel.bufferedAmount>1000000) return false;
  channel.send(data); return true;
}
function broadcast(obj) { for(const channel of openChannels()) send(channel,obj); }
async function render() {
  const ops=(await allOps()).sort((a,b)=>a.createdAt.localeCompare(b.createdAt));
  $("posts").replaceChildren();
  if(!ops.length){$("posts").textContent="لا توجد منشورات بعد.";return;}
  for(const op of ops){
    const item=document.createElement("div");item.className="note";
    const content=document.createElement("div");content.textContent=op.text;
    const meta=document.createElement("small");meta.textContent="هوية "+op.author.slice(0,12)+"… · "+new Date(op.createdAt).toLocaleString();
    item.append(content,meta);$("posts").append(item);
  }
}
async function syncWith(channel, remoteIds) {
  if(!Array.isArray(remoteIds) || remoteIds.length>5000 || remoteIds.some(id=>typeof id!=="string" || id.length>140)) return;
  const local=await allOps(), localIds=local.map(op=>op.id);
  const needFromPeer=missingIds(localIds,remoteIds);
  const sendToPeer=missingIds(remoteIds,localIds);
  for(const ids of chunk(needFromPeer,100)) send(channel,{kind:"sync-want",ids});
  const byId=new Map(local.map(op=>[op.id,op]));
  for(const ids of chunk(sendToPeer,20)) {
    const ops=ids.map(id=>byId.get(id)).filter(Boolean);
    if(ops.length) send(channel,{kind:"sync-ops",ops});
  }
}
async function receive(channel,raw) {
  if(typeof raw!=="string" || raw.length>MAX_MESSAGE_CHARS) return;
  let msg; try{msg=JSON.parse(raw);}catch{return;}
  if(msg.kind==="sync-hello"){await syncWith(channel,msg.ids);return;}
  if(msg.kind==="sync-want" && Array.isArray(msg.ids) && msg.ids.length<=100) {
    const ops=await allOps(), wanted=new Set(msg.ids);
    for(const batch of chunk(ops.filter(op=>wanted.has(op.id)),20)) send(channel,{kind:"sync-ops",ops:batch});
    return;
  }
  if(msg.kind==="sync-ops" && Array.isArray(msg.ops) && msg.ops.length<=20) {
    let count=0;
    for(const op of msg.ops) if(await verifyOperation(op)){await putOp(op);count++;}
    if(count){await render();status("اكتملت مزامنة "+count+" عملية موثقة.","good");}
    return;
  }
  if(msg.kind==="operation" && await verifyOperation(msg.op)) {
    await putOp(msg.op);await render();status("وصلت عملية موقّعة وحُفظت محلياً.","good");
  }
}
function wireChannel(pc,channel) {
  pc._sanadChannel=channel;
  channel.onopen=async()=>{
    updatePeerStatus();status("اتصال مباشر قائم. نتحقق من سجل الأقران ونزامن الفجوات…","good");
    const ops=await allOps();send(channel,{kind:"sync-hello",ids:ops.slice(0,5000).map(op=>op.id)});
  };
  channel.onmessage=e=>receive(channel,e.data).catch(err=>status("خطأ في المزامنة: "+err.message,"bad"));
  channel.onclose=updatePeerStatus;
  pc.onconnectionstatechange=()=>{updatePeerStatus();if(pc.connectionState==="failed"||pc.connectionState==="disconnected")status("انقطع اتصال أحد الأقران؛ السجل المحلي محفوظ.");};
}
function setupPeer(initiator) {
  const pc=new RTCPeerConnection({iceServers:[]});
  peers.add(pc);
  pc.ondatachannel=e=>wireChannel(pc,e.channel);
  if(initiator) wireChannel(pc,pc.createDataChannel("sanad-ops",{ordered:true}));
  return pc;
}
function waitIce(pc) {
  if(pc.iceGatheringState==="complete") return Promise.resolve();
  return new Promise(resolve=>{
    const timer=setTimeout(resolve,15000);
    pc.addEventListener("icegatheringstatechange",()=>{
      if(pc.iceGatheringState==="complete"){clearTimeout(timer);resolve();}
    });
  });
}
$("offerBtn").onclick=async()=>{
  try{
    pendingPc=setupPeer(true);pendingRole="offer";
    const offer=await pendingPc.createOffer();await pendingPc.setLocalDescription(offer);
    status("نجمع معلومات الاتصال المباشر…");await waitIce(pendingPc);
    $("signalOut").value=JSON.stringify(pendingPc.localDescription);
    status("انسخ الدعوة وأرسلها للطرف الآخر عبر قناة متاحة بينكما.");
  }catch(e){status("تعذر إنشاء الدعوة: "+e.message,"bad");}
};
$("answerBtn").onclick=async()=>{
  try{
    const offer=JSON.parse($("signalIn").value);
    if(offer.type!=="offer") throw new Error("الرمز ليس دعوة صالحة");
    pendingPc=setupPeer(false);await pendingPc.setRemoteDescription(offer);
    const answer=await pendingPc.createAnswer();await pendingPc.setLocalDescription(answer);await waitIce(pendingPc);
    $("signalOut").value=JSON.stringify(pendingPc.localDescription);pendingRole="answer";
    status("أرسل رمز الرد إلى صاحب الدعوة.");
  }catch(e){status("تعذر إنشاء الرد: "+e.message,"bad");}
};
$("applyBtn").onclick=async()=>{
  try{
    const signal=JSON.parse($("signalIn").value);
    if(signal.type!=="answer" || !pendingPc || pendingRole!=="offer") throw new Error("على صاحب الدعوة لصق رمز الرد بعد إنشاء الدعوة.");
    await pendingPc.setRemoteDescription(signal);status("تم تسليم الرد. ننتظر اتصال الطرف الآخر…");
  }catch(e){status("تعذر معالجة الرمز: "+e.message,"bad");}
};
$("copyBtn").onclick=async()=>{if(!$("signalOut").value)return;try{await navigator.clipboard.writeText($("signalOut").value);status("تم نسخ الرمز.");}catch{status("انسخ الرمز يدوياً من المربع.");}};
$("saveBtn").onclick=async()=>{
  try{
    const text=$("postText").value.trim();if(!text)return;
    const op=await createPost(identity,nextSeq++,text);
    await putOp(op);$("postText").value="";await render();
    broadcast({kind:"operation",op});
    status(openChannels().length?"وُقّع المنشور وحُفظ محلياً وأُرسل للأقران المتصلين.":"وُقّع المنشور وحُفظ محلياً؛ سيُزامن عند اتصال قرين لاحقاً.","good");
  }catch(e){status("تعذر حفظ المنشور: "+e.message,"bad");}
};
(async()=>{
  try{
    if(!window.isSecureContext || !crypto?.subtle) throw new Error("يلزم فتح المختبر عبر HTTPS مع دعم WebCrypto.");
    db=await openDb();identity=await loadIdentity();
    const ops=await allOps();
    nextSeq=ops.filter(op=>op.author===identity.author).reduce((n,op)=>Math.max(n,op.seq+1),1);
    $("identity").textContent=identity.author.slice(0,20)+"…";
    await render();status("الهوية المشفّرة والتخزين المحلي جاهزان. لا يوجد خادم إشارة أو STUN أو TURN.","good");
  }catch(e){status("تعذر التهيئة: "+e.message,"bad");}
})();
})();