(() => {
"use strict";
const $ = id => document.getElementById(id);
const DB_NAME = "sanad-peer-lab-v1";
const STORE = "operations";
let db, pc, channel, pendingRole = null;
const encoder = new TextEncoder();
function status(message, kind="") { $("status").textContent=message; $("status").dataset.kind=kind; }
function openDb() {
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open(DB_NAME,1);
    request.onupgradeneeded=()=>request.result.createObjectStore(STORE,{keyPath:"id"});
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
  });
}
function tx(mode="readonly") { return db.transaction(STORE,mode).objectStore(STORE); }
function allOps() {
  return new Promise((resolve,reject)=>{const r=tx().getAll();r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
}
function putOp(op) {
  return new Promise((resolve,reject)=>{const r=tx("readwrite").put(op);r.onsuccess=()=>resolve();r.onerror=()=>reject(r.error);});
}
async function hash(body) {
  const bytes=encoder.encode(JSON.stringify(body,Object.keys(body).sort()));
  const digest=await crypto.subtle.digest("SHA-256",bytes);
  return [...new Uint8Array(digest)].map(b=>b.toString(16).padStart(2,"0")).join("");
}
async function makeOp(text) {
  const body={id:crypto.randomUUID(),createdAt:new Date().toISOString(),author:crypto.randomUUID(),type:"post",text};
  return {...body,sha256:await hash(body)};
}
async function valid(op) {
  if(!op || typeof op!=="object" || typeof op.id!=="string" || typeof op.text!=="string" || op.type!=="post") return false;
  const {sha256,...body}=op; return sha256===await hash(body);
}
async function render() {
  const ops=(await allOps()).sort((a,b)=>a.createdAt.localeCompare(b.createdAt));
  $("posts").replaceChildren();
  if(!ops.length){$("posts").textContent="لا توجد منشورات بعد.";return;}
  for(const op of ops){
    const item=document.createElement("div");item.className="note";
    const content=document.createElement("div");content.textContent=op.text;
    const meta=document.createElement("small");meta.textContent=new Date(op.createdAt).toLocaleString();
    item.append(content,meta);$("posts").append(item);
  }
}
function send(obj) { if(channel?.readyState==="open") channel.send(JSON.stringify(obj)); }
async function receive(raw) {
  let msg; try{msg=JSON.parse(raw);}catch{return;}
  if(msg.kind==="sync-request"){send({kind:"sync-data",ops:await allOps()});return;}
  if(msg.kind==="sync-data" && Array.isArray(msg.ops)){
    let count=0;
    for(const op of msg.ops){if(await valid(op)){await putOp(op);count++;}}
    await render();status("اكتملت المزامنة. استقبلنا "+count+" عملية سليمة.","good");return;
  }
  if(msg.kind==="operation" && await valid(msg.op)){
    await putOp(msg.op);await render();status("وصل منشور جديد وحُفظ محلياً.","good");
  }
}
function setupPeer(initiator) {
  pc=new RTCPeerConnection({iceServers:[{urls:"stun:stun.l.google.com:19302"}]});
  pc.onconnectionstatechange=()=>status("حالة الاتصال: "+pc.connectionState,pc.connectionState==="connected"?"good":"");
  pc.ondatachannel=e=>{channel=e.channel;wireChannel();};
  if(initiator){channel=pc.createDataChannel("sanad-ops",{ordered:true});wireChannel();}
}
function wireChannel(){
  channel.onopen=async()=>{status("اتصال مباشر قائم. تتم مزامنة السجل المحلي…","good");send({kind:"sync-request"});};
  channel.onmessage=e=>receive(e.data);
  channel.onclose=()=>status("انقطع الاتصال. بياناتك المحلية محفوظة.");
}
function waitIce(){
  if(pc.iceGatheringState==="complete") return Promise.resolve();
  return new Promise(resolve=>{
    const timer=setTimeout(resolve,12000);
    pc.addEventListener("icegatheringstatechange",()=>{
      if(pc.iceGatheringState==="complete"){clearTimeout(timer);resolve();}
    });
  });
}
$("offerBtn").onclick=async()=>{
  try{setupPeer(true);pendingRole="offer";const offer=await pc.createOffer();await pc.setLocalDescription(offer);status("نجمع معلومات الاتصال…");await waitIce();$("signalOut").value=JSON.stringify(pc.localDescription);status("انسخ رمز الدعوة وأرسله للطرف الثاني.");}
  catch(e){status("تعذر إنشاء الدعوة: "+e.message,"bad");}
};
$("answerBtn").onclick=async()=>{
  try{
    const offer=JSON.parse($("signalIn").value);
    if(offer.type!=="offer") throw new Error("الرمز ليس دعوة صالحة");
    setupPeer(false);await pc.setRemoteDescription(offer);
    const answer=await pc.createAnswer();await pc.setLocalDescription(answer);await waitIce();
    $("signalOut").value=JSON.stringify(pc.localDescription);pendingRole="answer";
    status("أرسل رمز الرد إلى صاحب الدعوة.");
  }catch(e){status("تعذر إنشاء الرد: "+e.message,"bad");}
};
$("applyBtn").onclick=async()=>{
  try{
    const signal=JSON.parse($("signalIn").value);
    if(signal.type!=="answer" || !pc || pendingRole!=="offer") throw new Error("على صاحب الدعوة لصق رمز الرد بعد إنشاء الدعوة.");
    await pc.setRemoteDescription(signal);status("تم تسليم الرد. ننتظر اتصال الجهازين…");
  }catch(e){status("تعذر معالجة الرمز: "+e.message,"bad");}
};
$("copyBtn").onclick=async()=>{if(!$("signalOut").value)return;try{await navigator.clipboard.writeText($("signalOut").value);status("تم نسخ الرمز.");}catch{status("انسخ الرمز يدوياً من المربع.");}};
$("saveBtn").onclick=async()=>{
  const text=$("postText").value.trim();if(!text)return;
  const op=await makeOp(text);await putOp(op);$("postText").value="";await render();
  send({kind:"operation",op});status(channel?.readyState==="open"?"حُفظ محلياً وأُرسل للطرف المتصل.":"حُفظ محلياً؛ سيُزامن عند الاتصال التالي.","good");
};
(async()=>{try{db=await openDb();await render();status("التخزين المحلي جاهز. يمكنك العمل دون اتصال.","good");}catch(e){status("تعذر فتح التخزين المحلي: "+e.message,"bad");}})();
})();