const $ = (id) => document.getElementById(id);
const state = { services: [], payload: null, focus: '' };
const themeToggle = $('theme-toggle');
const storedTheme = localStorage.getItem('usage-dashboard-theme');
const initialTheme = storedTheme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
function applyTheme(theme){
  document.documentElement.dataset.theme=theme;
  document.querySelector('meta[name="theme-color"]').content=theme==='dark'?'#17191f':'#f5f4ef';
  themeToggle.setAttribute('aria-label',`Switch to ${theme==='dark'?'light':'dark'} mode`);
  themeToggle.title=`Switch to ${theme==='dark'?'light':'dark'} mode`;
}
applyTheme(initialTheme);
themeToggle.addEventListener('click',()=>{
  const next=document.documentElement.dataset.theme==='dark'?'light':'dark';
  localStorage.setItem('usage-dashboard-theme',next);applyTheme(next);
});
const dayMs = 86400000;
const iso = date => date.toISOString().slice(0,10);
function dateWindow(){const all=state.payload?.availableDates||[], min=all[0],max=all.at(-1);let start=$('from-filter').value,end=$('to-filter').value;if(!start&&!end){start=min;end=max;}else if(!start)start=min;else if(!end)end=max;return {start,end};}
const palette = ['#698d78','#b09a73','#7f9ca1','#9e8ba6','#8a9a6d','#bb806b','#6e83a0','#aa8c64'];
const fmt = new Intl.NumberFormat('en-US');
const money = value => '$' + Number(value || 0).toLocaleString('en-US', {minimumFractionDigits: 0, maximumFractionDigits: 0});
const dateLabel = value => new Date(value + 'T12:00:00').toLocaleDateString('en-US', {month:'short', day:'2-digit'});
const niceName = value => value.split('-').map(part => part === 'api' ? 'API' : part[0].toUpperCase()+part.slice(1)).join(' ');
const pct = value => `${Number(value || 0).toFixed(2)}%`;
const metric = (arr, field) => { const good=arr.filter(r=>typeof r[field]==='number'); return good.length ? good.reduce((s,r)=>s+r[field],0)/good.length : null; };
function params(){const p=new URLSearchParams();if($('service-filter').value!=='all')p.set('service',$('service-filter').value);if($('from-filter').value)p.set('from',$('from-filter').value);if($('to-filter').value)p.set('to',$('to-filter').value);if($('search-filter').value.trim())p.set('q',$('search-filter').value.trim());return p;}
async function load(){
  const response=await fetch('/api/usage?'+params());
  const data=await response.json();
  if(!response.ok)throw new Error(data.error||'Could not load usage data');
  state.payload=data;
  state.services=data.services;
  const select=$('service-filter'), old=select.value;
  select.innerHTML='<option value="all">All services</option>'+data.services.map(s=>`<option value="${esc(s)}">${esc(niceName(s))}</option>`).join('');
  select.value=data.services.includes(old)?old:'all';
  render(data);
}
function esc(value){return String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function render(data){
  const rows=data.rows, sum=data.summary, allDates=[...new Set(rows.map(r=>r.date))].sort();
  renderHeader(allDates); renderStats(rows,sum); renderChart(rows,allDates); renderSpend(rows); renderTable(rows,data.services); renderAttention(rows);
  $('updated-at').textContent='Updated just now';
}
function renderHeader(dates){
  const bounds=dateWindow(), start=bounds.start||dates[0], end=bounds.end||dates.at(-1);
  if(start&&end){$('range-label').textContent=`${dateLabel(start)} — ${dateLabel(end)}, ${end.slice(0,4)}`;$('footer-window').textContent=`${dateLabel(start)}—${dateLabel(end)}`;}
  const selectedDays=start&&end?Math.max(0,Math.round((Date.parse(end+'T00:00:00Z')-Date.parse(start+'T00:00:00Z'))/dayMs)+1):dates.length;
  $('scope-days').textContent=`${selectedDays} ${selectedDays===1?'day':'days'}`;
  $('top-period').textContent=`${selectedDays} selected day${selectedDays===1?'':'s'}`;
  if(end)$('today-date').textContent=new Date(end+'T12:00:00').toLocaleDateString('en-US',{month:'long',day:'2-digit',year:'numeric'}).toUpperCase();
  $('chart-range').textContent=start&&end?`${dateLabel(start)} — ${dateLabel(end)}`:'No dates in range';
}
function renderStats(rows,sum){
  $('requests-value').textContent=compact(sum.requests);
  $('error-value').textContent=pct(sum.errorRate);
  $('latency-value').innerHTML=sum.avgP95==null?'—':`${Math.round(sum.avgP95)}<small class="unit"> ms</small>`;
  const dates=[...new Set(rows.map(r=>r.date))].sort(), window=dateWindow();
  const periodDays=window.start&&window.end?Math.max(1,Math.round((Date.parse(window.end+'T00:00:00Z')-Date.parse(window.start+'T00:00:00Z'))/dayMs)+1):dates.length;
  const previousStart=state.payload.previousRange?.from||'';
  const previousEnd=state.payload.previousRange?.to||'';
  const previous=state.payload.previousSummary||{};
  const previousLabel=previousStart&&previousEnd?`vs. ${dateLabel(previousStart)}–${dateLabel(previousEnd)}`:'No prior period';
  ['requests-note','error-note','latency-note'].forEach(id=>$(id).textContent=previousLabel);
  setTrend('requests-trend',previous.requests,sum.requests,false,'relative');setTrend('error-trend',previous.errorRate,sum.errorRate,true,'points');setTrend('latency-trend',previous.avgP95,sum.avgP95,true,'relative');
  spark('requests-spark',daily(rows,dates,'requests'));spark('error-spark',dailyError(rows,dates));spark('latency-spark',daily(rows,dates,'p95_ms'));
}
function compact(value){if(value>=1e6)return (value/1e6).toFixed(2)+'M';if(value>=1e3)return (value/1e3).toFixed(value>=1e5?0:1)+'K';return fmt.format(Math.round(value));}
function errorRate(rows){const req=rows.reduce((s,r)=>s+(r.requests||0),0),errors=rows.reduce((s,r)=>s+(r.errors||0),0);return req?errors/req*100:0;}
function setTrend(id,oldValue,newValue,lowerGood,mode='relative'){const el=$(id);if(oldValue==null||newValue==null||(mode==='relative'&&oldValue===0)){el.textContent='—';el.className='trend-chip neutral';el.title='Not enough data for a comparison';return;}const delta=newValue-oldValue,change=mode==='points'?delta:delta/oldValue*100;if(Math.abs(change)<0.0001){el.textContent='No change';el.className='trend-chip neutral';el.title=`Unchanged at ${newValue.toLocaleString('en-US',{maximumFractionDigits:2})}`;return;}const up=change>0;el.textContent=`${up?'↑':'↓'} ${Math.abs(change).toFixed(2)}${mode==='points'?' pp':'%'}`;el.title=`${up?'Increased':'Decreased'} from ${oldValue.toLocaleString('en-US',{maximumFractionDigits:2})} to ${newValue.toLocaleString('en-US',{maximumFractionDigits:2})}${mode==='points'?'%':''}`;el.className='trend-chip '+((up===lowerGood)?'up-bad':'up-good');}
function daily(rows,dates,field){return dates.map(day=>metric(rows.filter(r=>r.date===day),field));}
function dailyError(rows,dates){return dates.map(day=>errorRate(rows.filter(r=>r.date===day)));}
function spark(id,values){const el=$(id);if(!values.length){el.innerHTML='';return;}const nums=values.map(v=>v??0),max=Math.max(...nums,1),min=Math.min(...nums),span=max-min||1;const pts=nums.map((v,i)=>`${i/(Math.max(nums.length-1,1))*100},${27-(v-min)/span*23}`).join(' ');el.innerHTML=`<svg viewBox="0 0 100 34" preserveAspectRatio="none"><path class="area" d="M0 34 L${pts.replaceAll(' ',',')} L100 34 Z"></path><path d="${pts.split(' ').map((p,i)=>(i?'L':'M')+p).join(' ')}"></path></svg>`;}
function renderChart(rows,dates){const chart=$('traffic-chart');chart.innerHTML='';if(!dates.length){chart.innerHTML='<div class="empty-state">No observations for this selection</div>';return;}
  const bounds=dateWindow(), days=[];if(bounds.start&&bounds.end){for(let t=Date.parse(bounds.start+'T00:00:00Z');t<=Date.parse(bounds.end+'T00:00:00Z');t+=dayMs)days.push(iso(new Date(t)));}else days.push(...dates);
  const byDay=days.map(day=>{const subset=rows.filter(r=>r.date===day),req=subset.reduce((s,r)=>s+(r.requests||0),0),has=subset.some(r=>r.requests!==null);return {day,req,rate:errorRate(subset),has};});
  const max=Math.max(...byDay.map(d=>d.req),1),maxRate=Math.max(...byDay.map(d=>d.rate),.01);$('axis-top').textContent=compact(max);$('axis-mid').textContent=compact(max/2);$('request-scale').textContent=`0–${compact(max)}`;$('error-scale').textContent=`0–${pct(maxRate)}`;const observedDays=byDay.filter(d=>d.has).length;$('chart-coverage').textContent=`${observedDays}/${days.length} days with data · ${rows.length} observations`; chart.setAttribute('aria-label',`Daily requests and error rate. ${observedDays} of ${days.length} days contain data.`);
  byDay.forEach((d,i)=>{const col=document.createElement('div');col.className='day-column';const bar=document.createElement('div');bar.className='bar'+(d.has?'':' missing');bar.style.height=`${d.has?Math.max(2,d.req/max*100):2}%`;bar.title=`${d.day}: ${d.has?fmt.format(d.req)+' requests':'no observation'}`;col.append(bar);if(d.has){const point=document.createElement('i');point.className='error-point';point.style.bottom=`${Math.min(94,Math.max(5,d.rate/maxRate*88))}%`;point.title=`${d.day}: error rate ${pct(d.rate)}`;col.append(point);}chart.append(col);});
  const labels=$('chart-labels');labels.innerHTML='';const indices=[0,Math.floor((days.length-1)/3),Math.floor((days.length-1)*2/3),days.length-1].filter((v,i,a)=>a.indexOf(v)===i);indices.forEach(i=>{const span=document.createElement('span');span.textContent=dateLabel(days[i]);labels.append(span);});$('chart-units').textContent=params().has('service')?niceName($('service-filter').value).toUpperCase()+' / DAY':'REQUESTS / DAY';
}
function serviceAggregates(rows){const groups={};for(const r of rows){const x=groups[r.service]||(groups[r.service]={service:r.service,requests:0,errors:0,cost:0,latencyWeighted:0,latencyRequests:0,days:new Set(),invalidRequests:0,invalidErrors:0,invalidCost:0,last:r.date,region:r.region});x.requests+=r.requests||0;x.errors+=r.errors||0;x.cost+=r.cost_usd||0;if(r.requests===null)x.invalidRequests++;if(r.errors===null)x.invalidErrors++;if(r.cost_usd===null)x.invalidCost++;if(r.p95_ms!==null&&r.requests!==null){x.latencyWeighted+=r.p95_ms*r.requests;x.latencyRequests+=r.requests;}x.days.add(r.date);if(r.date>=x.last){x.last=r.date;x.region=r.region;}}return Object.values(groups).map(x=>({...x,rate:x.requests?x.errors/x.requests*100:0,lat:x.latencyRequests?x.latencyWeighted/x.latencyRequests:null}));}
function renderSpend(rows){const groups=serviceAggregates(rows).sort((a,b)=>b.cost-a.cost),total=groups.reduce((s,x)=>s+x.cost,0);$('spend-total').textContent=money(total);$('service-count').textContent=groups.length;
  $('spend-list').innerHTML=groups.map(x=>`<div class="spend-row"><span class="spend-name">${esc(niceName(x.service))}</span><div class="spend-track"><div class="spend-fill" style="width:${total?Math.max(1,x.cost/total*100):0}%"></div></div><span class="spend-amount">${money(x.cost)}</span></div>`).join('')||'<div class="empty-state">No spend recorded for this selection</div>';
  document.querySelector('.spend-foot span:last-child').textContent=$('scope-days').textContent+' period';
  $('spend-context').textContent=total?`${groups.length} services · ${Math.round(groups.reduce((s,x)=>s+x.cost,0)/total*100)}% cost captured`:'No valid cost recorded';
}
function renderTable(rows,services){let groups=serviceAggregates(rows);if(state.focus)groups.sort((a,b)=>a.service===state.focus?-1:b.service===state.focus?1:b.rate-a.rate);else groups.sort((a,b)=>b.rate-a.rate);
  $('table-count').textContent=`${groups.length} ${groups.length===1?'service':'services'}`;$('table-footnote').textContent=`${rows.length} daily observations · coverage is measured against ${$('scope-days').textContent}`;
  if(!groups.length){$('service-table').innerHTML='<tr><td colspan="8" class="empty-state">No services match these filters. Try a wider date range.</td></tr>';return;}
  $('service-table').innerHTML=groups.map((x,i)=>{const status=x.invalidRequests||x.invalidErrors?'incomplete':x.days.size===0?'missing':x.rate>=2?'critical':x.rate>=.75?'watch':'healthy',label=status==='incomplete'?'Incomplete data':status==='missing'?'No data':status==='critical'?'Action needed':status==='watch'?'Watch':'Healthy',expectedDays=dateWindow().start&&dateWindow().end?Math.max(1,Math.round((Date.parse(dateWindow().end+'T00:00:00Z')-Date.parse(dateWindow().start+'T00:00:00Z'))/dayMs)+1):new Set(rows.map(r=>r.date)).size,coverage=Math.min(100,Math.round(x.days.size/Math.max(1,expectedDays)*100)),rateClass=status==='critical'?'rate-bad':status==='watch'?'rate-warn':'rate-good';return `<tr><td><div class="service-cell"><span class="service-glyph" style="color:${palette[i%palette.length]};background:${palette[i%palette.length]}18">${esc(x.service.slice(0,2).toUpperCase())}</span><span><strong>${esc(niceName(x.service))}</strong><small>${esc(x.region||'region n/a')}</small></span></div></td><td><span class="status-pill status-${status}"><i></i>${label}</span></td><td class="metric-strong">${compact(x.requests)}</td><td class="metric-strong ${rateClass}">${pct(x.rate)}</td><td class="metric-strong">${fmt.format(x.errors)}</td><td class="metric-strong">${x.lat==null?'—':Math.round(x.lat)+' ms'}</td><td class="metric-strong">${money(x.cost)}</td><td><span class="coverage"><span class="coverage-track"><i style="width:${coverage}%"></i></span>${coverage}%</span></td><td class="row-arrow">›</td></tr>`;}).join('');
}
function renderAttention(rows){const stats=serviceAggregates(rows).filter(x=>!x.invalidRequests&&!x.invalidErrors).sort((a,b)=>b.rate-a.rate),best=stats[0],box=$('attention');if(!best||best.rate<.75){box.classList.add('clear');$('attention-text').innerHTML=best?`All services are below the <strong>0.75%</strong> error watch threshold. ${esc(niceName(best.service))} is currently highest at ${pct(best.rate)}.`:'No service data in this range. Widen the filters to see a health check.';$('attention-rate').textContent=best?pct(best.rate):'—';$('focus-service').textContent='Review table';$('focus-service').onclick=()=>document.querySelector('.table-panel').scrollIntoView({behavior:'smooth'});state.focus='';return;}
  box.classList.remove('clear');const signal=worsening?`<strong>${esc(niceName(worsening.service))}</strong> worsened by ${(worsening.rate-worsening.prior.rate).toFixed(2)} percentage points versus the previous window`:`<strong>${esc(niceName(best.service))}</strong> has the highest error rate in this window`;$('attention-text').innerHTML=`${signal}. Check recent failures before the next deploy.`;const focusService=worsening?.service||best.service;$('attention-rate').textContent=pct((worsening||best).rate);$('focus-service').innerHTML='View service <span>↗</span>';$('focus-service').onclick=()=>{state.focus=focusService;renderTable(rows,[]);document.querySelector('.table-panel').scrollIntoView({behavior:'smooth'});};
}
let timer;['service-filter','from-filter','to-filter'].forEach(id=>$(id).addEventListener('change',()=>{state.focus='';load().catch(showError);}));$('search-filter').addEventListener('input',()=>{clearTimeout(timer);timer=setTimeout(()=>load().catch(showError),180);});$('refresh').addEventListener('click',()=>load().catch(showError));$('clear-filters').addEventListener('click',()=>{$('service-filter').value='all';$('from-filter').value='';$('to-filter').value='';$('search-filter').value='';state.focus='';load().catch(showError);});$('show-all').addEventListener('click',()=>{state.focus='';renderTable(state.payload.rows,state.services);});document.addEventListener('keydown',e=>{if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'){e.preventDefault();$('search-filter').focus();}});
function showError(error){ $('attention-text').textContent=error?.message||'Usage data could not be loaded. Check that the Python server is running and refresh.'; }
load().catch(showError);
