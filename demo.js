/* Demo backend for GitHub Pages: everything is kept in this browser (localStorage). */
(function(){
var D=864e5,K_S='rm_subs',K_T='rm_stock',K_SET='rm_set',K_H='rm_hist',F=['name','salt','company','mrp','stock','status','firm','scheme'];
var FIRMS=[{"code": "MD", "name": "Meghavi Distributors", "color": "#1f9d57"}, {"code": "MM", "name": "Meghavi Medical", "color": "#d64545"}, {"code": "MC", "name": "Meghavi Chemist", "color": "#e8c11a"}, {"code": "MP", "name": "Meghavi Pharmacy", "color": "#2f6fd6"}, {"code": "MH", "name": "Meghavi Healthcare", "color": "#e8841a"}];
function jget(k,d){try{var v=localStorage.getItem(k);return v?JSON.parse(v):d}catch(e){return d}}
function jset(k,v){try{localStorage.setItem(k,JSON.stringify(v));return true}catch(e){return false}}
var SET=jget(K_SET,{siteName:'Rajvi Med',tagline:'Pharma & Medical',phone:'',address:'',gst:'',stockDisplay:'qty',lowStockLimit:10,showOutOfStock:1,publicStock:1,publicRecent:1});
function fmt(ms){return new Date(ms).toLocaleString('en-IN',{day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'})}
function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
function subs(){return jget(K_S,[])}
function stockObj(){return jget(K_T,{items:[],asOf:''})}
function st(q){return q<=0?'out':q<=SET.lowStockLimit?'low':'in'}
function row(p){return{id:p.id,product_name:p.product_name,company:p.company,agency:p.agency,scheme:p.scheme,drug:p.drug,doctor_name:p.doctor_name,mr_name:p.mr_name,mr_number:p.mr_number,image:p.image||null,image_name:p.image_name,stock:p.stock,status:p.status,is_new:Date.now()-p.t<7*D,date:fmt(p.t)}}
function ok(d){return Promise.resolve({ok:true,status:200,json:function(){return Promise.resolve(d)}})}
var SF=['product_name','company','agency','scheme','drug','doctor_name','mr_name','mr_number','image_name'];
var _f=window.fetch;
window.fetch=function(u,o){
  u=String(u);
  if(u.indexOf('api.php?a=stock')>-1){var s=stockObj();return ok({fields:F,items:s.items,firms:FIRMS,asOf:s.asOf,siteName:SET.siteName})}
  if(u.indexOf('staff.php?a=')<0)return _f.apply(this,arguments);
  var q=new URLSearchParams(u.split('?')[1]),a=q.get('a'),b={};try{b=JSON.parse(o&&o.body||'{}')}catch(e){}
  var DB=subs(),sorted=function(){return DB.slice().sort(function(x,y){return y.t-x.t})};
  if(a==='dash'){var s=stockObj(),un=sorted().filter(function(p){return p.status==='new'}),t=new Date(),low=0,out=0;t.setHours(0,0,0,0);
    s.items.forEach(function(i){if(i[4]<=0)out++;else if(i[4]<=SET.lowStockLimit)low++});
    var H=jget(K_H,[]);
    return ok({latest:sorted().slice(0,5).map(row),notify:{count:un.length,list:un.slice(0,5).map(row)},subs:{total:DB.length,today:DB.filter(function(p){return p.t>=t.getTime()}).length,unseen:un.length},stock:{total:s.items.length,out:out,low:low},history:H,low_limit:SET.lowStockLimit})}
  if(a==='subs'){var tk=(q.get('q')||'').toLowerCase().split(/\s+/).filter(Boolean),stt=q.get('status'),off=+q.get('offset')||0;
    var l=sorted().filter(function(p){return(stt==='new'||stt==='seen'||stt==='done'?p.status===stt:true)&&tk.every(function(k){return SF.some(function(f){return String(p[f]||'').toLowerCase().indexOf(k)>-1})})});
    var r={items:l.slice(off,off+40).map(row),total:l.length,low_limit:SET.lowStockLimit};if(!off)r.latest=sorted().slice(0,5).map(row);return ok(r)}
  if(a==='sub_update'){DB.forEach(function(p){if(p.id===b.id){if(b.status)p.status=b.status;if(b.stock!=null)p.stock=+b.stock}});jset(K_S,DB);return ok({ok:true})}
  if(a==='sub_delete'){jset(K_S,DB.filter(function(p){return p.id!==b.id}));return ok({ok:true})}
  if(a==='seen_all'){DB.forEach(function(p){if(p.status==='new')p.status='seen'});jset(K_S,DB);return ok({ok:true})}
  if(a==='stock'){var s2=stockObj();return ok({items:s2.items.map(function(r){return{name:r[0],salt:r[1],company:r[2],mrp:r[3],stock:r[4],status:st(r[4]),firm:r[6],scheme:r[7],location:''}}),firms:FIRMS,asOf:s2.asOf,low_limit:SET.lowStockLimit,siteName:SET.siteName})}
  if(a==='settings')return ok({settings:SET,firms:FIRMS});
  if(a==='settings_save'){SET=b;if(b.firms&&b.firms.length)FIRMS=b.firms;jset(K_SET,SET);return ok({ok:true,settings:SET,firms:FIRMS})}
  if(a==='stock_publish'){
    var cur=stockObj(),touched={},rows=[];
    (b.items||[]).forEach(function(i){var f=String(i.firm||b.firm||'').toUpperCase();touched[f]=(touched[f]||0)+1;
      rows.push([i.name,i.salt||'',i.company||'',i.mrp==null?null:i.mrp,Math.max(0,+i.stock||0),'',f,i.scheme||''])});
    var keep=cur.items.filter(function(r){return !touched[r[6]]});
    var all=keep.concat(rows);all.sort(function(x,y){return x[0]<y[0]?-1:x[0]>y[0]?1:0});
    if(!jset(K_T,{items:all,asOf:fmt(Date.now())})){return Promise.resolve({ok:false,status:500,json:function(){return Promise.resolve({error:'This demo stores data in the browser and the file is too large for it. The live site has no such limit.'})}})}
    var H=jget(K_H,[]);H.unshift({date:fmt(Date.now()),message:b.message||'Stock upload',count:rows.length,can_undo:false});jset(K_H,H.slice(0,20));
    return ok({ok:true,count:rows.length,firms:touched})}
  if(a==='stock_undo')return Promise.resolve({ok:false,status:422,json:function(){return Promise.resolve({error:'Undo is not available in the demo.'})}});
  if(a==='passwd')return ok({ok:true});
  return ok({error:'demo'});
};

/* ---- homepage: product form saves into this browser ---- */
document.addEventListener('DOMContentLoaded',function(){
  var form=document.getElementById('pf');
  if(form){
    var card=form.parentNode;
    function note(cls,msg){var n=card.querySelector('.demo-note');if(!n){n=document.createElement('p');n.className='demo-note msg';n.setAttribute('role','status');card.insertBefore(n,form)}n.className='demo-note msg '+cls;n.textContent=msg;n.scrollIntoView({block:'center'})}
    if(sessionStorage.getItem('rm_ok')){sessionStorage.removeItem('rm_ok');note('ok','Thank you! Your product has been submitted. (Demo: open Staff Login to see it.)')}
    form.addEventListener('submit',function(e){
      e.preventDefault();e.stopImmediatePropagation();
      var v=function(id){return document.getElementById(id).value.trim()};
      var req={product_name:'Product Name',company:'Company',agency:'Agency / Distributor',drug:'Drug / Composition',mr_name:'MR Name',mr_number:'MR Mobile Number'};
      for(var k in req){if(!v(k)){document.getElementById(k).focus();return note('err',req[k]+' is required.')}}
      if(!/^[0-9+() \-]{6,20}$/.test(v('mr_number')))return note('err','Enter a valid mobile number (digits only).');
      var fi=document.getElementById('image').files[0];
      if(fi&&fi.size>window.MAX_IMG)return note('err','The image is larger than 3 MB.');
      function save(img){
        var list=subs();list.unshift({id:Date.now(),product_name:v('product_name'),company:v('company'),agency:v('agency'),scheme:v('scheme'),drug:v('drug'),doctor_name:v('doctor_name'),mr_name:v('mr_name'),mr_number:v('mr_number'),image:img,image_name:fi?fi.name:'',stock:0,status:'new',t:Date.now()});
        jset(K_S,list.slice(0,200));sessionStorage.setItem('rm_ok','1');location.href='index.html#form';location.reload();
      }
      if(!fi)return save(null);
      var r=new FileReader();r.onload=function(){var im=new Image();im.onload=function(){var s=Math.min(1,360/Math.max(im.width,im.height)),c=document.createElement('canvas');c.width=im.width*s;c.height=im.height*s;c.getContext('2d').drawImage(im,0,0,c.width,c.height);save(c.toDataURL('image/jpeg',.7))};im.onerror=function(){save(null)};im.src=r.result};r.readAsDataURL(fi);
    },true);
  }
  /* recent submissions from this browser */
  var rec=document.getElementById('recent');
  if(rec){var list=subs().slice(0,8);
    if(list.length){var pad=rec.querySelector('.pad');
      pad.innerHTML='<div class="car"><button class="car-btn prev" type="button" id="cPrev" aria-label="Previous">&#8249;</button><div class="track" id="track" tabindex="0">'+list.map(function(p){
        return '<article class="rc"><span class="rc-ic" aria-hidden="true"><svg viewBox="0 0 48 48"><rect x="13" y="6" width="22" height="7" rx="2"/><path d="M11 15h26v25a3 3 0 0 1-3 3H14a3 3 0 0 1-3-3z"/><path d="M24 22v12M18 28h12" class="w"/></svg></span><div class="rc-b"><div class="rc-top"><b>'+esc(p.product_name)+'</b>'+(Date.now()-p.t<7*D?'<span class="pill">New</span>':'')+'</div><span class="rc-co">'+esc(p.company)+'</span><span class="rc-dt"><svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>'+fmt(p.t)+'</span></div></article>'}).join('')+'</div><button class="car-btn next" type="button" id="cNext" aria-label="Next">&#8250;</button></div><div class="dots" id="dots"></div>'}}
  /* staff page: logout goes home (no server in the demo) */
  var lo=document.getElementById('logoutBtn');
  if(lo)lo.addEventListener('click',function(e){e.stopImmediatePropagation();location.href='index.html'},true);
});
})();
