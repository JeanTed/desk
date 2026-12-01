/* ================================================================
   DESK — Lecture marché (bloc « lec », Plan Futures)
   Une petite case qui répond à trois questions avant de trader :
   1. Tendance : 4 h (structure) et 1 h (élan) → biais acheteur / vendeur / neutre
   2. Où est le prix : position dans le range des 5 dernières séances,
      distance au plus haut / plus bas d'hier et de la nuit
   3. Volatilité : VXN (ou VIX), amplitude du jour, annonces fortes,
      titres sensibles dans les news
   → sens repris du Biais du jour (plan.js, qui reçoit la tendance via CK.lec.trend)
   → AGRESSIVITÉ : Offensive / Normale / Prudente / Défensive, avec la raison.
   Données : bougies 1 h du perpétuel OKX de l'indice (direct, sans délai),
   VXN/VIX via TradingView (CK.fut.rows), agenda (S.cal), news (S.news).
   Grille de lecture mécanique, pas un conseil : les seuils sont dans REG.
   ================================================================ */
(function(){
"use strict";
var CK=window.CK,u=CK.u,S=CK.S,esc=u.esc,nf=u.nf,FT=CK.fut;
var OKX="https://www.okx.com";
var INST={NDX:"US100-USDT-SWAP",SPX:"SPX-USDT-SWAP"};
var VOLX={NDX:["CBOE:VXN","VXN"],SPX:["TVC:VIX","VIX"]};

/* ---- RÉGLAGES : modifie ces chiffres pour adapter la lecture à ta pratique ---- */
var REG={
  ema:20,            /* moyenne mobile utilisée pour la tendance (en bougies) */
  jours:5,           /* nombre de séances pour le range */
  extreme:.15,       /* « près d'un extrême » = dans les 15 % hauts ou bas du range */
  procheVeille:.15,  /* « collé » au plus haut/bas d'hier = à moins de 15 % de l'amplitude moyenne */
  place:.40,         /* « beaucoup de place » = prix dans les 40 % opposés au sens du biais */
  /* VXN (ou VIX) comparé à SA PROPRE moyenne 20 jours : sous 0,9 × calme, 0,9–1,1 normal, 1,1–1,25 agité, au-dessus tendu.
     Ainsi, dans une période durablement volatile, la case ne reste pas bloquée sur « tendu ». */
  vxRel:[.9,1.1,1.25],
  vxAbs:[50,35],     /* garde-fou : VXN au-dessus de 50 (VIX au-dessus de 35) = au moins « agité » quoi qu'il arrive */
  hausseVol:8,       /* VXN/VIX en hausse de 8 % ou plus dans la journée : un cran de plus */
  baisseVol:-8,      /* VXN/VIX en baisse de 8 % ou plus : apaisement, un cran de moins */
  ampForte:1.3,      /* amplitude moyenne des 3 dernières séances > 1,3 × celle des 10 : volatilité en hausse */
  ampConso:.9,       /* 90 % de l'amplitude moyenne déjà parcourue : mouvement du jour bien entamé */
  annonceAlerte:60,  /* annonce forte dans les 60 min : volatilité au moins « agitée » */
  annonceStop:30,    /* annonce forte dans les 30 min : agressivité défensive */
  newsFenetre:2,     /* fenêtre des titres sensibles (heures) */
  newsRatio:2,       /* titres sensibles des 2 dernières heures ≥ 2 × la moyenne des 24 h : un cran de plus */
  newsMin:5,         /* … et au moins 5 titres (évite les fausses alertes quand il y a peu de news) */
  faible:.45         /* Biais du jour « faible » sous 45 % du score maximum : agressivité plafonnée à Normale */
};
/* mots qui signalent un contexte géopolitique ou macro chargé (anglais + français) */
var CHAUD=/tariff|droits? de douane|war\b|guerre|missile|strike on|frappe|attack|attaque|sanction|invasion|nuclear|nucléaire|iran|israel|israël|russia|russie|ukraine|taiwan|china|chine|shutdown|default|défaut|emergency|urgence|powell|fomc|rate (cut|hike)|baisse des taux|hausse des taux|trump|white house|maison blanche|recession|récession|crash|selloff|sell-off|plunge|chute|downgrade/i;

var D={},VS={};   /* VS : moyenne 20 jours du VXN et du VIX (TradingView) */
function loadVS(){
  return q(u.fetchJSON("https://scanner.tradingview.com/global/scan",{method:"POST",headers:{"Content-Type":"text/plain;charset=UTF-8"},body:JSON.stringify({symbols:{tickers:["CBOE:VXN","TVC:VIX"]},columns:["SMA20"]})},12000)).then(function(j){
    if(j&&j.data)j.data.forEach(function(o){if(+o.d[0]>0)VS[o.s]=+o.d[0];});render();});
}   /* bougies par indice : {ts, h1:[…], err} */
function q(p){return p.catch(function(){return null;});}
function sym(){var s=CK.ls("plSym")||"NDX";return FT.base(s==="YM"||s==="RTY"?"NDX":s);}
function disp(){var s=CK.ls("plSym")||"NDX";return FT.is(s)?s:FT.base(s==="YM"||s==="RTY"?"NDX":s);}
function hm(ms){return new Date(ms).toLocaleTimeString("fr-FR",{timeZone:"Europe/Paris",hour:"2-digit",minute:"2-digit"});}
function nyParts(ms){var o={};new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",hourCycle:"h23",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",weekday:"short"}).formatToParts(new Date(ms)).forEach(function(p){o[p.type]=p.value;});return o;}
function pts(v){return (v>0?"+":v<0?"−":"")+nf(Math.abs(v),0)+" pts";}

function load(b){
  /* 300 bougies 1 h ≈ 12 jours : assez pour la moyenne 20 en 4 h et 10 séances d'amplitude */
  return q(u.fetchJSON(OKX+"/api/v5/market/candles?instId="+INST[b]+"&bar=1H&limit=300",null,12000)).then(function(j){
    var A=j&&j.data;if(!A||A.length<60){D[b]=D[b]||{};D[b].err=true;render();return;}
    var bars=A.map(function(r){return {t:+r[0],o:+r[1],h:+r[2],l:+r[3],c:+r[4]};}).filter(function(x){return x.h>0&&x.l>0;}).sort(function(a,c){return a.t-c.t;});
    D[b]={ts:Date.now(),h1:bars};render();
  });
}

/* séance Globex (18 h–17 h New York) : clé = date New York de (t + 6 h) ; samedi/dimanche = week-end, ignorés */
function sessKey(t){var p=nyParts(t+6*3600000);return {k:p.year+"-"+p.month+"-"+p.day,we:p.weekday==="Sat"||p.weekday==="Sun"};}
function sessions(bars){
  var M={},L=[];bars.forEach(function(x){var s=sessKey(x.t);if(s.we)return;if(!M[s.k]){M[s.k]={k:s.k,b:[]};L.push(M[s.k]);}M[s.k].b.push(x);});
  L.forEach(function(s){s.h=Math.max.apply(null,s.b.map(function(x){return x.h;}));s.l=Math.min.apply(null,s.b.map(function(x){return x.l;}));});
  return L;
}
/* bougies 4 h construites à partir des 1 h (alignées sur 18 h New York) */
function to4h(bars){
  var out=[],cur=null;
  bars.forEach(function(x){var p=nyParts(x.t),h=(+p.hour+6)%24,g=p.year+p.month+p.day+"|"+Math.floor(h/4)+"|"+sessKey(x.t).k;
    if(!cur||cur.g!==g){cur={g:g,t:x.t,o:x.o,h:x.h,l:x.l,c:x.c};out.push(cur);}else{cur.h=Math.max(cur.h,x.h);cur.l=Math.min(cur.l,x.l);cur.c=x.c;}});
  return out;
}
function ema(arr,n){var k=2/(n+1),e=null,o=[];arr.forEach(function(v){e=e==null?v:v*k+e*(1-k);o.push(e);});return o;}
/* tendance : prix vs moyenne + pente de la moyenne + structure (sommets/creux) → −3…+3 */
function trend(bars){
  if(!bars||bars.length<REG.ema+8)return null;
  var c=bars.map(function(x){return x.c;}),e=ema(c,REG.ema),n=c.length-1,p=c[n],thr=p*.0003;
  var s1=p>e[n]?1:-1,sl=e[n]-e[n-3],s2=sl>thr?1:sl<-thr?-1:0;
  function hi(a,b){return Math.max.apply(null,bars.slice(a,b).map(function(x){return x.h;}));}
  function lo(a,b){return Math.min.apply(null,bars.slice(a,b).map(function(x){return x.l;}));}
  var H1=hi(n-3,n+1),H0=hi(n-7,n-3),L1=lo(n-3,n+1),L0=lo(n-7,n-3),s3=H1>H0&&L1>L0?1:H1<H0&&L1<L0?-1:0;
  var sc=s1+s2+s3;
  return {sc:sc,d:sc>=2?1:sc<=-2?-1:0,ema:e[n],
    why:(s1>0?"prix au-dessus":"prix sous")+" de la moyenne "+REG.ema+", moyenne "+(s2>0?"qui monte":s2<0?"qui baisse":"à plat")+", "+(s3>0?"sommets et creux montants":s3<0?"sommets et creux descendants":"structure sans direction")};
}
function tLab(t){if(!t)return ['neu',"—"];return t.d>0?["up","▲ Haussier"]:t.d<0?["dn","▼ Baissier"]:["warn","◆ Range"];}

function calc(b){
  var d=D[b];if(!d||!d.h1)return null;
  var bars=d.h1,last=bars[bars.length-1],p=(CK.levels&&CK.levels.px&&CK.levels.px[b]>0)?CK.levels.px[b]:last.c,now=Date.now();
  var t1=trend(bars),t4=trend(to4h(bars));
  var ss=sessions(bars);if(ss.length<3)return null;
  var cur=ss[ss.length-1],prev=ss[ss.length-2],win=ss.slice(-REG.jours);
  var hi=Math.max.apply(null,win.map(function(s){return s.h;})),lo=Math.min.apply(null,win.map(function(s){return s.l;}));
  hi=Math.max(hi,p);lo=Math.min(lo,p);
  var pos=hi>lo?(p-lo)/(hi-lo):.5;
  /* nuit = séance en cours avant 9 h 30 New York */
  var on=cur.b.filter(function(x){var q2=nyParts(x.t),m=+q2.hour*60+(+q2.minute);return m<570||m>=1080;});
  var onh=on.length?Math.max.apply(null,on.map(function(x){return x.h;})):null,onl=on.length?Math.min.apply(null,on.map(function(x){return x.l;})):null;
  var done=ss.slice(0,-1),r10=done.slice(-10).map(function(s){return s.h-s.l;}),r3=done.slice(-3).map(function(s){return s.h-s.l;});
  function avg(a){return a.length?a.reduce(function(x,y){return x+y;},0)/a.length:null;}
  var adr=avg(r10),adr3=avg(r3),todayR=Math.max(cur.h,p)-Math.min(cur.l,p),conso=adr?todayR/adr:null;

  /* ---- volatilité : jugée par rapport à la normale récente, pas à des chiffres fixes ---- */
  var vx=VOLX[b],vr=FT.rows&&FT.rows[vx[0]],sma=VS[vx[0]],lvl=1,V=[];
  if(vr&&vr.c>0){
    var r=sma>0?vr.c/sma:null,abs=b==="NDX"?REG.vxAbs[0]:REG.vxAbs[1];
    if(r!=null){lvl=r<REG.vxRel[0]?0:r<REG.vxRel[1]?1:r<REG.vxRel[2]?2:3;}
    if(vr.c>=abs)lvl=Math.max(lvl,2);
    V.push(vx[1]+" "+nf(vr.c,1)+(r!=null?" ("+(r>=1?"+":"−")+nf(Math.abs(r-1)*100,0)+" % vs sa moyenne 20 j)":""));
    if(isFinite(vr.ch)&&vr.ch>=REG.hausseVol){lvl++;V.push("en forte hausse "+(FT.cash()?"aujourd'hui":"à la dernière séance")+" (+"+nf(vr.ch,1)+" %)");}
    else if(isFinite(vr.ch)&&vr.ch<=REG.baisseVol){lvl--;V.push("en forte baisse "+(FT.cash()?"aujourd'hui":"à la dernière séance")+" (−"+nf(-vr.ch,1)+" %) : apaisement");}
  }
  if(adr&&adr3&&adr3>adr*REG.ampForte){lvl++;V.push("amplitude des 3 dernières séances en hausse");}
  var ev=(S.cal||[]).filter(function(e){return e.imp==="hi"&&e.ts>now-5*60000;}).sort(function(a,c){return a.ts-c.ts;})[0]||null,evMin=ev?(ev.ts-now)/60000:null;
  if(ev&&evMin<=REG.annonceAlerte)lvl=Math.max(lvl,2);
  /* titres sensibles : 2 dernières heures comparées à la moyenne par tranche de 2 h sur 24 h */
  var hot=0,hot24=0,N=S.news||{},seen={};Object.keys(N).forEach(function(k){if(k==="crypto"||!Array.isArray(N[k]))return;N[k].forEach(function(x){if(!x||!x.ts)return;var t=String(x.title||"");if(seen[t])return;seen[t]=1;if(!CHAUD.test(t+" "+String(x.fr||"")))return;if(now-x.ts<24*3600000)hot24++;if(now-x.ts<REG.newsFenetre*3600000)hot++;});});
  var hotAvg=hot24*REG.newsFenetre/24;
  if(hot>=REG.newsMin&&hot>=hotAvg*REG.newsRatio){lvl++;V.push("news sensibles inhabituellement nombreuses");}
  lvl=Math.max(0,Math.min(3,lvl));
  var VL=[["up","CALME"],["neu","NORMAL"],["warn","AGITÉ"],["dn","TENDU"]][lvl];

  /* ---- sens : celui du Biais du jour (plan.js), qui inclut déjà la tendance ; à défaut, la tendance seule ---- */
  var a4=t4?t4.d:0,a1=t1?t1.d:0,bd=0,repli=!!(a4&&a1===-a4),src="tendance";
  var BJ=CK.plan&&CK.plan.bias?CK.plan.bias():null;
  var weak=false;if(BJ&&BJ.lab){bd=BJ.lab[0]==="up"?1:BJ.lab[0]==="dn"?-1:0;src="biais du jour";weak=!!BJ.weak;}
  else bd=a4||a1;
  var dirTxt=(bd>0?src+" acheteur":bd<0?src+" vendeur":src+" neutre")+(bd&&weak?" (faible)":"");
  repli=repli&&bd===a4;

  /* ---- agressivité : 0 défensive, 1 prudente, 2 normale, 3 offensive ---- */
  var ag,why=[],dH=prev.h-p,dL=p-prev.l,near=adr?adr*REG.procheVeille:0;
  var topX=pos>=1-REG.extreme||(dH>=0&&dH<near),botX=pos<=REG.extreme||(dL>=0&&dL<near);
  if(bd>0){
    if(topX){ag=1;why.push(p>prev.h?dirTxt+", prix déjà au-dessus du plus haut d'hier et en haut du range : ne pas chasser, attendre un retest qui tient":dirTxt+" mais prix collé au haut du range : risque de rejet, attendre la cassure confirmée");}
    else if(pos<=REG.place){ag=3;why.push(dirTxt+" et prix bas dans le range : de la place jusqu'en haut");}
    else{ag=2;why.push(dirTxt+", prix au milieu du range");}
  }else if(bd<0){
    if(botX){ag=1;why.push(p<prev.l?dirTxt+", prix déjà sous le plus bas d'hier et en bas du range : ne pas chasser, attendre un retest qui tient":dirTxt+" mais prix collé au bas du range : risque de rebond, attendre la cassure confirmée");}
    else if(pos>=1-REG.place){ag=3;why.push(dirTxt+" et prix haut dans le range : de la place jusqu'en bas");}
    else{ag=2;why.push(dirTxt+", prix au milieu du range");}
  }else{
    if(topX||botX){ag=2;why.push(dirTxt+" : pas de direction, prix sur un extrême : jouer le rejet ou la cassure de l'extrême");}
    else{ag=1;why.push(dirTxt+" : pas de direction et prix au milieu du range : peu d'avantage");}
  }
  if(weak&&ag>2){ag=2;why.push("biais faible : pas d'offensive");}
  if(repli&&ag>1){ag=Math.min(ag,topX||botX?2:1);why.push("le 1 h est en repli contre le 4 h");}
  if(conso!=null&&conso>=REG.ampConso&&ag>1){ag--;why.push("déjà "+nf(conso*100,0)+" % de l'amplitude moyenne parcourue");}
  if(lvl===2&&ag>1){ag--;why.push("volatilité agitée : taille réduite");}
  if(lvl===3){ag=0;why.push("marché bien plus nerveux que d'habitude : réduire la taille ou attendre");}
  if(ev&&evMin<=REG.annonceStop&&evMin>-5){ag=0;why.push("annonce forte "+(evMin>0?"dans "+Math.round(evMin)+" min":"en cours")+" : "+(ev.fr||ev.t||""));}
  var AG=[["dn","DÉFENSIVE"],["warn","PRUDENTE"],["neu","NORMALE"],["up","OFFENSIVE"]][ag];
  return {p:p,t1:t1,t4:t4,pos:pos,hi:hi,lo:lo,pdh:prev.h,pdl:prev.l,onh:onh,onl:onl,adr:adr,conso:conso,todayR:todayR,
    vol:VL,V:V,hotAvg:hotAvg,ev:ev,evMin:evMin,hot:hot,ag:AG,why:why,ts:d.ts,last:last.t};
}

var OPEN=false;
function render(){
  var host=u.$("lec");if(!host)return;
  var b=sym(),z=calc(b),ds=disp(),name=ds==="NDX"?"Nasdaq 100":ds==="SPX"?"S&P 500":ds;
  if(!z){host.innerHTML='<div class="empty">'+(D[b]&&D[b].err?"Bougies OKX indisponibles pour l'instant, nouvel essai dans 2 min…":"Calcul de la lecture marché…")+'</div>';host._h=null;return;}
  var off=FT.is(ds)?FT.info(ds,z.p).v:0;
  var g1=tLab(z.t1),g4=tLab(z.t4),mk=Math.max(0,Math.min(100,z.pos*100));
  var evTxt=z.ev?('<span class="lec-ev'+(z.evMin<=REG.annonceAlerte?' warn':'')+'">⚠ '+(new Date(z.ev.ts).toLocaleDateString("fr-FR",{timeZone:"Europe/Paris"})===new Date().toLocaleDateString("fr-FR",{timeZone:"Europe/Paris"})?"":new Date(z.ev.ts).toLocaleDateString("fr-FR",{timeZone:"Europe/Paris",weekday:"short",day:"numeric"})+" ")+hm(z.ev.ts)+' · '+esc(z.ev.fr||z.ev.t||"")+(z.evMin>0&&z.evMin<180?' (dans '+Math.round(z.evMin)+' min)':'')+'</span>'):'';
  var out='<div class="lec kc kc-'+z.ag[0]+(OPEN?' open':'')+'">'+
    '<div class="lec-hd"><span class="x-k">'+esc(name)+'</span><span class="lec-ts mono">màj '+hm(z.ts)+'</span></div>'+
    '<div class="lec-big"><span class="x-k">Agressivité</span><b class="lec-lab '+z.ag[0]+'">'+z.ag[1]+'</b></div>'+
    '<ul class="lec-why">'+z.why.map(function(w){return '<li>'+esc(w)+'</li>';}).join("")+'</ul>'+
    '<div class="lec-row"><span class="x-k">Tendance</span><span class="lec-t"><em>4 h</em> <b class="'+g4[0]+'">'+g4[1]+'</b></span><span class="lec-t"><em>1 h</em> <b class="'+g1[0]+'">'+g1[1]+'</b></span></div>'+
    '<div class="lec-row lec-rg"><span class="x-k">Range '+REG.jours+' j</span><span class="lec-bd mono">'+nf(z.lo+off,0)+'</span><div class="lec-bar"><i style="left:'+mk.toFixed(1)+'%"></i></div><span class="lec-bd mono">'+nf(z.hi+off,0)+'</span><b class="mono">'+nf(mk,0)+' %</b></div>'+
    '<div class="lec-row"><span class="x-k">Volatilité</span><b class="lec-v '+z.vol[0]+'">'+z.vol[1]+'</b><span class="lec-vd">'+esc(z.V.join(" · "))+'</span></div>'+
    '<div class="lec-row lec-sub"><span>Amplitude du jour '+(z.adr?nf(z.todayR,0)+' pts = <b class="mono">'+nf(z.conso*100,0)+' %</b> de la moyenne ('+nf(z.adr,0)+' pts)':'—')+'</span>'+
      '<span>News sensibles ('+REG.newsFenetre+' h) : <b class="mono">'+z.hot+'</b> (habituel ≈ '+nf(z.hotAvg,0)+')</span></div>'+evTxt+
    '<button type="button" class="kc-q" data-lecq aria-expanded="'+OPEN+'" title="À quoi ça sert ?">?</button>'+
    '<div class="kc-help"><span class="x-k">Comment c\'est calculé</span>'+
      '<p><b>Tendance</b> : sur les bougies 4 h et 1 h, trois votes : prix au-dessus ou sous la moyenne '+REG.ema+', pente de cette moyenne, sommets et creux montants ou descendants. 2 votes sur 3 dans le même sens = tendance, sinon range. 4 h : '+esc(z.t4?z.t4.why:"—")+'. 1 h : '+esc(z.t1?z.t1.why:"—")+'.</p>'+
      '<p><b>Range</b> : position du prix entre le plus bas ('+nf(z.lo,0)+') et le plus haut ('+nf(z.hi,0)+') des '+REG.jours+' dernières séances (0 % = au plus bas). Les plus hauts et plus bas d\'hier et de la nuit sont dans le bloc Niveaux du jour.</p>'+
      '<p><b>Volatilité</b> : le '+VOLX[b][1]+' comparé à sa propre moyenne 20 jours (et non à un chiffre fixe), sa variation du jour, l\'amplitude récente des séances, annonces fortes de l\'agenda et nombre de titres liés à la géopolitique ou à la Fed (tarifs, guerre, Iran, Chine, Powell, Trump…) des 2 dernières heures, comparé à leur rythme habituel sur 24 h.</p>'+
      '<p><b>Agressivité</b> : croise le sens du Biais du jour (qui compte déjà la tendance 4 h / 1 h), la place restante dans le range et la volatilité. Les seuils se règlent dans <code>REG</code> en haut de <code>lec.js</code>.</p>'+
      '<p>Prix : perpétuel OKX de l\'indice, en direct. Une grille de lecture pour cadrer ta séance, pas un signal : le déclenchement reste sur ton DOM.</p></div>'+
  '</div>';
  if(host._h!==out){host.innerHTML=out;host._h=out;}
}

CK.lec={boot:function(){
  var host=u.$("lec");if(!host)return;
  host.addEventListener("click",function(e){if(!e.target.closest("[data-lecq]"))return;OPEN=!OPEN;host._h=null;render();});
  function all(){load("NDX");load("SPX");loadVS();}
  all();setInterval(function(){if(!document.hidden)all();},120000);
  setInterval(render,5000);
},render:render,calc:calc,REG:REG,trend:function(b){var d=D[b];if(!d||!d.h1)return null;return {t1:trend(d.h1),t4:trend(to4h(d.h1))};}};
})();
