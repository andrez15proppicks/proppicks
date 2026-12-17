/* View-only SportsGameOdds snapshot hydration: no key, raw API dump, or persistence. */
(function(){
  'use strict';
  const App=window.App,{S,E,esc,f1}=App;
  const labelKeys={'Points':'PTS','Rebounds':'REB','Assists':'AST','3-pointers':'FG3M','Points + rebounds + assists':'PRA','Points + rebounds':'PR','Points + assists':'PA','Rebounds + assists':'RA','Blocks':'BLK','Steals':'STL','Turnovers':'TOV'};
  let state={rows:[],slate:'',observed:null,source:null,status:'waiting',version:'',requested:'',published:0};
  let generation=0, inFlight=null, count=-1;
  function safeNumber(text){if(typeof text!=='string'||!text.trim()||text.trim()==='—')return null;const n=Number(text);return Number.isFinite(n)?n:null;}
  function readRows(doc,D,meta){
    const marker=doc.querySelector('#sgoSnapshot');
    if(marker){
      if(marker.dataset.slate!==D.meta.slate_date||marker.dataset.observed!==meta.fetched_at)throw Error('Snapshot and stats publication do not match');
    }else{
      // Older same-day cached HTML still has an explicit visible observation stamp.
      const stamp=[...doc.querySelectorAll('.sgo-summary')].some(x=>x.textContent.trim()==='Observed at: '+meta.fetched_at);
      if(!stamp)throw Error('Missing matching observation time');
    }
    const rows=new Map();
    const rendered=[...doc.querySelectorAll('#rows tr')];
    if(Number.isFinite(meta.rows)&&rendered.length!==meta.rows)throw Error('Incomplete reference view');
    for(const tr of rendered){
      const cells=tr.querySelectorAll('td');
      if(cells.length!==9)continue;
      const href=cells[0].querySelector('a')?.getAttribute('href')||'';
      const link=new URL(href,location.href);
      if(link.origin!==location.origin||!link.pathname.endsWith('/index.html'))continue;
      const pid=String(tr.dataset.player||link.searchParams.get('player')||'');
      const player=D.players.get(pid);
      const key=tr.dataset.stat||labelKeys[cells[2].textContent.trim()];
      const line=safeNumber(cells[3].textContent);
      const game=player&&D.gameByTeam.get(player.team);
      const tip=Date.parse(tr.dataset.tip||game?.tip||'');
      if(!player||!game||!Object.prototype.hasOwnProperty.call(E.STAT_BY_KEY,key)||line===null||!Number.isFinite(tip))continue;
      const observed=Date.parse(meta.fetched_at);
      const quoteTime=cells[8].textContent.trim();
      const row={id:'sgo_'+pid+'_'+key,pid,key,line,src:'sgo',ts:observed,tip,
        opening:safeNumber(cells[4].textContent),books:safeNumber(cells[7].textContent),
        quoteTime:Number.isFinite(Date.parse(quoteTime))?quoteTime:null};
      if(!rows.has(pid+'|'+key))rows.set(pid+'|'+key,row);
    }
    if(rendered.length&&!rows.size)throw Error('No sportsbook rows matched this dataset');
    return [...rows.values()];
  }
  function activeRows(){
    if(!S.D||S.D.meta.synthetic||state.slate!==S.D.meta.slate_date||state.slate!==App.etDate())return [];
    const now=Date.now();
    return state.rows.filter(row=>row.tip>now&&S.D.players.has(row.pid)&&(Date.parse(S.D.gameByTeam.get(S.D.players.get(row.pid).team)?.tip)||Infinity)>now);
  }
  function find(pid,key){return activeRows().find(r=>r.pid===String(pid)&&r.key===key)||null;}
  function notify(){count=activeRows().length;try{App.onReferenceChange?.();}catch(e){/* no disruption to the base dashboard */}}
  function stale(){return !state.observed||Date.now()-Date.parse(state.observed)>60*60*1000;}
  function status(){
    const n=activeRows().length;
    if(state.status==='loading')return n?'Checking newer snapshot; showing last observation':'Loading sportsbook references…';
    if(state.status==='error')return n?'Source refresh unavailable; showing retained snapshot':'Sportsbook snapshot unavailable';
    if(!n)return state.status==='empty'||state.rows.length?'No pregame reference lines for the current slate':'Waiting for a sportsbook snapshot';
    return 'SportsGameOdds · '+(stale()?'older snapshot':state.source?.cached?'retained snapshot':'observed snapshot')+' · '+App.clock(state.observed)+' ('+App.ago(state.observed)+')';
  }
  function summary(){
    const n=activeRows().length;
    return n?status():status()+(state.observed?' · last observation '+App.clock(state.observed):'');
  }
  function lineLabel(row){
    if(!row)return '';
    const stamp=row.quoteTime?('Oldest matching quote '+App.clock(row.quoteTime)):'Quote time unknown';
    return 'SportsGameOdds · observed '+App.clock(new Date(row.ts).toISOString())+' · '+stamp+(Date.now()-row.ts>3600000?' · older snapshot':'');
  }
  function playerHtml(pid){
    const rows=activeRows().filter(r=>r.pid===String(pid)).sort((a,b)=>a.key.localeCompare(b.key));
    if(!rows.length)return '<div class="small muted">No auto-loaded pregame sportsbook lines for this player.</div>';
    return '<div class="sec"><h2>Sportsbook reference lines</h2><span class="hint">'+esc(summary())+'</span></div><div class="sgo-player-lines">'+rows.map(r=>'<button type="button" class="sgo-ref-tile" data-act="referencePlayer" data-pid="'+esc(r.pid)+'" data-key="'+esc(r.key)+'" title="'+esc(lineLabel(r))+'"><small>'+esc(E.STAT_BY_KEY[r.key].label)+'</small><b class="num">'+f1(r.line)+'</b><span>'+esc(r.books==null?'Book count unknown':r.books+' matching books')+'</span></button>').join('')+'</div>';
  }
  async function ensure(D){
    if(!D||D.meta.synthetic||D.meta.slate_date!==App.etDate()){
      if(state.rows.length||state.slate){generation++;state={rows:[],slate:'',observed:null,source:null,status:'waiting',version:'',requested:'',published:0};notify();}
      return;
    }
    const meta=D.meta.sources?.sportsbook_display;
    const published=Date.parse(D.meta.generated_at)||0;
    if(state.slate===D.meta.slate_date&&published<state.published)return;
    if(!meta?.fetched_at||meta.slate_date!==D.meta.slate_date||!Number.isFinite(Date.parse(meta.fetched_at))){
      if(state.slate===D.meta.slate_date&&published===state.published&&state.status==='waiting')return;
      generation++;state={rows:[],slate:D.meta.slate_date,observed:null,source:meta,status:'waiting',version:'',requested:'',published};notify();return;
    }
    const version=D.meta.slate_date+'|'+meta.fetched_at+'|'+String(meta.rows);
    if(state.slate===D.meta.slate_date&&state.version===version){
      const changed=state.source?.ok!==meta.ok||state.source?.cached!==meta.cached;
      state={...state,source:meta,published,status:meta.ok===false?'error':state.rows.length?'ready':'empty'};
      if(changed)notify();
      return;
    }
    if(state.requested===version&&state.status==='loading')return inFlight;
    if(state.requested===version&&state.status==='error'&&published===state.published&&Date.now()-state.attemptedAt<60000)return;
    const same=state.slate===D.meta.slate_date;
    const previous=same?state.rows:[];
    state={...state,rows:previous,slate:D.meta.slate_date,observed:same?state.observed:null,source:meta,status:'loading',requested:version,published,attemptedAt:Date.now()};
    const seq=++generation;
    notify();
    if(meta.empty&&meta.rows===0){
      state={...state,rows:[],observed:meta.fetched_at,version,status:meta.ok===false?'error':'empty'};
      notify();return;
    }
    const controller=new AbortController();
    const timeout=setTimeout(()=>controller.abort(),15000);
    const task=(async()=>{
      try{
        const req=await fetch('sportsbook.html?v='+encodeURIComponent(meta.fetched_at)+'&build='+encodeURIComponent(D.meta.generated_at),{cache:'no-store',signal:controller.signal});
        if(!req.ok)throw Error('Reference view unavailable');
        const doc=new DOMParser().parseFromString(await req.text(),'text/html');
        const rows=readRows(doc,D,meta);
        if(seq!==generation)return;
        state={...state,rows,observed:meta.fetched_at,version,status:meta.ok===false?'error':rows.length?'ready':'empty'};
      }catch(e){
        if(seq!==generation)return;
        state={...state,status:'error'};
      }finally{
        clearTimeout(timeout);
        if(seq===generation){inFlight=null;notify();}
      }
    })();
    inFlight=task;return task;
  }
  function expire(){if(count!==activeRows().length)notify();}
  App.reference={ensure,activeRows,find,summary,lineLabel,playerHtml,expire,
    snapshot:()=>({status:state.status,observed:state.observed,count:activeRows().length,source:state.source}),
    readRows};
  setInterval(expire,60000);
})();

