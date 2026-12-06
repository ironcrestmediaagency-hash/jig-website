/* First-touch source tracking: remembers how a visitor first found the site so bookings show it. */
(function(){try{
  var K='jig_src',q=new URLSearchParams(location.search),o=null;
  try{o=JSON.parse(localStorage.getItem(K)||'null')}catch(e){}
  var ref=document.referrer,ext=ref&&ref.indexOf(location.host)<0;
  var utm=['utm_source','utm_medium','utm_campaign'].map(function(k){return q.get(k)}).filter(Boolean).join(' / ');
  if(!o||utm){
    var host='';try{host=ext?new URL(ref).hostname.replace(/^www\./,''):''}catch(e){}
    o={via:utm||host||'direct',page:location.pathname,first:new Date().toISOString().slice(0,10)};
    localStorage.setItem(K,JSON.stringify(o));
  }
}catch(e){}})();
window.jigSource=function(){try{var o=JSON.parse(localStorage.getItem('jig_src')||'null');return o?(o.via+' → '+o.page+' ('+o.first+')'):'direct'}catch(e){return 'unknown'}};
