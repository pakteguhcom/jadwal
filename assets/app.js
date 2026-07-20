// SMPN 4 Cipeundeuy — Jadwal Pelajaran Offline App
(function(){
const D = window.APP_DATA;
const $=(s,r=document)=>r.querySelector(s);
const $$=(s,r=document)=>[...r.querySelectorAll(s)];
const el=(tag,attrs={},...kids)=>{const e=document.createElement(tag);for(const k in attrs){if(k==="class")e.className=attrs[k];else if(k==="style")e.style.cssText=attrs[k];else if(k.startsWith("on"))e.addEventListener(k.slice(2),attrs[k]);else e.setAttribute(k,attrs[k])}kids.flat().forEach(k=>e.append(k?.nodeType?k:document.createTextNode(k)));return e};

// ===== State (persisted) =====
const STORE_KEY="smpn4-jadwal-v2";
const DEFAULTS={
  schedule:JSON.parse(JSON.stringify(D.SCHEDULE)),
  teachers:JSON.parse(JSON.stringify(D.TEACHERS)),
  subjects:JSON.parse(JSON.stringify(D.SUBJECTS)),
  bells:generateBells(D.SCHEDULE),
  settings:{schoolName:"SMP Negeri 4 Cipeundeuy",semester:"Semester 1 · TP 2026/2027",displayMode:"keduanya",pin:"1234",bellsEnabled:true,volume:0.8},
  customSounds:{},
};
let state = load();
function load(){try{const raw=localStorage.getItem(STORE_KEY);if(raw)return JSON.parse(raw);}catch(e){}return JSON.parse(JSON.stringify(DEFAULTS));}
function save(){localStorage.setItem(STORE_KEY,JSON.stringify(state));}
function resetAll(){if(confirm("Reset semua data ke bawaan?")){state=JSON.parse(JSON.stringify(DEFAULTS));save();location.reload();}}

function generateBells(schedule){
  const out=[];
  Object.keys(schedule).forEach(day=>{
    const rows=schedule[day].rows;
    rows.forEach((row,i)=>{
      let kind="ganti",label="",sound="chime-3";
      if(row.kind==="special"){
        if(row.icon==="istirahat"){kind="istirahat";label="Mulai Istirahat";sound="bell-school";}
        else{kind="masuk";label="Mulai "+row.label;sound="gentle";}
      }else{
        const prev=rows[i-1];
        if(i===0||(prev&&prev.kind==="special"&&prev.icon==="istirahat")){kind="masuk-istirahat";label="Masuk Kelas — Jam ke-"+row.period;sound="bell-school";}
        else{kind="ganti";label="Pergantian Jam ke-"+row.period;sound="beep-short";}
      }
      out.push({id:day+"-"+i+"-start",day,time:row.start,kind,label,enabled:true,soundId:sound});
    });
    const last=rows[rows.length-1];
    if(last)out.push({id:day+"-pulang",day,time:last.end,kind:"pulang",label:"Pulang Sekolah",enabled:true,soundId:"chime-3"});
  });
  return out;
}

// ===== Time utils =====
const pad=n=>String(n).padStart(2,"0");
function fmtClock(d){return pad(d.getHours())+":"+pad(d.getMinutes())+":"+pad(d.getSeconds())}
function fmtDate(d){const days=["Minggu","Senin","Selasa","Rabu","Kamis","Jumat","Sabtu"];const mons=["Januari","Februari","Maret","April","Mei","Juni","Juli","Agustus","September","Oktober","November","Desember"];return days[d.getDay()]+", "+d.getDate()+" "+mons[d.getMonth()]+" "+d.getFullYear();}
function parseTime(s){const [h,m]=s.split(".").map(Number);return h*60+m}
function nowMin(d){return d.getHours()*60+d.getMinutes()+d.getSeconds()/60}
function currentDayId(d){const map={1:"senin",2:"selasa",3:"rabu",4:"kamis",5:"jumat"};return map[d.getDay()]||"senin"}

// ===== Audio =====
let audioCtx=null;
function ensureCtx(){if(!audioCtx)audioCtx=new (window.AudioContext||window.webkitAudioContext)();if(audioCtx.state==="suspended")audioCtx.resume();return audioCtx}
function playPattern(pattern,volume){
  const ctx=ensureCtx();
  let t=ctx.currentTime;
  for(let i=0;i<pattern.length;i+=2){
    const freq=pattern[i], dur=(pattern[i+1]||300)/1000;
    if(freq===100){t+=dur;continue}
    const osc=ctx.createOscillator();const g=ctx.createGain();
    osc.frequency.value=freq;osc.type="sine";
    g.gain.setValueAtTime(0,t);
    g.gain.linearRampToValueAtTime(volume,t+0.02);
    g.gain.linearRampToValueAtTime(0,t+dur);
    osc.connect(g).connect(ctx.destination);
    osc.start(t);osc.stop(t+dur+0.05);
    t+=dur;
  }
}
function playSound(soundId){
  const vol=state.settings.volume;
  if(state.customSounds[soundId]){
    const audio=new Audio(state.customSounds[soundId]);audio.volume=vol;audio.play().catch(()=>{});return;
  }
  const preset=D.BELL_PRESETS.find(p=>p.id===soundId)||D.BELL_PRESETS[0];
  playPattern(preset.pattern,vol);
}

// ===== Effective subject (rule for codes 07/08) =====
function computeEffectiveSubjects(rows){
  const map={};
  D.CLASSES.forEach(cls=>{
    let i=0;
    while(i<rows.length){
      const r=rows[i];if(r.kind!=="lesson"){i++;continue}
      const code=r.cells[cls];
      let j=i;
      while(j<rows.length&&rows[j].kind==="lesson"&&rows[j].cells[cls]===code)j++;
      const run=j-i;
      let subj=(state.teachers.find(t=>t.code===code)||{}).subject;
      if(code==="07"){subj=run>=3?"PP":(run===2?"BIND":subj)}
      if(code==="08"){subj=run>=3?"PJOK":(run===2?"BIND":subj)}
      for(let k=i;k<j;k++)map[k+"|"+cls]=subj;
      i=j;
    }
  });
  return map;
}

// ===== Views =====
const app=$("#app");
let route="dashboard", selDay=null, tick=0;

function render(){
  if(route==="dashboard")renderDashboard();
  else if(route==="settings")renderSettings();
}

function iconSvg(name){
  const paths={
    settings:'<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
    bell:'<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
    home:'<path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2h-4v-7h-6v7H5a2 2 0 0 1-2-2z"/>',
    coffee:'<path d="M17 8h1a4 4 0 0 1 0 8h-1"/><path d="M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4z"/><line x1="6" y1="1" x2="6" y2="4"/><line x1="10" y1="1" x2="10" y2="4"/><line x1="14" y1="1" x2="14" y2="4"/>',
    flag:'<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><line x1="4" y1="22" x2="4" y2="15"/>',
    book:'<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>',
    music:'<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
    heart:'<path d="M11 17a5.07 5.07 0 0 1-5-5V6l3-4 4 4-2 2 6 6-2 2-4-4"/>',
    sparkles:'<path d="M12 3l1.9 5.8L20 10l-6.1 1.2L12 17l-1.9-5.8L4 10l6.1-1.2z"/>',
    broom:'<path d="M19.4 4.6l-3-3-8.5 8.5 3 3zM4 21l3.5-8 4 4z"/>',
  };
  return `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${paths[name]||""}</svg>`;
}

function renderHero(){
  const d=new Date();
  return `<div class="hero">
    <div class="hero-row">
      <img src="assets/logo.png" class="hero-logo" alt="Logo">
      <div>
        <div class="hero-title">${state.settings.schoolName}</div>
        <div class="hero-sub">${state.settings.semester} · Kabupaten Bandung Barat</div>
      </div>
      <div class="hero-actions">
        ${route==="dashboard"
          ?`<button class="btn btn-ghost" id="go-settings">${iconSvg("settings")} Pengaturan</button>`
          :`<button class="btn btn-ghost" id="go-home">${iconSvg("home")} Kembali</button>`}
      </div>
    </div>
  </div>`;
}

function renderDashboard(){
  const now=new Date();
  const day=selDay||currentDayId(now);
  const rows=state.schedule[day].rows;
  const nm=nowMin(now);
  const curIdx=rows.findIndex(r=>nm>=parseTime(r.start)&&nm<parseTime(r.end));
  // Next bell
  const todayBells=state.bells.filter(b=>b.day===currentDayId(now)&&b.enabled).map(b=>({...b,tm:parseTime(b.time)})).sort((a,b)=>a.tm-b.tm);
  const nextBell=todayBells.find(b=>b.tm>nm);

  app.innerHTML=`${renderHero()}
  <div class="container">
    <div class="status-grid">
      <div class="card">
        <div class="card-label">Waktu Sekarang</div>
        <div class="clock" id="clock">${fmtClock(now)}</div>
        <div class="clock-date">${fmtDate(now)}</div>
        ${curIdx>=0?`<div class="now-lesson"><div class="now-lesson-title">SEDANG BERLANGSUNG: ${rows[curIdx].kind==="special"?rows[curIdx].label:"Jam ke-"+rows[curIdx].period}</div><div class="now-lesson-time">${rows[curIdx].start} – ${rows[curIdx].end}</div></div>`:""}
      </div>
      <div class="card">
        <div class="card-label">Bel Berikutnya</div>
        <div class="next-time">${nextBell?nextBell.time.replace(".",":"):"—"}</div>
        <div class="next-label">${nextBell?nextBell.label:"Tidak ada bel lagi hari ini"}</div>
        <div class="countdown" id="countdown"></div>
      </div>
      <div class="card">
        <div class="card-label">Status Bel</div>
        <div style="display:flex;align-items:center;gap:10px;margin-top:8px">
          <div style="width:12px;height:12px;border-radius:50%;background:${state.settings.bellsEnabled?"#10b981":"#94a3b8"}"></div>
          <div style="font-weight:700;font-size:18px">${state.settings.bellsEnabled?"AKTIF":"NONAKTIF"}</div>
        </div>
        <button class="btn btn-outline" style="margin-top:12px;width:100%;justify-content:center" id="test-bell">${iconSvg("bell")} Tes Bunyi Bel</button>
      </div>
    </div>
    <div class="day-tabs" id="day-tabs">
      ${D.DAYS.map(dy=>`<button class="day-tab ${dy.id===day?"active":""}" data-day="${dy.id}">${dy.label}</button>`).join("")}
    </div>
    <div class="board"><div class="board-scroll">${renderTable(day,curIdx)}</div></div>
  </div>`;
  bindDashboard(day,now);
}

function renderTable(day,curIdx){
  const rows=state.schedule[day].rows;
  const effective=computeEffectiveSubjects(rows);
  const teacherByCode=Object.fromEntries(state.teachers.map(t=>[t.code,t]));
  const subjectByCode=Object.fromEntries(state.subjects.map(s=>[s.code,s]));
  return `<table><thead><tr>
    <th style="width:52px">Jam</th><th style="width:130px">Waktu</th>
    ${D.CLASSES.map(c=>`<th>Kelas ${c}</th>`).join("")}
  </tr></thead><tbody>
  ${rows.map((r,i)=>{
    const isNow=i===curIdx?"now":"";
    if(r.kind==="special"){
      return `<tr class="special ${r.icon} ${isNow}"><td class="period-col">${r.period||"—"}</td><td class="time-col">${r.start} – ${r.end}</td><td colspan="${D.CLASSES.length}"><div class="special-bar ${r.icon}">${r.label}</div></td></tr>`;
    }
    return `<tr class="${isNow}"><td class="period-col">${r.period}</td><td class="time-col">${r.start} – ${r.end}</td>
    ${D.CLASSES.map(cls=>{
      const tc=r.cells[cls];const t=teacherByCode[tc];const sc=effective[i+"|"+cls];const s=sc?subjectByCode[sc]:(t?subjectByCode[t.subject]:null);
      if(!t||!s)return `<td>—</td>`;
      const mode=state.settings.displayMode;
      const shortName=t.name.split(",")[0];
      return `<td><div class="subject-chip" style="background:${s.bg}">${mode!=="guru"?`<span class="s-short">${s.short}</span>`:""}${mode!=="mapel"?`<span class="s-teach">${shortName}</span>`:""}</div></td>`;
    }).join("")}</tr>`;
  }).join("")}
  </tbody></table>`;
}

function bindDashboard(day,now){
  $("#go-settings").onclick=()=>{route="settings";render()};
  $$("#day-tabs .day-tab").forEach(b=>b.onclick=()=>{selDay=b.dataset.day;render()});
  $("#test-bell").onclick=()=>{ensureCtx();playSound("chime-3");toast("Tes bel dibunyikan")};
}

// ===== Settings =====
let settingsTab="jadwal", pinOk=false, pinInput="";
function renderSettings(){
  if(!pinOk){
    app.innerHTML=`${renderHero()}<div class="container"><div class="card pin-screen">
      <h2 class="section-title">Masuk Pengaturan</h2>
      <p class="section-desc">Masukkan PIN admin untuk melanjutkan.</p>
      <input class="pin-input" id="pin-in" type="password" maxlength="6" placeholder="••••" style="padding:14px;border:1px solid var(--border);border-radius:12px;width:100%">
      <button class="btn btn-primary" id="pin-go" style="margin-top:16px;width:100%;justify-content:center;padding:14px">Buka</button>
    </div></div>`;
    $("#go-home").onclick=()=>{route="dashboard";render()};
    const pin=$("#pin-in");pin.focus();
    const go=()=>{if(pin.value===state.settings.pin){pinOk=true;render()}else{toast("PIN salah");pin.value=""}};
    $("#pin-go").onclick=go;pin.onkeydown=e=>{if(e.key==="Enter")go()};
    return;
  }
  app.innerHTML=`${renderHero()}<div class="container">
    <div class="settings-tabs">
      ${["jadwal","bel","guru","umum"].map(t=>`<button class="settings-tab ${t===settingsTab?"active":""}" data-tab="${t}">${({jadwal:"Editor Jadwal",bel:"Bel Pelajaran",guru:"Guru & Mapel",umum:"Umum"})[t]}</button>`).join("")}
    </div>
    <div id="settings-body"></div>
  </div>`;
  $("#go-home").onclick=()=>{route="dashboard";render()};
  $$(".settings-tab").forEach(b=>b.onclick=()=>{settingsTab=b.dataset.tab;render()});
  renderSettingsBody();
}

function renderSettingsBody(){
  const body=$("#settings-body");
  if(settingsTab==="jadwal")body.innerHTML=renderJadwalEditor();
  else if(settingsTab==="bel")body.innerHTML=renderBellEditor();
  else if(settingsTab==="guru")body.innerHTML=renderTeacherEditor();
  else body.innerHTML=renderUmumEditor();
  bindSettingsBody();
}

function renderJadwalEditor(){
  const day=selDay||"senin";
  return `<div class="card">
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:16px">
      ${D.DAYS.map(dy=>`<button class="day-tab ${dy.id===day?"active":""}" data-editday="${dy.id}" style="flex:0 0 auto">${dy.label}</button>`).join("")}
    </div>
    <p class="section-desc">Isi kode guru (01–13) di setiap sel. Aturan: kode <b>07</b> di 2 jam berturut = B.Indo, 3 jam = P.Pancasila. Kode <b>08</b> di 2 jam = B.Indo, 3 jam = PJOK.</p>
    <div class="board-scroll"><table><thead><tr><th>Jam</th><th>Waktu</th>${D.CLASSES.map(c=>`<th>${c}</th>`).join("")}</tr></thead>
    <tbody>${state.schedule[day].rows.map((r,i)=>{
      if(r.kind==="special")return `<tr><td class="period-col">${r.period||"—"}</td><td class="time-col"><input data-time="${day}|${i}|start" value="${r.start}" style="width:60px">–<input data-time="${day}|${i}|end" value="${r.end}" style="width:60px"></td><td colspan="${D.CLASSES.length}"><input data-label="${day}|${i}" value="${r.label}" style="width:100%"></td></tr>`;
      return `<tr><td class="period-col">${r.period}</td><td class="time-col"><input data-time="${day}|${i}|start" value="${r.start}" style="width:60px">–<input data-time="${day}|${i}|end" value="${r.end}" style="width:60px"></td>${D.CLASSES.map(cls=>`<td class="editor-cell"><input data-cell="${day}|${i}|${cls}" value="${r.cells[cls]||""}" maxlength="2"></td>`).join("")}</tr>`;
    }).join("")}</tbody></table></div>
    <div style="display:flex;gap:10px;margin-top:16px;flex-wrap:wrap">
      <button class="btn btn-primary" id="save-jadwal">Simpan Perubahan</button>
      <button class="btn btn-outline" id="regen-bells">Regenerasi Bel dari Jadwal</button>
      <button class="btn btn-danger" id="reset-jadwal">Reset Jadwal ke Default</button>
    </div>
  </div>`;
}

function renderBellEditor(){
  const day=selDay||"senin";
  const list=state.bells.filter(b=>b.day===day).sort((a,b)=>parseTime(a.time)-parseTime(b.time));
  const soundOpts=[...D.BELL_PRESETS.map(p=>`<option value="${p.id}">${p.label}</option>`),...Object.keys(state.customSounds).map(id=>`<option value="${id}">🎵 ${id}</option>`)].join("");
  return `<div class="card">
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:16px">
      ${D.DAYS.map(dy=>`<button class="day-tab ${dy.id===day?"active":""}" data-editday="${dy.id}" style="flex:0 0 auto">${dy.label}</button>`).join("")}
    </div>
    <div class="field"><label>Unggah Suara Bel Kustom (MP3/WAV/OGG)</label>
      <input type="file" id="upload-sound" accept="audio/*">
      <div class="help-text">File akan disimpan sebagai data URL di browser (localStorage).</div>
    </div>
    ${list.map(b=>`<div class="list-row">
      <input type="checkbox" ${b.enabled?"checked":""} data-bell-en="${b.id}">
      <input value="${b.time}" data-bell-time="${b.id}" style="max-width:80px;font-family:monospace;font-weight:700">
      <input value="${b.label}" data-bell-label="${b.id}" style="flex:2">
      <select data-bell-sound="${b.id}">${soundOpts.replace('value="'+b.soundId+'"','value="'+b.soundId+'" selected')}</select>
      <button class="btn btn-outline" data-bell-play="${b.soundId}">▶</button>
      <button class="del" data-bell-del="${b.id}">Hapus</button>
    </div>`).join("")}
    <div style="display:flex;gap:10px;margin-top:16px">
      <button class="btn btn-primary" id="save-bells">Simpan Bel</button>
      <button class="btn btn-outline" id="add-bell">+ Tambah Bel</button>
    </div>
  </div>`;
}

function renderTeacherEditor(){
  return `<div class="card">
    <h3 class="section-title">Daftar Guru & Mata Pelajaran</h3>
    <p class="section-desc">Kode guru dipakai di sel jadwal. Perubahan langsung tercermin di papan jadwal.</p>
    ${state.teachers.map((t,i)=>`<div class="list-row">
      <span class="tag">${t.code}</span>
      <input value="${t.name}" data-teacher-name="${i}" style="flex:2">
      <select data-teacher-subj="${i}">${state.subjects.map(s=>`<option value="${s.code}" ${s.code===t.subject?"selected":""}>${s.name}</option>`).join("")}</select>
      <button class="del" data-teacher-del="${i}">Hapus</button>
    </div>`).join("")}
    <div style="display:flex;gap:10px;margin-top:16px">
      <button class="btn btn-primary" id="save-teachers">Simpan Guru</button>
      <button class="btn btn-outline" id="add-teacher">+ Tambah Guru</button>
    </div>
  </div>`;
}

function renderUmumEditor(){
  return `<div class="card">
    <h3 class="section-title">Pengaturan Umum</h3>
    <div class="grid-2">
      <div class="field"><label>Nama Sekolah</label><input id="opt-name" value="${state.settings.schoolName}"></div>
      <div class="field"><label>Semester / Tahun</label><input id="opt-sem" value="${state.settings.semester}"></div>
      <div class="field"><label>Mode Tampilan Sel</label>
        <select id="opt-mode">
          <option value="mapel" ${state.settings.displayMode==="mapel"?"selected":""}>Hanya Mata Pelajaran</option>
          <option value="guru" ${state.settings.displayMode==="guru"?"selected":""}>Hanya Nama Guru</option>
          <option value="keduanya" ${state.settings.displayMode==="keduanya"?"selected":""}>Mapel + Guru</option>
        </select>
      </div>
      <div class="field"><label>PIN Admin</label><input id="opt-pin" value="${state.settings.pin}"></div>
      <div class="field"><label>Volume Bel (${Math.round(state.settings.volume*100)}%)</label><input type="range" id="opt-vol" min="0" max="100" value="${state.settings.volume*100}"></div>
      <div class="field"><label>Bel Aktif</label>
        <select id="opt-bells"><option value="1" ${state.settings.bellsEnabled?"selected":""}>Aktif</option><option value="0" ${!state.settings.bellsEnabled?"selected":""}>Nonaktif</option></select>
      </div>
    </div>
    <div style="display:flex;gap:10px;margin-top:16px;flex-wrap:wrap">
      <button class="btn btn-primary" id="save-umum">Simpan</button>
      <button class="btn btn-outline" id="export-json">Ekspor Data (JSON)</button>
      <button class="btn btn-outline" id="import-json">Impor Data</button>
      <button class="btn btn-danger" id="reset-all">Reset Semua</button>
    </div>
    <input type="file" id="import-file" accept="application/json" style="display:none">
  </div>`;
}

function bindSettingsBody(){
  $$("[data-editday]").forEach(b=>b.onclick=()=>{selDay=b.dataset.editday;renderSettingsBody()});

  if(settingsTab==="jadwal"){
    $("#save-jadwal").onclick=()=>{
      $$("[data-cell]").forEach(inp=>{const [d,i,c]=inp.dataset.cell.split("|");state.schedule[d].rows[+i].cells[c]=inp.value.trim().padStart(2,"0")});
      $$("[data-time]").forEach(inp=>{const [d,i,k]=inp.dataset.time.split("|");state.schedule[d].rows[+i][k]=inp.value.trim()});
      $$("[data-label]").forEach(inp=>{const [d,i]=inp.dataset.label.split("|");state.schedule[d].rows[+i].label=inp.value});
      save();toast("Jadwal disimpan");renderSettingsBody();
    };
    $("#regen-bells").onclick=()=>{state.bells=generateBells(state.schedule);save();toast("Bel diperbarui dari jadwal")};
    $("#reset-jadwal").onclick=()=>{if(confirm("Reset jadwal?")){state.schedule=JSON.parse(JSON.stringify(D.SCHEDULE));save();renderSettingsBody();toast("Jadwal di-reset")}};
  }

  if(settingsTab==="bel"){
    $("#upload-sound").onchange=e=>{
      const f=e.target.files[0];if(!f)return;
      const fr=new FileReader();fr.onload=()=>{const id="custom-"+Date.now();state.customSounds[id]=fr.result;save();toast("Suara diunggah: "+id);renderSettingsBody()};fr.readAsDataURL(f);
    };
    $("#save-bells").onclick=()=>{
      $$("[data-bell-en]").forEach(inp=>{const b=state.bells.find(x=>x.id===inp.dataset.bellEn);if(b)b.enabled=inp.checked});
      $$("[data-bell-time]").forEach(inp=>{const b=state.bells.find(x=>x.id===inp.dataset.bellTime);if(b)b.time=inp.value});
      $$("[data-bell-label]").forEach(inp=>{const b=state.bells.find(x=>x.id===inp.dataset.bellLabel);if(b)b.label=inp.value});
      $$("[data-bell-sound]").forEach(inp=>{const b=state.bells.find(x=>x.id===inp.dataset.bellSound);if(b)b.soundId=inp.value});
      save();toast("Bel disimpan");
    };
    $$("[data-bell-play]").forEach(b=>b.onclick=()=>{ensureCtx();playSound(b.dataset.bellPlay)});
    $$("[data-bell-del]").forEach(b=>b.onclick=()=>{state.bells=state.bells.filter(x=>x.id!==b.dataset.bellDel);save();renderSettingsBody()});
    $("#add-bell").onclick=()=>{const day=selDay||"senin";state.bells.push({id:"custom-"+Date.now(),day,time:"07.00",kind:"khusus",label:"Bel Baru",enabled:true,soundId:"chime-3"});save();renderSettingsBody()};
  }

  if(settingsTab==="guru"){
    $("#save-teachers").onclick=()=>{
      $$("[data-teacher-name]").forEach(inp=>state.teachers[+inp.dataset.teacherName].name=inp.value);
      $$("[data-teacher-subj]").forEach(inp=>state.teachers[+inp.dataset.teacherSubj].subject=inp.value);
      save();toast("Guru disimpan");
    };
    $$("[data-teacher-del]").forEach(b=>b.onclick=()=>{state.teachers.splice(+b.dataset.teacherDel,1);save();renderSettingsBody()});
    $("#add-teacher").onclick=()=>{const code=String(state.teachers.length+1).padStart(2,"0");state.teachers.push({code,name:"Guru Baru",subject:"MTK"});save();renderSettingsBody()};
  }

  if(settingsTab==="umum"){
    $("#save-umum").onclick=()=>{
      state.settings.schoolName=$("#opt-name").value;
      state.settings.semester=$("#opt-sem").value;
      state.settings.displayMode=$("#opt-mode").value;
      state.settings.pin=$("#opt-pin").value;
      state.settings.volume=(+$("#opt-vol").value)/100;
      state.settings.bellsEnabled=$("#opt-bells").value==="1";
      save();toast("Pengaturan disimpan");render();
    };
    $("#export-json").onclick=()=>{const blob=new Blob([JSON.stringify(state,null,2)],{type:"application/json"});const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download="jadwal-smpn4.json";a.click();URL.revokeObjectURL(url)};
    $("#import-json").onclick=()=>$("#import-file").click();
    $("#import-file").onchange=e=>{const f=e.target.files[0];if(!f)return;const fr=new FileReader();fr.onload=()=>{try{state=JSON.parse(fr.result);save();toast("Data diimpor");render()}catch(err){toast("File tidak valid")}};fr.readAsText(f)};
    $("#reset-all").onclick=resetAll;
  }
}

// ===== Bell tick =====
let firedBells=new Set();
function tickLoop(){
  const now=new Date();
  // Update clock in-place if on dashboard
  const clk=$("#clock");if(clk)clk.textContent=fmtClock(now);
  // Countdown
  const cd=$("#countdown");
  if(cd){
    const dayId=currentDayId(now);const nm=nowMin(now);
    const next=state.bells.filter(b=>b.day===dayId&&b.enabled).map(b=>({...b,tm:parseTime(b.time)})).sort((a,b)=>a.tm-b.tm).find(b=>b.tm>nm);
    if(next){const diff=(next.tm-nm)*60;const mm=Math.floor(diff/60);const ss=Math.floor(diff%60);cd.textContent="Dalam "+mm+" menit "+pad(ss)+" detik";}
  }
  // Fire bells
  if(state.settings.bellsEnabled){
    const dayId=currentDayId(now);const hh=pad(now.getHours()), mm=pad(now.getMinutes());const timeStr=hh+"."+mm;
    state.bells.forEach(b=>{
      if(b.day!==dayId||!b.enabled)return;
      const key=b.id+"|"+timeStr;
      if(b.time===timeStr&&now.getSeconds()<3&&!firedBells.has(key)){
        firedBells.add(key);
        playSound(b.soundId);
        toast("🔔 "+b.label);
      }
    });
    // Clean up firedBells over 2 minutes old (simple: reset every new minute)
    if(now.getSeconds()===0){
      const stale=[...firedBells].filter(k=>!k.endsWith("|"+timeStr));
      stale.forEach(k=>firedBells.delete(k));
    }
  }
  // Full re-render every minute for row highlighting
  tick++;
  if(now.getSeconds()===0&&route==="dashboard")render();
}
setInterval(tickLoop,1000);

// ===== Toast =====
let toastTimer=null;
function toast(msg){const t=$("#toast");t.textContent=msg;t.classList.add("show");clearTimeout(toastTimer);toastTimer=setTimeout(()=>t.classList.remove("show"),3000)}

// ===== Unlock audio =====
$("#unlock-btn").onclick=()=>{ensureCtx();playPattern([880,150],0.4);$("#unlock-overlay").classList.add("hidden");render()};

render();
})();
