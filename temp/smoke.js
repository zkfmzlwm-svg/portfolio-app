// 논리 회귀 테스트 (DOM 스텁과 함께 app.js 실행)
const fs=require('fs'),vm=require('vm'),path=require('path');
const html=fs.readFileSync(path.join(__dirname,'../app/src/main/assets/index.html'),'utf8');
const code=html.match(/<script>([\s\S]*?)<\/script>/)[1];
const el=()=>({style:{},innerHTML:'',textContent:'',value:'',setAttribute(){},getAttribute(){return null;},addEventListener(){},focus(){},select(){},querySelector(){return el();}});
const sandbox={
  console,
  window:{},
  localStorage:{_d:{},getItem(k){return this._d[k]??null;},setItem(k,v){this._d[k]=v;}},
  document:{getElementById:()=>el(),addEventListener(){},querySelector:()=>el(),querySelectorAll:()=>[]},
  alert:(m)=>console.log('[alert]',m),
  setTimeout:(f)=>0,clearTimeout(){},Date,Math,JSON,isNaN,parseFloat,parseInt,Object,Array,Set,Map,String,Number,RegExp,Error,
};
sandbox.window.NativeStorage=undefined;
vm.createContext(sandbox);
vm.runInContext(code,sandbox);
const G=k=>vm.runInContext(k,sandbox);
const run=(expr)=>vm.runInContext(expr,sandbox);

let pass=0,fail=0;
const ok=(cond,msg)=>{if(cond){pass++;}else{fail++;console.log('✗ FAIL:',msg);}};

// 1. 초기 로드/마이그레이션
const ver=run('portfolio.ver');ok(ver==='6.1','버전 6.1, got '+ver);
ok(Array.isArray(run('portfolio.txns')),'txns 배열');

// 2. 홈 계산
const c=run('calc()');
ok(c.total>0,'총자산 계산: '+c.total);
ok(Math.abs(c.kr+c.us+c.bonds+c.gold+c.crypto-c.total)<1,'자산 합=총계');

// 3. 리밸런싱
const rows=run('rebalRows()');
ok(rows.length===5,'rebalRows 5');
const plan=run('newMoneyPlan(200*10000)');
ok(plan.allocs.length===run('rebalRows().filter(r=>r.w>0).length'),'alloc = 목표>0 자산군 수');
const sumAlloc=plan.allocs.reduce((s,a)=>s+a.amt,0);
ok(Math.abs(sumAlloc-2000000)<2,`월 200만 전량 배분 (${sumAlloc})`);
ok(plan.months>0,'달성 개월수: '+plan.months);
ok(plan.Xstar>=c.total,'Xstar>=현재총액');

// v5.5: 목표비중 금 25·코인 15, 월 투자금 기본 250만원
{const ft=run('FIXED_TARGETS');ok(ft.kr===20&&ft.us===35&&ft.bonds===5&&ft.gold===25&&ft.crypto===15,'기본 고정비중 20/35/5/25/15');
 const gm=run('GOALMAX_TARGETS');ok(gm.kr===30&&gm.us===20&&gm.bonds===5&&gm.gold===25&&gm.crypto===20,'10억 확률형 30/20/5/25/20');
 const st=run('STABLE_TARGETS');ok(st.kr===20&&st.us===30&&st.bonds===10&&st.gold===25&&st.crypto===15,'안정형 20/30/10/25/15');
 ok(JSON.stringify(run('INIT.targets'))===JSON.stringify(ft),'신규 설치 목표비중 = 고정비중');
 ok(run('monthly')===250,'월 투자금 기본 250만원, got '+run('monthly'));
 // v6.1.2: 슬라이더로 바꾼 월 투자금은 저장되어 재실행 후에도 유지
 run('setMonthly("370")');
 ok(run('monthly')===370&&run('portfolio.monthly')===370,'setMonthly 반영');
 ok(JSON.parse(sandbox.localStorage._d.porto).monthly===370,'월 투자금 localStorage 저장');
 {const sb2=Object.assign({},sandbox,{localStorage:{_d:{porto:sandbox.localStorage._d.porto},getItem(k){return this._d[k]??null;},setItem(k,v){this._d[k]=v;}},window:{}});
  vm.createContext(sb2);vm.runInContext(code,sb2);
  ok(vm.runInContext('monthly',sb2)===370,'재실행 시 저장된 월 투자금 복원, got '+vm.runInContext('monthly',sb2));}
 run('setMonthly(9999)');ok(run('monthly')===370,'범위 밖 값 무시');
 run('portfolio.monthly=undefined');ok(run('savedMonthly()')===250,'저장값 없으면 250');
 run('setMonthly(250)');
 const old=run(`migratePortfolio({ver:'5.4',targets:{kr:20,us:30,bonds:10,gold:30,crypto:10},holdings:{kr_stocks:[],kr_etfs:[],us:[],bonds:[],gold:[],crypto:[],watchlist:[]},txns:[]})`);
 ok(old.targets.kr===20&&old.targets.us===35&&old.targets.crypto===15&&old.ver==='6.1'&&old.goalTargetsV1&&old.goalTargetsV2,'v5.4 저장 목표비중 → 기본 비중으로 교체');
 const kept=run(`migratePortfolio({ver:'5.5',goalTargetsV1:true,targets:{kr:20,us:30,bonds:10,gold:20,crypto:20},holdings:{kr_stocks:[],kr_etfs:[],us:[],bonds:[],gold:[],crypto:[],watchlist:[]},txns:[]})`);
 ok(kept.targets.gold===20&&kept.targets.crypto===20,'v6.4 전환 후 사용자가 바꾼 목표비중은 유지');
 const v63=run(`migratePortfolio({ver:'6.1',fixedTargetsV1:true,targets:{kr:20,us:30,bonds:10,gold:25,crypto:15},holdings:{kr_stocks:[],kr_etfs:[],us:[],bonds:[],gold:[],crypto:[],watchlist:[]},txns:[]})`);
 ok(v63.targets.kr===20&&v63.targets.us===35&&v63.goal&&v63.goal.amt===10,'v6.3 사용자 → 기본 비중 1회 교체 + 목표 기본값 10억');
 const v65=run(`migratePortfolio({ver:'6.1',fixedTargetsV1:true,goalTargetsV1:true,targets:{kr:30,us:20,bonds:5,gold:25,crypto:20},holdings:{kr_stocks:[],kr_etfs:[],us:[],bonds:[],gold:[],crypto:[],watchlist:[]},txns:[]})`);
 ok(v65.targets.kr===20&&v65.targets.us===35&&v65.targets.crypto===15&&v65.goalTargetsV2,'v6.5 기본값(30/20/5/25/20) 사용자 → 20/35/5/25/15로 1회 교체');
 const v65m=run(`migratePortfolio({ver:'6.1',fixedTargetsV1:true,goalTargetsV1:true,targets:{kr:25,us:25,bonds:5,gold:25,crypto:20},holdings:{kr_stocks:[],kr_etfs:[],us:[],bonds:[],gold:[],crypto:[],watchlist:[]},txns:[]})`);
 ok(v65m.targets.kr===25&&v65m.targets.us===25,'v6.5에서 직접 바꾼 비중은 유지');
 ok(run(`migratePortfolio(${JSON.stringify(v65m)}).targets.kr`)===25,'재실행 시 다시 바뀌지 않음');}
// 고정 목표비중 합계 100 + 초기 로드 시 적용
{const p=run('FIXED_TARGETS');const s=p.kr+p.us+p.bonds+p.gold+p.crypto;ok(s===100,'고정비중 합=100 ('+s+')');
 ok(run('portfolio.fixedTargetsV1')===true,'고정비중 1회 전환 플래그');}

// 4. 거래 반영
run("portfolio.txns=[]");
const before=run("portfolio.holdings.kr_stocks.find(h=>h.id==='s4').qty");
run("applyTrade(portfolio.holdings.kr_stocks.find(h=>h.id==='s4'),'kr','buy',1,260000,0,'2026-09-01')");
const after=run("portfolio.holdings.kr_stocks.find(h=>h.id==='s4').qty");
ok(Math.abs(after-(before+1))<1e-9,'매수 수량 증가 '+before+'→'+after);
ok(run('portfolio.txns.length')===1,'매수 거래 1건 기록');
const avgAfter=run("portfolio.holdings.kr_stocks.find(h=>h.id==='s4').avg");
ok(avgAfter>0,'평단 재계산: '+avgAfter);

// 달러 매도 실현손익
run("const u=portfolio.holdings.us.find(h=>h.ticker==='SPY');applyTrade(u,'us','sell',0.5,800,0,'2026-09-02')");
const tx=run('portfolio.txns.find(t=>t.side==="sell")');
ok(!!tx,'매도 기록');
ok(tx.ccy==='USD','매도 통화 USD');
ok(Math.abs(tx.realizedKRW-(800-tx.price+800)*0)>0||tx.realizedKRW>0,'실현손익 KRW 환산: '+tx.realizedKRW);
const rp=run('realizedPnl()');
ok(rp===tx.realizedKRW,'실현손익 합계 일치');

// 전량 매도 시 closed 플래그
const res=run("(function(){const h=portfolio.holdings.gold.find(x=>x.id==='g4');const r=applyTrade(h,'gold','sell',h.qty,h.cur,0,'2026-09-03');return r.closed;})()");
ok(res===true,'전량 매도 closed=true');

// 5. 텍스트 파서
const sample=[
  '삼천당제약 13 170400 453000',
  '소수 0.436057 170400 460000',
  'TIGER KRX금현물 328 13550 13957',
  '비트코인 0.07898433 89952000 122291612',
  'MANA 3367 95.2 2237',
  'JOBY 51 7.15 10.04',
  'BND 8 100468 101078',
  '1Q 은액티브 77 8975 9615',
].join('\n');
sandbox.pendingText=sample;
const d=run('parseSnapshotText(pendingText)');
console.log('파싱 rows:');d.rows.forEach(r=>console.log('  ',r.action,r.cat,r.name,'q=',r.qty,'cur=',r.cur,'avg=',r.avg,'code=',r.code||''));
ok(d.rows.length===7,'소수분 머지 후 7종목 ('+d.rows.length+')');
const s2=d.rows.find(r=>r.name==='삼천당제약');
ok(s2&&Math.abs(s2.qty-13.436057)<1e-6,'소수분 합산 수량 13.436057, got '+(s2&&s2.qty));
ok(s2&&s2.cur===170400&&s2.avg===453000,'삼천당 현재가/평단 추정');
const btc=d.rows.find(r=>r.cat==='crypto'&&/BTC|비트코인/.test(r.name));
ok(!!btc,'코인(비트코인) 인식');
const joby=d.rows.find(r=>r.name==='JOBY');
ok(joby&&joby.cat==='us'&&joby.cur===7.15,'해외주식 JOBY: '+(joby&&JSON.stringify({cat:joby.cat,cur:joby.cur,avg:joby.avg})));
const bnd=d.rows.find(r=>r.name==='BND');
ok(bnd&&bnd.cat==='bonds'&&bnd.cur===100468,'채권 BND: '+(bnd&&bnd.cur));
const silver=d.rows.find(r=>r.name&&r.name.includes('은액티브'));
ok(!!silver,"'1Q 은액티브' 숫자 시작 종목명 인식");
// missing 감지: 본문에 국내가 나왔으니 안 나온 국내 종목이 missing
ok(d.missing.some(m=>m.entry.cat==='kr'),'누락 국내종목 감지 ('+d.missing.length+')');

// 6. 신호 (v7.7: 듀얼 스위칭만 — 고정 목표 비중 카드·데이터 검증형 프리셋 삭제)
const sig=run('overallSignal()');
console.log('현재 신호:',sig.label,sig.s);
ok(sig.s==='dual','듀얼 스위칭 신호');
ok(run("typeof fixedTargetCard==='undefined'&&typeof setStylePreset==='undefined'&&typeof regimeKey==='undefined'"),'v7.7 고정 비중 카드·프리셋 함수 삭제');
ok(!run('switchingScreen()').includes('고정 목표 비중')&&!run('switchingScreen()').includes('데이터 검증형'),'v7.7 스위칭 탭에서 삭제');

// 7. 워치리스트 자체 알고리즘 (목표가 상승여력 + PER 저평가도 스코어링, 자동 제외/정렬)
run(`portfolio.holdings.watchlist=[
  {id:'wa',name:'매력종목',cur:100000,targetPrice:150000,eps:10000,indPer:8},
  {id:'wb',name:'제외대상',cur:200000,targetPrice:100000,eps:2000,indPer:5},
  {id:'wc',name:'고정종목',cur:200000,targetPrice:100000,eps:2000,indPer:5,pinned:true},
  {id:'wd',name:'데이터없음'},
]`);
ok(run("watchlistScore(portfolio.holdings.watchlist.find(h=>h.id==='wd'))")===null,'점수 산출 불가 시 null');
const scoreA=run("watchlistScore(portfolio.holdings.watchlist.find(h=>h.id==='wa'))");
const scoreB=run("watchlistScore(portfolio.holdings.watchlist.find(h=>h.id==='wb'))");
ok(scoreA>0,'상승여력·저평가 종목 점수>0: '+scoreA);
ok(scoreB<0,'목표가 초과·고평가 종목 점수<0: '+scoreB);
const removed=run('runWatchlistAlgorithm()');
const namesAfter=run("portfolio.holdings.watchlist.map(h=>h.name)");
ok(removed.includes('제외대상'),'점수 낮은 미고정 종목 자동 제외: '+removed);
ok(!namesAfter.includes('제외대상'),'제외된 종목이 실제 배열에서도 빠짐');
ok(namesAfter.includes('고정종목'),'📌 고정 종목은 점수 낮아도 유지');
ok(namesAfter[0]==='매력종목','점수 높은 순 정렬 (1위=매력종목), got '+namesAfter[0]);

// 7b. v5.1 마이그레이션: 기존 사용자 워치리스트에 해외 시드 종목 비파괴적으로 병합
const migratedOnce=run(`migratePortfolio({ver:'5.0',holdings:{kr_stocks:[],kr_etfs:[],us:[],bonds:[],gold:[],crypto:[],
  watchlist:[{id:'old1',name:'내가 추가한 종목',code:'999999'}]},txns:[],targets:{},switching:{}})`);
ok(migratedOnce.ver==='6.1','마이그레이션 후 ver 6.1, got '+migratedOnce.ver);
ok(migratedOnce.holdings.watchlist.some(h=>h.name==='내가 추가한 종목'),'기존 워치리스트 항목 보존');
ok(migratedOnce.holdings.watchlist.filter(h=>h.ticker==='NVDA').length===1,'해외 시드(NVDA) 1건 병합');
const seed=run('OVERSEAS_WATCHLIST_SEED');
ok(seed.every(s=>migratedOnce.holdings.watchlist.some(h=>h.ticker===s.ticker)),'해외 시드 전종목 병합');
// 이미 같은 티커로 추가해둔 경우 중복 삽입하지 않음
const migratedDup=run(`migratePortfolio({ver:'5.0',holdings:{kr_stocks:[],kr_etfs:[],us:[],bonds:[],gold:[],crypto:[],
  watchlist:[{id:'mine',name:'내가 산 애플',ticker:'AAPL',usd:true}]},txns:[],targets:{},switching:{}})`);
ok(migratedDup.holdings.watchlist.filter(h=>h.ticker==='AAPL').length===1,'이미 있는 티커는 중복 추가 안 함');
ok(migratedDup.holdings.watchlist.find(h=>h.ticker==='AAPL').name==='내가 산 애플','기존 항목 내용 그대로 유지(덮어쓰지 않음)');
// 멱등성: 이미 5.1인 포트폴리오를 다시 돌려도 추가 안 됨
sandbox.pendingPortfolio=migratedOnce;
const already=run('migratePortfolio(JSON.parse(JSON.stringify(pendingPortfolio)))');
ok(already.holdings.watchlist.length===migratedOnce.holdings.watchlist.length,'ver 5.1 재마이그레이션은 멱등 (중복 추가 없음)');

// 7c. 장기보유(keep) 종목: 총자산엔 포함, 리밸런싱·스위칭 스타일 계산에서는 제외
{
  run("portfolio=JSON.parse(JSON.stringify(INIT));portfolio.fixedTargetsV1=true;portfolio.targets=Object.assign({},STABLE_TARGETS)");
  const full=run('calc()'),rb0=run('calc(true)');
  ok(Math.abs(full.total-rb0.total)<1,'keep 없으면 리밸런싱 기준=총자산');
  const s4v=run("(h=>h.qty*h.cur)(portfolio.holdings.kr_stocks.find(h=>h.id==='s4'))");
  const spyv=run("(h=>h.qty*h.cur*portfolio.exRate)(portfolio.holdings.us.find(h=>h.id==='ue1'))");
  run("toggleKeep('s4');toggleKeep('ue1')");
  ok(run("portfolio.holdings.kr_stocks.find(h=>h.id==='s4').keep")===true,'toggleKeep → keep=true');
  const full2=run('calc()'),rb=run('calc(true)');
  ok(Math.abs(full2.total-full.total)<1,'총자산은 keep 지정과 무관: '+full2.total);
  ok(Math.abs(rb.kr-(full.kr-s4v))<1,'리밸런싱 기준 국내에서 삼성전자 제외');
  ok(Math.abs(rb.us-(full.us-spyv))<1,'리밸런싱 기준 해외에서 SPY 제외');
  ok(Math.abs(rb.total-(full.total-s4v-spyv))<1,'리밸런싱 기준 총액 = 총자산 − 장기보유');
  const rrows=run('rebalRows()');
  ok(Math.abs(rrows.reduce((s,r)=>s+r.ev,0)-rb.total)<1,'rebalRows 합 = 리밸런싱 기준 총액');
  ok(Math.abs(rrows.reduce((s,r)=>s+r.tval,0)-rb.total)<1,'목표금액 합 = 리밸런싱 기준 총액(장기보유 미포함)');
  const kp=run('newMoneyPlan(200*10000)');
  ok(Math.abs(kp.allocs.reduce((s,a)=>s+a.amt,0)-2000000)<2,'keep 지정 후에도 월 적립 전량 배분');
  ok(kp.Xstar>=rb.total&&kp.Xstar<full.total+kp.totalNeed,'Xstar는 리밸런싱 기준');
  const sb=run('styleBuckets()');
  ok(!sb.kr.some(r=>r.h.id==='s4'),'스위칭 스타일 국내 버킷에서 삼성전자 제외');
  ok(!sb.us.some(r=>r.h.id==='ue1'),'스위칭 스타일 해외 버킷에서 SPY 제외');
  const ks=run('keptSummary()');
  ok(ks.n===2&&Math.abs(ks.total-s4v-spyv)<1,'keptSummary 2종목·금액 일치');
  // 스냅샷 붙여넣기(기존 종목 갱신)는 같은 객체를 수정하므로 keep 유지
  ok(run("JSON.parse(JSON.stringify(portfolio)).holdings.kr_stocks.find(h=>h.id==='s4').keep")===true,'백업 JSON에 keep 보존');
  run("toggleKeep('s4')");
  ok(run("'keep' in portfolio.holdings.kr_stocks.find(h=>h.id==='s4')")===false,'재토글 → keep 필드 제거');
  run("toggleKeep('w1')");
  ok(!run("portfolio.holdings.watchlist.find(h=>h.id==='w1').keep"),'워치리스트는 keep 지정 불가');
  // 국내 전 종목 장기보유 시 스타일 카드 안내 렌더
  run("[...portfolio.holdings.kr_stocks,...portfolio.holdings.kr_etfs].forEach(h=>h.keep=true)");
  ok(run('styleBuckets().kr.length')===0,'국내 전 종목 keep → 스타일 버킷 비어 있음');
  ok(run('styleTiltCard()').includes('전 종목 🔒 장기보유'),'전 종목 keep 안내 표시');
  run("tab='home';render();tab='rebal';render();tab='switching';render();tab='holdings';catH='kr';render();showKeepModal();closeModal()");pass++;
}

// 7d. 수시 리밸런싱 — 한 자산군이라도 목표 비중과 7%p 이상 괴리 시 알림 (v7.0), 주식 종목 상한 트림 (v5.3)
{
  run("portfolio=JSON.parse(JSON.stringify(INIT));portfolio.fixedTargetsV1=true;delete portfolio.lastRebal");
  ok(run('REBAL_BAND')===7,'수시 기준 7%p');
  ok(run("typeof rebalSchedule")==='undefined'&&run("typeof REBAL_MONTHS")==='undefined','정기(6·12월) 일정 없음');
  run("markRebalDone()");
  ok(/^\d{4}-\d{2}-\d{2}$/.test(run('portfolio.lastRebal')),'완료 기록 날짜 저장: '+run('portfolio.lastRebal'));
  ok(run("migratePortfolio(JSON.parse(JSON.stringify(portfolio))).lastRebal")===run('portfolio.lastRebal'),'마이그레이션·백업 후 완료 기록 유지');
  ok(run("rebalStatus().last")===run('portfolio.lastRebal'),'상태에 마지막 기록');
  run("delete portfolio.lastRebal");

  run("portfolio.targets=Object.assign({},STABLE_TARGETS)");   // 아래 수시·트림 검증은 안정형(20/30/10/25/15) 기준 수치
  // INIT(국내 42.9·해외 12.8·채권 7.0·금 15.0·코인 22.4 vs 20/30/10/25/15) → 국내 +22.9·해외 −17.2·금 −10.0·코인 +7.4%p 초과, 채권 −3.0%p 미달
  const br=run("bandBreaches().map(r=>r.k)");
  ok(br.length===4&&!br.includes('bonds')&&br[0]==='kr','7%p 이상 4개(채권 제외, 큰 순): '+br.join(','));
  const mk=(cur,w)=>`bandBreaches([{k:'x',name:'x',ev:1,tval:1,w:${w},cur:${cur}}]).length`;
  ok(run(mk(27,0.2))===1&&run(mk(13,0.2))===1,'목표 20% → 27%·13%(정확히 7%p) 알림');
  ok(run(mk(26.9,0.2))===0&&run(mk(13.1,0.2))===0,'6.9%p는 알림 없음');
  ok(run(mk(6.96,0))===1&&run(mk(6.94,0))===0,'목표 0% 자산군도 7%p(표시 반올림 기준)');
  ok(run("rebalStatus().level")==='due','초과 → 상태 due');
  ok(run("homeRebalBanner()").includes('리밸런싱 필요')&&run("homeRebalBanner()").includes('국내주식 <span class=\"mono\">+22.9%p</span>'),'홈 배너에 괴리 자산군·%p 표시');
  run("portfolio.targets={kr:42.9,us:12.8,bonds:7,gold:15,crypto:22.3}");
  ok(run("bandBreaches().length")===0&&run("rebalStatus().level")==='ok'&&run("homeRebalBanner()")==='','목표=현재면 알림 없음');
  ok(run("rebalAlertCard()").includes('리밸런싱 대기')&&run("rebalAlertCard()").includes('최대 괴리'),'정상 상태 카드: 대기 + 최대 괴리');
  run("portfolio.targets=Object.assign({},STABLE_TARGETS)");
  ok(run("bandBreaches(rebalRows().map(r=>Object.assign({},r,{ev:0})))").length===0,'자산 0이면 밴드 경보 없음');

  // 상한 트림 — 국내(목표 초과 버킷): 10종목 상한 20%, B'=목표 금액, 상한 종목 ≤20%, 합계 = 자산군 매도액
  const rr=run("rebalRows()"),krR=rr.find(r=>r.k==='kr');
  const kp=run("trimPlan('kr')");
  ok(kp.n===10&&Math.abs(kp.cap-0.2)<1e-12,'국내 10종목 상한 20%');
  ok(kp.over&&Math.abs(kp.Bp-krR.tval)<1,'국내 목표 초과 → 목표 금액 기준');
  const dsum=kp.items.reduce((s,i)=>s+i.delta,0);
  ok(Math.abs(dsum+krR.diff)<1,`종목 매도 합계=자산군 매도액 (${Math.round(-dsum)} vs ${Math.round(krR.diff)})`);
  ok(kp.items.every(i=>i.t<=kp.cap*kp.Bp+1e-6),'트림 후 모든 종목 ≤ 상한');
  const stp=kp.items.find(i=>i.id==='s1');
  ok(stp.capped&&Math.abs(stp.wt-20)<1e-6,'에스티팜 상한 20%로 트림: '+stp.wt);
  ok(kp.items[0].id==='s1','최대 매도 종목 = 에스티팜');
  const unc=kp.items.filter(i=>!i.capped&&i.ev>0),ratio=unc.map(i=>i.t/i.ev);
  ok(Math.max(...ratio)-Math.min(...ratio)<1e-9,'상한 미만 종목은 같은 비율로 축소(현재 비중 유지)');
  ok(kp.items.every(i=>i.delta<=1e-6),'목표 초과 버킷은 매수 없음');
  // 해외(목표 미달 버킷): 8종목 상한 25%, SPY 30.8%는 지수 태그로 제외 → 매매 없음
  const up=run("trimPlan('us')");
  ok(up.n===8&&!up.over&&Math.abs(up.Bp-up.B)<1,'해외 목표 미달 → 현재 버킷 기준');
  ok(up.items.find(i=>i.id==='ue1').exempt,'SPY 지수 태그 → 상한 제외');
  ok(up.items.every(i=>Math.abs(i.delta)<1),'해외 상한 초과 종목 없음 → 매매 0');
  // 목표 미달 버킷에서 상한 초과 종목: 초과분 매도 → 나머지에 현재 비중대로 재배분(합계 0)
  run("portfolio.holdings.us.find(h=>h.id==='u2').qty=30");   // CAH 대폭 확대
  const up2=run("trimPlan('us')"),cah=up2.items.find(i=>i.id==='u2');
  ok(cah.capped&&cah.delta<0&&Math.abs(cah.wt-25)<1e-6,'CAH 상한 25%로 트림');
  ok(Math.abs(up2.items.reduce((s,i)=>s+i.delta,0))<1,'미달 버킷 트림은 버킷 내 재배분(합계 0)');
  ok(up2.items.filter(i=>!i.capped).every(i=>i.delta>=-1e-6),'나머지 종목은 매수만');
  ok(up2.trimSum>0&&Math.abs(up2.trimSum+cah.delta)<1,'트림 합계 = CAH 매도액');
  // 목표를 살짝 넘은 버킷 + 상한 크게 넘은 종목: 트림 매도 일부는 자산군 매도, 나머지는 다른 종목 재매수
  run("portfolio=JSON.parse(JSON.stringify(INIT));portfolio.fixedTargetsV1=true;portfolio.targets={kr:41,us:12.8,bonds:7,gold:15,crypto:24.2}");
  const sl=run("trimPlan('kr')"),slR=run("rebalRows()").find(r=>r.k==='kr');
  ok(sl.over&&Math.abs(sl.items.reduce((s,i)=>s+i.delta,0)+slR.diff)<1,'소폭 초과 버킷도 종목 합계=자산군 매도액');
  ok(sl.items.some(i=>!i.capped&&i.delta>0)&&run("trimCard('kr','국내')").includes('다른 종목에 현재 비중대로 다시 삽니다'),'트림액>자산군 매도액이면 나머지 재매수 안내');
  run("portfolio=JSON.parse(JSON.stringify(INIT));portfolio.fixedTargetsV1=true;portfolio.targets=Object.assign({},STABLE_TARGETS)");
  ok(run("trimCard('kr','국내')").includes('나머지 종목은 현재 비중대로 매도합니다'),'대폭 초과 버킷은 나머지 비중대로 매도 안내');
  // 장기보유 종목은 트림 대상·N에서 제외
  run("portfolio=JSON.parse(JSON.stringify(INIT));portfolio.fixedTargetsV1=true;portfolio.targets=Object.assign({},STABLE_TARGETS);toggleKeep('s1')");
  const kk=run("trimPlan('kr')");
  ok(kk.n===9&&!kk.items.some(i=>i.id==='s1'),'에스티팜 🔒 → 트림 대상·N 제외 (N='+kk.n+')');
  // 종목 3개 미만 → 미적용
  run("portfolio.holdings.us=portfolio.holdings.us.slice(0,2)");
  ok(run("trimPlan('us').skip")===true,'해외 2종목 → 상한 트림 미적용');
  run("portfolio.holdings.us=[]");
  ok(run("trimCard('us','해외')")==='','해외 버킷 비면 카드 생략');
  run("tab='home';render();tab='rebal';render()");pass++;
  ok(run("rebalScreen()").includes('주식 종목 상한 트림')&&run("rebalScreen()").includes('✂ 에스티팜')===false,'리밸런싱 화면 렌더(에스티팜 🔒이면 트림 표에 없음)');
  run("portfolio=JSON.parse(JSON.stringify(INIT));portfolio.fixedTargetsV1=true;portfolio.targets=Object.assign({},STABLE_TARGETS)");
  const scr=run("rebalScreen()");
  ok(scr.includes('✂ 에스티팜')&&scr.includes('리밸런싱 필요 — 괴리 7%p 이상')&&scr.includes('괴리 7%p 이상 시 수시')&&!scr.includes('반기')&&!scr.includes('6·12월'),'리밸런싱 화면: 수시 7%p 알림 + 에스티팜 트림 표시, 정기 문구 없음');
  ok(!scr.includes('메인 전략')&&!scr.includes('analysis/rebal_cycle/timing.py'),'알림 카드 설명 문구 없음');
  ok(!scr.includes('10억 확률형</button>')&&!scr.includes('안정형</button>')&&!scr.includes('합계 '),'목표 비중 설정: 입력 + 저장 버튼만');
  // 완료 기록해도 괴리가 남아 있으면 알림 유지(수시는 현재 비중으로만 판단)
  run("portfolio.lastRebal=localYmd(new Date())");
  ok(run("homeRebalBanner()").includes('리밸런싱 필요'),'완료 기록과 무관하게 괴리 기준으로 알림');
  run("delete portfolio.lastRebal");
}

// v6.2: 종목 카드 = 손익금액·손익% + 보유수량/평균단가/현재가/평가금액, 다크/라이트 테마
{run("portfolio=JSON.parse(JSON.stringify(INIT));catH='kr'");
 const hs=run('holdingsScreen()');
 ok(hs.includes('보유수량')&&hs.includes('평균단가')&&hs.includes('현재가')&&hs.includes('평가금액')&&!/>손익</.test(hs)&&!hs.includes('× '),'종목 카드 4칸: 보유수량·평균단가·현재가·평가금액');
 const h=run("portfolio.holdings.kr_stocks.find(x=>x.qty>0&&x.cur!==x.avg)"),pnl=Math.round(h.qty*h.cur-h.qty*h.avg);
 ok(hs.includes(`color:${pnl>0?'#22D07A':'#FF4D67'}">${pnl>0?'+':''}${run('won')(pnl)}<`),'오른쪽 손익금액(이익 초록/손해 빨강): '+h.name+' '+pnl);
 ok(run("pnlBox(-1234.4,-1.5)").includes('color:#FF4D67">-1,234<')&&run("pnlBox(500,2)").includes('color:#22D07A">+500<'),'pnlBox 색·부호');
 ok(run("fmtQty(5,'주')")==='5주'&&run("fmtQty(0.05898512)")==='0.05898512'&&run("fmtQty(1920.043087)")==='1920.0431'&&run("fmtQty(1234)")==='1,234','수량 표기');
 run("setTheme('light')");
 ok(run('uiTheme')==='light'&&run('T.bg')==='#EEF1F6'&&run('T.card')==='#FFFFFF'&&sandbox.localStorage._d.ui_theme==='light','라이트 테마 적용·저장');
 ok(run('settingsScreen()').includes("setTheme('light')")&&run('settingsScreen()').includes('라이트 모드'),'설정 탭 테마 선택');
 ok(run('btn("x","f()",T.bg3)').includes('color:'+run('T.text')),'중립 배경 버튼 글자색 = 본문색');
 run("setTheme('dark')");ok(run('T.bg')==='#04080F'&&run('T.green')==='#22D07A','다크 복귀');
 run("applyTheme('bogus')");ok(run('uiTheme')==='dark','알 수 없는 테마 → 다크');}

// 8. 렌더 스모크 (예외 없이 모든 탭/모달 렌더)
run("portfolio=migratePortfolio(JSON.parse(localStorage.getItem('porto'))||JSON.parse(JSON.stringify(INIT)))");
// 주의: 위에서 직렬화된 포트폴리오 사용
for(const t of['home','holdings','switching','rebal','analysis','daytrade','settings']){
  run("tab='"+t+"';render();");pass++;
}
run("catH='us';render();catH='alts';render();catH='watch';render();catH='bonds';render();");
run("showLedger()");pass++;
run("showTradeModal('kr','s4','buy')");pass++;
run("showTradeModal('crypto','c1','sell')");pass++;
run("closeModal()");
run("showBackup()");pass++;
run('portfolio.switching=JSON.parse(JSON.stringify(INIT.switching))');
// v7.6: 듀얼 스위칭(기본) — 경기(소매판매+ISM 동시) → 국내 수출/내수, 금리 → 해외 가치/성장, 엇갈리면 직전 유지
{const t=id=>JSON.stringify(run(`styleTarget(findStyleAxis('${id}'))`));
 ok(JSON.stringify(run("STYLE_TARGETS.kr.map(a=>a.id)"))==='["kr.exp"]','v7.6 국내 축 1개(수출/내수)');
 ok(JSON.stringify(run("STYLE_TARGETS.us.map(a=>a.id)"))==='["us.val"]','v7.6 해외 축 1개(가치/성장)');
 ok(t('kr.exp')==='{"up":75,"down":30,"none":50}','v7.6 kr.exp 75/30');
 ok(t('us.val')==='{"up":65,"down":30,"none":50}','v7.6 us.val 65/30');
 // 초기 데이터: 소매판매 7→10월 3개월 연속↑, ISM MA3 9·10월 2회 연속↑ → 수출, 10년물 10월 5.13 vs 7월 4.60 → 가치
 ok(run('retailState().s')==='up'&&run('ismState().s')==='up'&&run('econState().s')==='up','v7.6 초기 경기 신호 수출 '+run('JSON.stringify(econState())'));
 ok(run('rateState().s')==='up'&&Math.abs(run('rateState().chg')-0.53)<1e-9,'v7.6 초기 금리 신호 가치 +0.53');
 const bak=run("JSON.stringify(portfolio.switching)");
 // 소매판매만 3개월 연속 하락 → ISM은 여전히 ↑ → 엇갈림 → 수출 유지
 run("portfolio.switching.retail.push({ym:'2026-11',val:6.0},{ym:'2026-12',val:5.5},{ym:'2027-01',val:5.0})");
 ok(run('retailState().s')==='down','v7.6 소매판매 3개월 연속 하락');
 ok(run('econState().s')==='up','v7.6 ISM과 엇갈리면 수출 유지');
 // ISM도 하락 추세 → 둘 다 ↓ → 내수
 run("portfolio.switching.ism.push({ym:'2026-11',val:70},{ym:'2026-12',val:65},{ym:'2027-01',val:60},{ym:'2027-02',val:55})");
 ok(run('ismState().s')==='down'&&run('econState().s')==='down','v7.6 둘 다 ↓ → 내수 '+run('JSON.stringify(econState())'));
 run("portfolio.switching.rate.push({ym:'2026-11',val:4.9},{ym:'2026-12',val:4.7},{ym:'2027-01',val:4.5})");
 ok(run('rateState().s')==='down','v7.6 10년물 ↓ → 성장');
 // v7.8 신호 확인(#2): 경기 ↓ 전환은 1개월째 → 확인 대기, 목표는 직전 확정(수출) 유지
 ok(run('econState().cf.pending')&&run('econState().cf.c')==='up'&&run('econState().cf.held')===1,'v7.8 경기 ↓ 1개월 → 확인 대기 '+run('JSON.stringify(econState().cf)'));
 ok(run("sigState('econ')")==='up'&&run("styleTarget(findStyleAxis('kr.exp'))[sigState('econ')]")===75,'v7.8 대기 중 국내 목표 75 유지');
 ok(run('overallSignal().sub').includes('⏳ 내수주 확인 대기 1/2개월'),'v7.8 대기 표시 '+run('overallSignal().sub'));
 ok(run('renderSignalBox(overallSignal())').includes('확인 대기 1/2개월'),'v7.8 신호 박스 대기 표시');
 run("portfolio.switching.ism.push({ym:'2027-03',val:50})");   // 한 달 더 ↓ → 2개월 연속 → 확정
 ok(!run('econState().cf.pending')&&run('econState().cf.c')==='down'&&run('econState().cf.cSince')==='2027-04','v7.8 2개월 유지 → 내수 확정 '+run('JSON.stringify(econState().cf)'));
 ok(run('rateState().cf.c')==='down','v7.8 금리 ↓ 확정 '+run('JSON.stringify(rateState().cf)'));
 ok(run('overallSignal().label').includes('내수주')&&run('overallSignal().label').includes('성장주'),'v7.6 신호 라벨');
 ok(run('overallSignal().sub').includes('경기 ↓ (소매판매 ↓ · ISM ↓) · 금리 ↓')&&!run('overallSignal().sub').includes('확인 대기'),'v7.6 한 줄 요약 '+run('overallSignal().sub'));
 // 휩쏘: 1개월만 뒤집혔다 돌아오면 확정 상태 그대로
 ok(JSON.stringify(run("confirmSeries([{ym:'a',s:'up'},{ym:'b',s:'up'},{ym:'c',s:'down'},{ym:'d',s:'up'}])"))==='{"c":"up","cSince":"b","raw":"up","held":1,"pending":false}','v7.8 휩쏘 무시');
 ok(run("confirmSeries([{ym:'a',s:'none'},{ym:'b',s:'up'}]).c")==='none'&&run("confirmSeries([{ym:'a',s:'none'},{ym:'b',s:'up'}]).pending"),'v7.8 첫 신호도 2개월 필요');
 let out=run("switchingScreen()");
 ok(out.includes('국내 수출 30 : 내수 70')&&out.includes('🏭 ISM 제조업 가격지수 → 경기')&&out.includes('💵 미 국채 10년물')&&!out.includes('2×2 칸'),'v7.6 스위칭 탭 표기');
 ok(!out.includes('undefined')&&!out.includes('NaN'),'v7.6 렌더 깨짐 없음');
 run(`portfolio.switching=${bak}`);
 run("portfolio.switching.rate=[{ym:'2026-10',val:5.1}]");ok(run('rateState().s')==='none','v7.6 데이터 부족 → 신호 없음');
 run("portfolio.switching.ism=[{ym:'2026-10',val:75}]");ok(run('econState().s')==='none','v7.6 ISM 부족 → 경기 신호 없음');
 out=run("switchingScreen()");ok(!out.includes('undefined')&&!out.includes('NaN'),'v7.6 신호 없음 렌더');
 run(`portfolio.switching=${bak}`);
 ok(JSON.stringify(run("Object.keys(normalizePortfolio({holdings:{kr_stocks:[],kr_etfs:[],us:[],bonds:[],alts:[]},switching:{retail:[],ism:[]}}).switching)"))==='["retail","ism","rate"]','v7.6 rate 시계열 정규화');
 run("portfolio.styleTargets={'kr.exp':{up:80,down:25,none:50}}");ok(t('kr.exp')==='{"up":80,"down":25,"none":50}','v7.6 수동 값');
 run("resetAllStyleTargets()");ok(t('kr.exp')==='{"up":75,"down":30,"none":50}','v7.6 권장값 복원');}
// v7.5: 4칸 재분류 마이그레이션 (1회) — 코드 기준 CLASS4, 미등록 종목은 빠진 칸만 키워드 보충
{const old=JSON.parse(run("JSON.stringify(INIT)"));delete old.tag4;
 old.holdings.kr_stocks.push({id:'x1',name:'기아',code:'000270',qty:1,avg:1,cur:1,tags:['수출주','대형주']},
                             {id:'x2',name:'한국가스공사',code:'036460',qty:1,avg:1,cur:1,tags:['대형주']},
                             {id:'x3',name:'내맘대로',code:'999999',qty:1,avg:1,cur:1,tags:['내수주','가치주']});
 old.holdings.kr_stocks.find(h=>h.id==='s4').tags=['수출주','대형주'];
 const m=run(`(()=>{const p=${JSON.stringify(old)};migratePortfolio(p);return p;})()`);
 const tg=id=>JSON.stringify((m.holdings.kr_stocks.find(h=>h.id===id)||m.holdings.kr_etfs.find(h=>h.id===id)||m.holdings.us.find(h=>h.id===id)).tags);
 ok(m.tag4===1,'v7.5 재분류 플래그');
 ok(tg('s4')==='["수출주","성장주","대형주"]','v7.5 삼성전자 수출·성장 '+tg('s4'));
 ok(tg('s3')==='["수출주","성장주","대형주"]','v7.5 LS ELECTRIC 수출·성장');
 ok(tg('s6')==='["수출주","가치주","대형주"]','v7.5 LG전자 수출·가치');
 ok(tg('s1')==='["수출주","성장주","소형주"]','v7.9 에스티팜 수출·성장(해외 매출 90%↑)');
 ok(tg('e3')==='["수출주","성장주","대형주"]','v7.5 조선TOP10 수출·성장');
 ok(tg('x1')==='["수출주","가치주","대형주"]','v7.5 직접 추가 기아 → CLASS4');
 ok(tg('x2')==='["대형주","내수주","가치주"]','v7.5 미등록 가스공사 → 빠진 칸 보충 '+tg('x2'));
 ok(tg('x3')==='["내수주","가치주"]','v7.5 미등록·완전 태그는 그대로');
 ok(tg('ue1')==='["지수","대형주"]'&&tg('u2')==='["가치주","대형주"]','v7.5 해외 유지');
 // 2회차: 사용자가 바꾼 미등록 종목 태그는 다시 건드리지 않음
 m.holdings.kr_stocks.find(h=>h.id==='x2').tags=['대형주'];
 const m2=run(`(()=>{const p=${JSON.stringify(m)};migratePortfolio(p);return p;})()`);
 ok(JSON.stringify(m2.holdings.kr_stocks.find(h=>h.id==='x2').tags)==='["대형주"]','v7.5 재분류는 1회만');
 ok(JSON.stringify(run("autoTagByName('KODEX 은행',false)"))==='["내수주","가치주"]','v7.5 키워드 은행 → 내수·가치');
 ok(JSON.stringify(run("autoTagByName('TIGER 반도체TOP10',false)"))==='["수출주","대형주","성장주"]','v7.5 키워드 반도체 → 수출·성장');
 ok(!JSON.stringify(run("autoTagByName('Some Growth Fund',true)")).includes('수출'),'v7.5 해외는 수출/내수 없음');}
// v7.8 현금흐름 우선(#3): 신규 현금으로 부족한 쪽 먼저, 남는 차이만 매도
{const f=JSON.parse(run('JSON.stringify(cashFirstPlan(30,100,0.5,10))'));
 ok(f.x===40&&f.c===10&&f.S===15&&f.months===4,'v7.8 현금 10 투입 후 매도 15 '+JSON.stringify(f));
 const g=run('cashFirstPlan(30,100,0.5,100)');ok(g.c===40&&g.S===0&&g.months===1,'v7.8 현금으로 해결 → 매도 0');
 ok(run('cashFirstPlan(30,100,0.5,0).S')===20&&run('cashFirstPlan(30,100,0.5,0).months')===Infinity,'v7.8 현금 없으면 전액 교체매매');
 // 검증: 현금 c 투입 + 교체 S 후 부족한 쪽 비율 = 목표
 ok(Math.abs((30+10+15)/(100+10)-0.5)<1e-9,'v7.8 조정 후 목표 비율 도달');
 const us=run('bucketCash("us").C');ok(us>0,'v7.8 해외 월 적립 배정 '+us);
 let out=run('styleTiltCard()');
 ok(out.includes('① 현금 먼저')&&out.includes('② ')&&!out.includes('NaN')&&!out.includes('undefined'),'v7.8 스타일 카드 현금 우선 표시');
 run("portfolio.switchCash={us:{amt:3000000,ym:ymNow()}}");
 ok(run('extraCash("us")')===3000000&&Math.abs(run('bucketCash("us").C')-us-3000000)<1,'v7.8 추가 현금 합산');
 out=run('styleTiltCard()');ok(out.includes('추가 300만')&&out.includes('매도 불필요'),'v7.8 추가 현금으로 매도 불필요');
 run("portfolio.switchCash={us:{amt:3000000,ym:'2000-01'}}");ok(run('extraCash("us")')===0,'v7.8 지난달 추가 현금은 무효');
 run("portfolio.switchCash={}");}
// v7.9 해외 가치/성장 = 러셀 가치/성장 기준, 표에 없으면 미지정
{ok(JSON.stringify(run("autoTagByName('Johnson & Johnson',true,'JNJ')"))==='["가치주","대형주"]','v7.9 JNJ 가치');
 ok(JSON.stringify(run("autoTagByName('JNJ',true,'JNJ')"))==='["가치주","대형주"]','v7.9 JNJ(이름=티커) 가치');
 ok(JSON.stringify(run("autoTagByName('NVIDIA',true,'NVDA')"))==='["성장주","대형주"]','v7.9 NVDA 성장');
 ok(!run("autoTagByName('Some Corp',true,'ZZZZ')").some(t=>t==='가치주'||t==='성장주'),'v7.9 모르는 해외 종목은 미지정');
 ok(JSON.stringify(run("autoTagByName('SPY',true,'SPY')"))==='["지수","대형주"]','v7.9 지수 ETF 유지');
 // 1회 재분류: 기존에 성장으로 잘못 저장된 JNJ → 가치, 헤지·국내 기타는 유지
 const old=JSON.parse(run("JSON.stringify(INIT)"));old.tag4=1;delete old.tag5;
 old.holdings.us.push({id:'mj',name:'JNJ',ticker:'JNJ',qty:1,avg:1,cur:1,tags:['성장주','대형주'],usd:true});
 old.holdings.kr_stocks.find(h=>h.id==='s1').tags=['내수주','성장주','소형주'];old.holdings.kr_stocks[0].id='zz';
 const m=run(`(()=>{const p=${JSON.stringify(old)};migratePortfolio(p);return p;})()`);
 ok(JSON.stringify(m.holdings.us.find(h=>h.id==='mj').tags)==='["가치주","대형주"]'&&m.tag5===1,'v7.9 저장된 JNJ 성장 → 가치');
 ok(JSON.stringify(m.holdings.kr_stocks.find(h=>h.code==='237690').tags)==='["수출주","성장주","소형주"]','v7.9 저장된 에스티팜 → 수출');
 ok(JSON.stringify(m.holdings.us.find(h=>h.ticker==='UPRO').tags)==='["지수","대형주"]','v7.9 UPRO 지수 유지');
 // 미분류 경고
 run("portfolio.holdings.us.push({id:'zx',name:'Unknown',ticker:'ZZZZ',qty:10,avg:10,cur:10,tags:['대형주'],usd:true})");
 ok(run('styleTiltCard()').includes('분류 필요 1종목'),'v7.9 미분류 경고');
 run("portfolio.holdings.us=portfolio.holdings.us.filter(h=>h.id!=='zx')");}
// v7.14: 🐋 고래 포지션 — 하이퍼리퀴드 clearinghouseState 파싱·카드
{const j={marginSummary:{accountValue:'12500000.5'},time:1765150000000,assetPositions:[
   {type:'oneWay',position:{coin:'ETH',szi:'1000.5',entryPx:'3000',positionValue:'3100000',unrealizedPnl:'99000',leverage:{type:'cross',value:10},liquidationPx:null}},
   {type:'oneWay',position:{coin:'BTC',szi:'-1500',entryPx:'52937',positionValue:'72000000',unrealizedPnl:'7400000',leverage:{type:'cross',value:40},liquidationPx:'71148.2'}},
   {type:'oneWay',position:{coin:'SOL',szi:'0',entryPx:'0',positionValue:'0',unrealizedPnl:'0',leverage:{value:5}}}]};
 sandbox._wj=j;const d=run('whaleParse(_wj)');
 ok(d.pos.length===2,'v7.14 szi 0 포지션 제외');
 ok(d.pos[0].coin==='BTC'&&d.pos[0].side==='short'&&d.pos[0].sz===1500&&d.pos[0].lev===40,'v7.14 숏 판정·명목가 큰 순');
 ok(Math.abs(d.pos[0].mark-48000)<1e-6&&d.pos[0].liq===71148.2,'v7.14 현재가=명목가/수량, 청산가');
 ok(d.pos[1].side==='long'&&d.pos[1].liq===null,'v7.14 롱 판정, 청산가 없음');
 ok(d.long===3100000&&d.short===72000000&&d.acct===12500000.5,'v7.14 롱·숏 합계, 계정가치');
 ok(run('whaleParse(null)').pos.length===0&&run('whaleParse({})').acct===0,'v7.14 빈 응답 안전');
 ok(run('usdM(72000000)')==='$72.0M'&&run('usdM(-1.25e9)')==='-$1.25B'&&run('hlPx(71148.2)')==='71,148'&&run('hlPx(null)')==='—','v7.14 금액·가격 표기');
 run(`whaleCache.data[WHALES[0].addr]=whaleParse(_wj)`);
 const h=run('whaleCard()');
 ok(h.includes('BTC 숏 $72.0M')&&h.includes('숏 40x')&&h.includes('그 외 ETH 롱 $3.1M')&&h.includes('hypurrscan.io/address/0xb317'),'v7.14 고래 카드 렌더 (v7.16 BTC 중심)');
 ok(run('dtScreen()').includes('🐋 고래 지표'),'v7.14 단타 탭에 고래 카드 (v7.17 고래 지표)');
 run('whaleCache.data={}');ok(run('whaleCard()').includes('앱에서 열면 표시됩니다'),'v7.14 데이터 없을 때 안내');}
// v7.15: 🔔 고래 큰 전환 판정·알림·가이드
{const C=(p,c)=>{sandbox._p=p;sandbox._c=c;return run('whaleClassify(_p,_c)');};
 ok(C({l:5e6,s:80e6},{l:60e6,s:20e6})==='flip_long','v7.15 숏→롱 전환');
 ok(C({l:60e6,s:20e6},{l:5e6,s:80e6})==='flip_short','v7.15 롱→숏 전환');
 ok(C({l:5e6,s:80e6},{l:5e6,s:40e6})==='short_cut','v7.15 숏 대량 청산(−50%)');
 ok(C({l:5e6,s:80e6},{l:5e6,s:70e6})===null,'v7.15 숏 −12.5%는 무시');
 ok(C({l:5e6,s:20e6},{l:5e6,s:14e6})===null,'v7.15 $600만 감소는 금액 기준 미달');
 ok(C({l:0,s:0},{l:0,s:30e6})==='short_add','v7.15 숏 신규 진입');
 ok(C({l:40e6,s:0},{l:70e6,s:0})==='long_add'&&C({l:70e6,s:0},{l:20e6,s:0})==='long_cut','v7.15 롱 확대·청산');
 ok(C(null,{l:1,s:1})===null,'v7.15 첫 조회는 알림 없음');
 // 저장소 기반 흐름: 첫 조회 기준값 → 다음 조회에서 전환 감지 → 이력·팝업
 run(`Store.set('whale_snap','{}');Store.set('whale_events','[]');whaleAlert=null`);
 sandbox._w1={pos:[{coin:'BTC',side:'short',lev:40,val:80e6}],long:5e6,short:80e6,t:1};
 sandbox._w2={pos:[{coin:'BTC',side:'long',lev:20,val:60e6}],long:60e6,short:0,t:2};
 ok(run('whaleCheck(WHALES[0],_w1)')===null&&JSON.parse(run("Store.get('whale_snap')"))[run('WHALES[0].addr')].s===80e6,'v7.15 첫 조회 기준값 저장');
 const ev=run('whaleCheck(WHALES[0],_w2)');
 ok(ev&&ev.k==='flip_long'&&ev.top==='BTC 롱 20x $60.0M','v7.15 전환 감지 이벤트');
 ok(run('whaleEvents().length')===1&&run('whaleAlert')===null,'v7.15 이력 저장 (v7.16: 지갑별 전환은 팝업·알림 없음)');
 ok(run('whaleCheck(WHALES[0],_w2)')===null&&run('whaleEvents().length')===1,'v7.15 같은 값 재조회는 중복 알림 없음');
 run('whaleAlert=whaleEvents()[0]');const pop=run('whaleAlertView()');
 ok(pop.includes('숏→롱 전환')&&pop.includes('순롱 $60.0M')&&pop.includes('바로 사지 마세요')&&pop.includes('단타 탭에서 보기'),'v7.15 팝업 가이드');
 run('whaleCache.data[WHALES[0].addr]=whaleParse(_wj)');
 ok(run('whaleCard()').includes('🔔 최근 알림·전환'),'v7.15 고래 카드에 최근 전환');
 run(`tab='home'`);run('whaleOpenFromNotify()');ok(run('tab')==='daytrade'&&run('whaleAlert.k')==='flip_long','v7.15 알림 눌러 열기 → 단타 탭·팝업');
 run(`Store.set('whale_events','[{"k":"bogus"},null]')`);ok(run('whaleEvents().length')===0&&run(`whaleAlert=null;whaleAlertView()`)==='','v7.15 깨진 이력 무시');
 run(`Store.set('whale_events','[]');Store.set('whale_snap','{}');whaleAlert=null;tab='home'`);}
// v7.17: 🐋 고래 집단 지표 (1천 BTC+ 주소·거래소 순유입·장기보유 추정) + 보조 지갑
{ok(run('WHALES.length')===1&&run("WHALES[0].addr")==='0xb317d2bc2d3d2df5fa441b5bae0ab9d8b07283ae','v7.17 보조 지갑: 트럼프 내부자 고래만');
 ok(run('whaleParse(_wj).btc')===-72000000,'v7.16 BTC 순포지션(숏 −)');
 ok(run(`wcolSeries({d:'2026-12-14',unixTs:'1',balAddr10Kto1Kbtc:'1940'},wcolVal)`)[0].v===1940,'v7.17 bitcoin-data 단일 객체 파싱');
 ok(run(`wcolSeries([{d:'2026-12-11',x:'2'},{d:'2026-12-10',x:'1'},{d:'',x:'3'},{d:'2026-12-12',x:'abc'}],wcolVal)`).map(x=>x.v).join()==='1,2','v7.17 날짜순·빈값 제외');
 ok(run(`wcolLth({d:'x',age_0d_1d:'100',age_6m_1y:'10',age_10y:'5.5'})`)===15.5&&isNaN(run(`wcolLth({d:'x'})`)),'v7.17 장기보유 = 6개월 이상 밴드 합');
 ok(run(`wcolCm({data:[{time:'2026-12-01T00:00:00.000000000Z',FlowInExNtv:'100',FlowOutExNtv:'250'}]})`)[0].v===-150,'v7.17 거래소 순유입 = 유입−유출');
 ok(run(`wcolSum([{d:'a',v:1},{d:'b',v:2}],[{d:'b',v:10}])`).length===1,'v7.17 날짜 맞춰 합산');
 // 40일 가짜 시계열: 잔고 +1%, 순유출, 장기보유 +1% → 매집 우세
 const days=n=>{const o=[];for(let i=0;i<n;i++){const d=new Date(Date.UTC(2026,10,1+i));o.push(d.toISOString().slice(0,10));}return o;};
 const D=days(40),ser=(f)=>D.map((d,i)=>({d,v:f(i)}));
 const st=(bal,net,lth)=>({at:Date.now(),cnt:ser(i=>2000+i),bal:ser(i=>7e6*(1+bal*i/39)),net:ser(()=>net),lth:ser(i=>14e6*(1+lth*i/39))});
 sandbox._s=st(0.01,-3000,0.01);let g=run('wcolSignal(_s)');
 ok(g.dir==='acc'&&g.score===2&&g.n===2,'v7.18 거래소 순유출·장기보유↑ → 매집 우세 '+g.score);
 ok(g.cnt30.diff===30&&Math.abs(g.net7.sum+21000)<1e-6,'v7.17 주소 수 30일 변화·7일 순유입 합 '+g.cnt30.diff);
 sandbox._s=st(0,3000,-0.01);g=run('wcolSignal(_s)');ok(g.dir==='dist'&&g.score===-2,'v7.18 순유입·장기보유↓ → 분산 우세');
 sandbox._s=st(-0.01,3000,0);g=run('wcolSignal(_s)');ok(g.dir==='neutral'&&g.parts.find(p=>p.k==='bal').s===-1,'v7.18 잔고는 참고용(점수 제외)');
 sandbox._s=st(0.01,3000,0.01);g=run('wcolSignal(_s)');ok(g.dir==='neutral'&&g.score===0,'v7.18 엇갈리면 관망');
 sandbox._s={at:1,bal:ser(i=>7e6),net:ser(()=>-3000),lth:[]};ok(run('wcolSignal(_s)').dir==='none','v7.18 장기보유 없으면 판단 보류');
 sandbox._s={at:1,bal:ser(i=>7e6),net:[],lth:[]};ok(run('wcolSignal(_s)').dir==='none','v7.17 항목 2개 미만이면 판단 보류');
 run(`Store.set('whale_col_sig','null');Store.set('whale_events','[]');whaleAlert=null`);
 run(`Store.set('whale_col',JSON.stringify(${JSON.stringify(st(0.01,3000,0))}))`);
 ok(run('wcolCheck()')===null&&JSON.parse(run("Store.get('whale_col_sig')")).dir==='neutral','v7.17 첫 판단은 기준값만');
 run(`Store.set('whale_col',JSON.stringify(${JSON.stringify(st(0.01,-3000,0.01))}))`);
 let ev=run('wcolCheck()');ok(ev&&ev.k==='col_acc'&&run('whaleAlert.k')==='col_acc','v7.17 중립 → 매집 우세 알림');
 ok(run('wcolCheck()')===null,'v7.17 같은 방향 유지 → 알림 없음');
 const pop=run('whaleAlertView()');ok(pop.includes('고래 매집 우세')&&pop.includes('BTC 롱 의견')&&pop.includes('점수 +2/2')&&pop.includes('바로 사지 마세요'),'v7.17 팝업 가이드');
 run(`Store.set('whale_col',JSON.stringify(${JSON.stringify(st(0.01,3000,0))}))`);ev=run('wcolCheck()');ok(ev&&ev.k==='col_flat'&&run('whaleAlertView()').includes('포지션 정리'),'v7.18 롱 → 관망은 청산 알림');
 run(`Store.set('whale_col',JSON.stringify(${JSON.stringify(st(-0.01,3000,-0.01))}))`);ev=run('wcolCheck()');ok(ev&&ev.k==='col_dist','v7.17 중립 → 분산 우세 알림');
 const h=run('whaleCard()');
 ok(h.includes('분산 우세')&&h.includes('1,000 BTC+ 주소 수')&&h.includes('2,039곳')&&h.includes('거래소 순유입')&&h.includes('장기보유 잔고')&&h.includes('보조: 개별 지갑')&&h.includes('고래 분산 우세')&&h.includes('BTC 숏 의견'),'v7.17 카드 집단 지표·보조 지갑·이력');
 sandbox._s=st(0.01,3000,0);ok(run('wcolOpinion(wcolSignal(_s)).t').includes('관망'),'v7.17 중립 → 관망 의견');
 run(`Store.set('whale_col','{}')`);ok(run('whaleCard()').includes('집단 지표: 앱에서 열면 표시됩니다'),'v7.17 집단 지표 없을 때 안내');
 run(`tab='home';whaleAlert=null`);run(`Store.set('whale_events',JSON.stringify([{t:2,k:'flip_long',label:'x',l:1,s:0},{t:1,k:'col_dist',label:'y',score:-2,txt:'a'},{t:0,k:'cons_short',L:1,S:3,N:1}]))`);
 ok(run('whaleEvents().length')===2,'v7.17 예전 합의 이력은 무시');
 run('whaleOpenFromNotify()');ok(run('whaleAlert.k')==='col_dist','v7.17 알림 열기는 집단 지표 알림 우선');
 run(`Store.set('whale_events','[]');Store.set('whale_col_sig','null');Store.set('whale_col','{}');Store.set('whale_snap','{}');whaleAlert=null;whaleCache.data={};tab='home'`);}
// v7.7.1: 앱을 한동안 안 열어 ISM 달이 비면 빠진 달도 조회 (MA3 끊김 방지)
(async()=>{
  run("portfolio.switching.ism=portfolio.switching.ism.filter(d=>d.ym<='2026-07')");
  run("fetchRetailYoY=async()=>{throw new Error('x')};fetchRate10y=async()=>{throw new Error('x')};fetchIsmPrices=async w=>{globalThis._want=w;return{'2026-08':71.1,'2026-09':77.9,'2026-10':75.2}}");
  run("switchAutoBusy=false");await run("autoFetchSwitching(true)");
  const w=run("JSON.stringify(_want)");
  ok(w.includes('2026-08')&&w.includes('2026-09')&&w.includes('2026-10'),'v7.7.1 빠진 ISM 달 조회 '+w);
  ok(run("portfolio.switching.ism.slice(-3).map(d=>d.ym).join()")==='2026-08,2026-09,2026-10'&&run('ismState().s')==='up','v7.7.1 ISM 연속 시계열 복구');
  run("switchAutoBusy=true");await run("autoFetchSwitching(false)");ok(run("logs.join()").includes('이미 진행 중'),'v7.7.1 수집 중 버튼 안내');run("switchAutoBusy=false");
  console.log(`\n${pass} passed, ${fail} failed`);process.exit(fail?1:0);
})();


