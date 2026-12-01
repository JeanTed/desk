/* ================================================================
   AVANT L'OUVERTURE US (bloc « preo », en haut de Plan Futures)
   Pour chaque contrat (MNQ, MES, YM, RTY) :
   - variation par rapport au règlement de la veille (≈ fixing CME de 16 h New York,
     référence officielle et base des limites de variation) ;
   - variation depuis l'ouverture Globex (18 h New York = minuit à Paris) :
     le mouvement de la nuit et de la séance européenne.
   Données : robot futpx.py (Yahoo Finance, champs S.st, S.o, S.c).
   MNQ et MES : prix en direct = perpétuel OKX + écart contrat/perpétuel du robot.
   Bouton « Rafraîchir » : relit le robot et OKX tout de suite (à faire vers 15 h 25).
   ================================================================ */
(function(){
"use strict";
var CK=window.CK,u=CK.u,esc=u.esc,nf=u.nf,FT=CK.fut;
var OKX="https://www.okx.com";
var C=[["MNQ","Nasdaq 100","MNQ","US100-USDT-SWAP"],["MES","S&P 500","MES","SPX-USDT-SWAP"],["YM","Dow Jones","YM",null],["RTY","Russell 2000","RTY",null]];
var LIVE={},TS=0,BUSY=false;

function hm(t){return new Date(t).toLocaleTimeString("fr-FR",{timeZone:"Europe/Paris",hour:"2-digit",minute:"2-digit"});}
function cls(v){return v==null?"":v>0?"up":v<0?"dn":"";}
function sg(v,d){return (v>=0?"+":"−")+nf(Math.abs(v),d);}
/* minutes avant l'ouverture US (9 h 30 New York) ; négatif = séance ouverte ; null = week-end / après 16 h */
function untilOpen(){var p={};new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",weekday:"short",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date()).forEach(function(x){p[x.type]=x.value;});
  if(p.weekday==="Sat"||p.weekday==="Sun")return null;var m=(+p.hour)*60+(+p.minute);if(m>=960)return null;return 570-m;}

function okx(){
  return Promise.all(C.filter(function(c){return c[3];}).map(function(c){
    return u.fetchJSON(OKX+"/api/v5/market/ticker?instId="+c[3],null,8000).then(function(j){var t=j&&j.data&&j.data[0];if(t&&+t.last>0)LIVE[c[0]]=+t.last;}).catch(function(){});}));
}
function refresh(){
  if(BUSY)return;BUSY=true;render();
  var done=0;function fin(){if(++done<2)return;BUSY=false;TS=Date.now();render();}
  okx().then(fin,fin);
  var url=CK.relay&&CK.relay("/futpx");
  if(!url){fin();return;}
  u.fetchJSON(url+"?t="+Date.now(),null,12000).then(function(j){if(j&&j.fut)FT.y=j;fin();}).catch(fin);
}

function row(c){
  var d=FT.fresh(c[0]),S=d&&d.S;
  if(!S||!(S.c>0))return '<tr><td><b>'+esc(c[1])+'</b> <span class="pre-k">'+c[2]+'</span></td><td colspan="3" class="pre-na">en attente du robot</td></tr>';
  var p=S.c,src="robot";
  if(c[3]&&LIVE[c[0]]>0&&d.basis!=null&&isFinite(d.basis)){var lv=LIVE[c[0]]+d.basis;if(Math.abs(lv/p-1)<.03){p=lv;src="direct";}}
  var ref=S.st>0?S.st:(S.pc>0?S.pc:null);
  function cell(base){if(!(base>0))return '<td class="mono">—</td>';var pts=p-base,pc=(p/base-1)*100;
    return '<td class="mono '+cls(pc)+'"><b>'+sg(pc,2)+' %</b><span class="pre-pts">'+sg(pts,2)+' pts</span></td>';}
  return '<tr><td><b>'+esc(c[1])+'</b> <span class="pre-k">'+c[2]+'</span></td>'+
    '<td class="mono pre-px">'+nf(p,2)+(src==="direct"?' <i class="pre-live" title="Prix en direct (perpétuel OKX + écart du robot)"></i>':'')+'</td>'+
    cell(ref)+cell(S.o)+'</tr>';
}

function render(){
  var host=u.$("preo");if(!host)return;
  var m=untilOpen(),st;
  if(m==null)st='<span class="pre-st">Séance US fermée</span>';
  else if(m>0)st='<span class="pre-st'+(m<=15?' warn':'')+'">Ouverture US 15 h 30 · dans '+(m>=60?Math.floor(m/60)+' h '+String(m%60).padStart(2,"0"):m+' min')+'</span>';
  else st='<span class="pre-st on">Séance US ouverte</span>';
  var y=FT.y&&FT.y.ts;
  var out='<div class="pre-hd">'+st+'<button type="button" class="pre-btn" data-prer'+(BUSY?' disabled':'')+'>'+(BUSY?'Lecture…':'↻ Rafraîchir')+'</button></div>'+
    '<table class="pre-t"><thead><tr><th>Contrat</th><th>Prix</th><th>vs règlement veille</th><th>depuis ouverture Globex (0 h)</th></tr></thead><tbody>'+
    C.map(row).join("")+'</tbody></table>'+
    '<div class="pre-ft">Robot : '+(y?hm(y):'—')+(TS?' · rafraîchi à '+hm(TS):'')+' · cours Yahoo ≈ 10 min de retard (MNQ/MES en direct via OKX quand c\'est possible)</div>'+
    '<p class="x-n">Règlement veille ≈ prix du contrat à 22 h (Paris), fixing CME de la veille : c\'est la référence officielle des variations et des limites (−7 %, −13 %, −20 % en séance US ; ±7 % la nuit). L\'ouverture Globex (minuit à Paris) montre le chemin parcouru pendant la nuit et la séance européenne. Rafraîchis vers 15 h 25.</p>';
  if(host._h!==out){host.innerHTML=out;host._h=out;}
}

CK.preo={boot:function(){
  var host=u.$("preo");if(!host)return;
  host.addEventListener("click",function(e){if(e.target.closest("[data-prer]"))refresh();});
  refresh();
  setInterval(function(){if(!document.hidden)refresh();},120000);
  setInterval(render,20000);
},render:render,refresh:refresh};
})();
