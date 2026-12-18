// 고래 집단 지표 조합 비교 백테스트 (v7.18 근거)
// 실행: 브라우저 콘솔(https://bitcoin-data.com 페이지)에서 붙여넣기 — bitcoin-data.com 3회 + Coin Metrics 1회 호출
// 가정: 그날 데이터로 낸 신호를 다음 날 종가에 체결, 수수료 0.1%/회, 1배, 펀딩비 없음
// 모드: A = 롱/숏, 관망이면 청산 · L = 롱만 · B = 반대 신호까지 보유
(async()=>{
const B=['age_6m_1y','age_1y_2y','age_2y_3y','age_3y_4y','age_4y_5y','age_5y_7y','age_7y_10y','age_10y'];
const g=p=>fetch('https://bitcoin-data.com/v1/'+p+'?startday=2021-10-01').then(r=>r.json());
const [a,b,h]=await Promise.all([g('coins-addr-10K-1K-BTC'),g('coins-addr-10K-BTC'),g('hodl-waves-supply')]);
const cm=(await (await fetch('https://community-api.coinmetrics.io/v4/timeseries/asset-metrics?assets=btc&metrics=FlowInExNtv,FlowOutExNtv,PriceUSD&frequency=1d&start_time=2021-10-01&page_size=3000')).json()).data;
const v=o=>+o[Object.keys(o).find(k=>k!=='d'&&k!=='unixTs')];
const add=(d,n)=>{const t=new Date(d+'T00:00:00Z');t.setUTCDate(t.getUTCDate()+n);return t.toISOString().slice(0,10);};
const bm=new Map(b.map(o=>[o.d,v(o)]));
const bal=a.filter(o=>bm.has(o.d)).map(o=>({d:o.d,v:v(o)+bm.get(o.d)}));
const lth=h.map(o=>({d:o.d,v:B.reduce((t,k)=>t+(+o[k]||0),0)}));
const net=cm.filter(o=>+o.FlowInExNtv>0||+o.FlowOutExNtv>0).map(o=>({d:o.time.slice(0,10),v:o.FlowInExNtv-o.FlowOutExNtv}));
const upto=(arr,d)=>{let i=-1;while(i+1<arr.length&&arr[i+1].d<=d)i++;return i;};
const chg=(arr,d,days)=>{const li=upto(arr,d);if(li<1)return null;const t=add(arr[li].d,-days);let base=null;for(let i=0;i<=li;i++)if(arr[i].d<=t)base=arr[i];return base?(arr[li].v-base.v)/base.v*100:null;};
const nsum=(arr,d,days)=>{const li=upto(arr,d);if(li<0)return null;const from=add(arr[li].d,-days);let s=0;for(let i=0;i<=li;i++)if(arr[i].d>from)s+=arr[i].v;return s;};
const S=cm.filter(o=>+o.PriceUSD>0).map(o=>({d:o.time.slice(0,10),p:+o.PriceUSD})).filter(s=>s.d>='2021-12-17'&&s.d<='2026-12-15')
  .map(s=>({...s,raw:{b30:chg(bal,s.d,30),l30:chg(lth,s.d,30),n7:nsum(net,s.d,7),n14:nsum(net,s.d,14),n30:nsum(net,s.d,30)}}));
const sc=(x,th)=>x==null?null:x>=th?1:x<=-th?-1:0,FEE=0.001;
const dirs=c=>S.map(s=>{const r=s.raw,ps=[];if(c.b)ps.push(sc(r.b30,0.5));if(c.n)ps.push(sc(-r['n'+c.nw],c.nt));if(c.l)ps.push(sc(r.l30,0.5));
  const hv=ps.filter(x=>x!=null);if(hv.length<c.min)return 0;const t=hv.reduce((x,y)=>x+y,0);return t>=c.k?1:t<=-c.k?-1:0;});
function run(D,mode,a,z){const ix=S.map((s,i)=>i).filter(i=>S[i].d>=a&&S[i].d<=z);let eq=1,pos=0,pk=1,mdd=0,n=0,rets=[];
  for(let j=1;j<ix.length;j++){const i=ix[j],r=S[i].p/S[i-1].p-1,d=D[i-1],want=mode==='A'?d:mode==='L'?(d===1?1:0):(d!==0?d:pos);
    const f=want!==pos?(pos?1-FEE:1)*(want?1-FEE:1):1,gr=(1+pos*r)*f;if(want!==pos&&want)n++;eq*=gr;rets.push(gr-1);pos=want;pk=Math.max(pk,eq);mdd=Math.min(mdd,eq/pk-1);}
  const m=rets.reduce((x,y)=>x+y,0)/rets.length,sd=Math.sqrt(rets.reduce((x,y)=>x+(y-m)**2,0)/rets.length);
  return{ret:Math.round((eq-1)*100),mdd:Math.round(mdd*100),sh:+(m/sd*Math.sqrt(365)).toFixed(2),n};}
const W={w3:['2023-12-17','2026-12-15'],w4:['2023-01-17','2026-12-15'],w5:['2021-12-17','2026-12-15']},out=[];
for(const set of ['b','n','l','bn','bl','nl','bnl'])for(const nw of (set.includes('n')?[7,14,30]:[7]))for(const nt of (set.includes('n')?[5000,10000,20000]:[10000]))
  for(const k of (set.length===1?[1]:set.length===2?[1,2]:[1,2,3])){const c={b:set.includes('b'),n:set.includes('n'),l:set.includes('l'),nw,nt,k,min:set.length===3?2:1},D=dirs(c);
    for(const m of ['A','L','B']){const o={c:set+(c.n?`/n${nw}/${nt/1000}k`:'')+`/k${k}`,m};for(const w in W)o[w]=run(D,m,...W[w]);out.push(o);}}
console.table(out.map(o=>({c:o.c,m:o.m,w3:o.w3.ret,w3mdd:o.w3.mdd,w3sh:o.w3.sh,w4:o.w4.ret,w4sh:o.w4.sh,w5:o.w5.ret,n4:o.w4.n})));
return out;})();
