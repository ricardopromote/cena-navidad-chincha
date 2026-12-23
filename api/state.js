// Cena de Navidad — Chincha. API serverless (Vercel).
// Almacenamiento: Vercel Blob como registro de eventos append-only (un JSON por acción,
// sin sobrescribir), para que varios hermanos puedan marcar a la vez sin pisarse.
// Cada ítem tiene nombre (text) y cantidad (qty) separados. Los ítems antiguos que
// llevaban la cantidad dentro del texto se separan al leer, si el parseo es seguro.
const SEED = ['Papel aluminio','3 kg papa amarilla','2 kg papa blanca','1 kg manzana agua (grande)','Chocolate premium sin azúcar','Un tarro de leche','1 kg azúcar','1 kg sal','Cebolla para la zarza (todos comen)','Limón','Kion','Canela','Puré: +1 kg papa amarilla, chupamarquina','Servilletas','Piña hawaiana?','Guindones','Cinta scotch','Papel toalla','Pavo','Aderezo de pavo'];
const PREFIX = 'cena-navidad/events/';
const TOKEN = process.env.BLOB_READ_WRITE_TOKEN;

function clean(v, max){ return String(v||'').trim().replace(/\s+/g,' ').slice(0,max); }
function now(){ return new Date().toLocaleString('sv-SE',{timeZone:'America/Lima'}); }
function rid(){ return Math.random().toString(16).slice(2,12); }
function cap(s){ return s ? s.charAt(0).toUpperCase()+s.slice(1) : s; }

// Separa "3 kg papa amarilla" -> {qty:'3 kg', text:'Papa amarilla'} solo cuando el
// patrón inicial es inequívoco: número (o fracción, o un/una) + unidad opcional.
const UNITS = 'kg|kilos?|k|g|gr|gramos?|tarros?|paquetes?|rollos?|soles|unidades?|litros?|l|ml|docenas?|cajas?|bolsas?|botellas?|latas?';
function parseQty(raw){
  const s = clean(raw,120);
  let m = s.match(new RegExp('^(\\d+(?:[.,]\\d+)?(?:\\s*\\/\\s*\\d+)?|\\d+\\s*\\/\\s*\\d+)\\s*('+UNITS+')?\\b\\s+(?:de\\s+)?(.+)$','i'));
  if(!m) m = s.match(new RegExp('^(un|una)\\s+('+UNITS+')\\b\\s+(?:de\\s+)?(.+)$','i'));
  if(!m) return {qty:'', text:s};
  let num = m[1].replace(/\s+/g,'');
  if(/^un(a)?$/i.test(num)) num = '1';
  let unit = (m[2]||'').toLowerCase();
  if(unit==='k') unit = 'kg';
  const rest = clean(m[3],120);
  if(!rest) return {qty:'', text:s};
  return {qty: unit ? num+' '+unit : num, text: cap(rest)};
}
function label(it){ return (it.qty ? it.qty+' ' : '') + it.text; }
function cleanDate(v){ const d=clean(v,10); if(!/^\d{4}-\d{2}-\d{2}$/.test(d)) return '';
  const t=new Date(d+'T12:00:00Z'); return (!isNaN(t)&&t.toISOString().slice(0,10)===d)?d:''; }
function extraFields(src){ return {place:clean(src.place,60), date:cleanDate(src.date), obs:clean(src.obs,200)}; }

async function listEvents(){
  let blobs=[], cursor;
  do{
    const u='https://blob.vercel-storage.com?prefix='+encodeURIComponent(PREFIX)+'&limit=1000'+(cursor?'&cursor='+encodeURIComponent(cursor):'');
    const r=await fetch(u,{headers:{Authorization:'Bearer '+TOKEN},cache:'no-store'});
    if(!r.ok) throw new Error('blob list '+r.status);
    const j=await r.json(); blobs=blobs.concat(j.blobs||[]); cursor=j.hasMore?j.cursor:null;
  }while(cursor);
  const events=await Promise.all(blobs.map(async b=>{
    try{ const d=await fetch(b.url,{cache:'no-store'}); return d.ok?await d.json():null; }catch(e){ return null; }
  }));
  return events.filter(Boolean).sort((a,b)=>a.seq-b.seq);
}
async function putEvent(ev){
  const path=PREFIX+ev.seq+'-'+rid()+'.json';
  const r=await fetch('https://blob.vercel-storage.com/'+path,{
    method:'PUT',
    headers:{Authorization:'Bearer '+TOKEN,'x-api-version':'7','x-add-random-suffix':'0',
      'x-content-type':'application/json','x-cache-control-max-age':'0'},
    body:JSON.stringify(ev)});
  if(!r.ok) throw new Error('blob put '+r.status);
}
function fold(events){
  const items=SEED.map((t,i)=>({id:'seed-'+i,...parseQty(t),place:'',date:'',obs:'',done:false,doneBy:'',doneAt:'',addedBy:'Ricardo',addedAt:''}));
  const logs=[];
  let people=null;
  for(const ev of events){
    logs.push({ts:ev.ts,name:ev.name,action:ev.logAction,detail:ev.detail||'',ip:ev.ip||''});
    if(ev.type==='add'){
      const p = ev.qty!==undefined ? {qty:clean(ev.qty,30),text:clean(ev.text,120)} : parseQty(ev.text);
      items.push({id:ev.itemId,...p,...extraFields(ev),done:false,doneBy:'',doneAt:'',addedBy:ev.name,addedAt:ev.ts});
    }
    else if(ev.type==='toggle'){ const it=items.find(x=>x.id===ev.itemId); if(it){it.done=ev.done;it.doneBy=ev.done?ev.name:'';it.doneAt=ev.done?ev.ts:'';} }
    else if(ev.type==='edit'){ const it=items.find(x=>x.id===ev.itemId);
      if(it){ const p = ev.qty!==undefined ? {qty:clean(ev.qty,30),text:clean(ev.text,120)} : parseQty(ev.text);
        it.qty=p.qty; it.text=p.text;
        if(ev.place!==undefined) it.place=clean(ev.place,60);
        if(ev.date!==undefined) it.date=cleanDate(ev.date);
        if(ev.obs!==undefined) it.obs=clean(ev.obs,200); } }
    else if(ev.type==='delete'){ const i=items.findIndex(x=>x.id===ev.itemId); if(i>=0) items.splice(i,1); }
    else if(ev.type==='people'){ const n=parseInt(ev.people,10); if(n===0) people=null; else if(n>=1&&n<=500) people=n; }
  }
  // Pendientes primero (orden original); comprados después, el más reciente
  // primero y el más antiguo al final. Sin doneAt: estable, al final de los comprados.
  const ordered=items.map((it,i)=>({it,i})).sort((a,b)=>{
    if(a.it.done!==b.it.done) return a.it.done?1:-1;
    if(a.it.done){ const da=a.it.doneAt||'', db=b.it.doneAt||'';
      if(da!==db) return da<db?1:-1; }
    return a.i-b.i;
  }).map(x=>x.it);
  return {items:ordered, people, logs:logs.slice(-100).reverse()};
}

const handler = async (req,res)=>{
  res.setHeader('Cache-Control','no-store');
  if(!TOKEN) return res.status(500).json({error:'Falta BLOB_READ_WRITE_TOKEN: conecta el Blob store al proyecto.'});
  try{
    const body = req.method==='POST' ? (typeof req.body==='string'?JSON.parse(req.body||'{}'):(req.body||{})) : {};
    const action=body.action||'list';
    const name=clean(body.name,40)||'Sin nombre';
    const ip=clean((req.headers['x-forwarded-for']||'').split(',')[0],45);
    const events=await listEvents();
    const state=fold(events);
    let ev=null;
    const base={seq:Date.now(),ts:now(),name,ip};
    if(action==='access') ev={...base,type:'access',logAction:'accedió',detail:''};
    else if(action==='add'){ const text=clean(body.text,120); const qty=clean(body.qty,30); const ex=extraFields(body);
      if(text) ev={...base,type:'add',itemId:'i-'+rid(),text,qty,...ex,logAction:'agregó',
        detail:label({qty,text})+(ex.place?' ('+ex.place+')':'')}; }
    else if(action==='toggle'){ const it=state.items.find(x=>x.id===body.id);
      if(it) ev={...base,type:'toggle',itemId:it.id,done:!it.done,logAction:!it.done?'compró':'desmarcó',detail:label(it)}; }
    else if(action==='edit'){ const it=state.items.find(x=>x.id===body.id);
      const text=clean(body.text,120); const qty=clean(body.qty,30); const ex=extraFields(body);
      if(it&&text) ev={...base,type:'edit',itemId:it.id,text,qty,...ex,logAction:'editó',
        detail:label(it)+' → '+label({qty,text})+(ex.place?' ('+ex.place+')':'')}; }
    else if(action==='delete'){ const it=state.items.find(x=>x.id===body.id);
      if(it) ev={...base,type:'delete',itemId:it.id,logAction:'quitó',detail:label(it)}; }
    else if(action==='people'){ const n=parseInt(body.people,10);
      if(n>=0&&n<=500&&n!==(state.people||0))
        ev={...base,type:'people',people:n,logAction:'cambió el número de personas',
            detail:(state.people?state.people+' → ':'')+(n?n+' personas':'sin definir')}; }
    if(ev){ await putEvent(ev); events.push(ev); }
    res.status(200).json(fold(events));
  }catch(e){ res.status(500).json({error:String(e.message||e)}); }
};
handler.parseQty = parseQty;
module.exports = handler;
