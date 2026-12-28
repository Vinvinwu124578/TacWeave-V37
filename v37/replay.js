(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const cases = window.V37_CASES;
  const video = $('movie');
  if (!cases?.length) {
    $('error').hidden = false;
    $('error').textContent = 'The replay index is unavailable.';
    return;
  }
  const last = item => item.marks[item.marks.length - 1];
  const name = item => item.category.replace(/\b[a-z]/g, c => c.toUpperCase()) + ' ' + item.index;
  const playback = new Map(cases.map(item => [item.index, item]));
  const getId = () => Number(location.hash.replace('#object-', ''));
  const matches = [];
  const thumbs = [];
  const buttons = new Map();
  let selected, mode = 'time', pending = null, active = -2;
  $('counts').textContent = 'UR5 simulation with TacWeave-Lite · ' + cases.length + ' objects · 8 valid touches each';
  const compare = {
    id: (a,b) => a.index - b.index,
    name: (a,b) => a.category.localeCompare(b.category),
    cd: (a,b) => last(a).cd_mm - last(b).cd_mm,
    f: (a,b) => last(b).f2_pct - last(a).f2_pct,
    duration: (a,b) => a.sim_s - b.sim_s
  };
  function element(tag, value) {
    const el = document.createElement(tag);
    if (value !== undefined) el.textContent = value;
    return el;
  }
  function preview(item, n) {
    const img = element('img');
    img.alt = '';
    img.src = 'media/' + item.index + '-' + n + '.webp';
    img.width = 224;
    img.height = 126;
    return img;
  }
  function navigation() {
    const position = matches.indexOf(selected);
    $('prevCase').disabled = position <= 0;
    $('nextCase').disabled = !matches.length || position + 1 >= matches.length;
  }
  function library() {
    const term = $('filter').value.trim().toLowerCase();
    matches.length = 0;
    matches.push(...cases.filter(item => name(item).toLowerCase().includes(term)).sort(compare[$('order').value]));
    buttons.clear();
    const list = $('library');
    list.replaceChildren();
    $('matches').textContent = matches.length + (matches.length === 1 ? ' object' : ' objects');
    if (!matches.length) list.append(element('p', 'No matching objects.'));
    for (const item of matches) {
      const row = element('button');
      row.type = 'button';
      const desc = element('span');
      desc.append(element('strong', name(item)),
        element('small', 'CD ' + last(item).cd_mm.toFixed(2) + ' mm · ' + item.sim_s.toFixed(1) + ' s'));
      row.append(preview(item, 8), desc);
      row.setAttribute('aria-current', String(item === selected));
      row.addEventListener('click', () => {
        select(item, true);
        if (matchMedia('(max-width:830px)').matches) $('object').scrollIntoView({block:'start'});
      });
      list.append(row);
      buttons.set(item.index, row);
    }
    list.scrollTop = 0;
    navigation();
  }
  function stats(idx) {
    if (idx === active) return;
    active = idx;
    const m = idx < 0 ? last(selected) : selected.marks[idx];
    const table = [
      [idx < 0 ? 'Final mesh' : 'Touch', m.touch + ' / 8'],
      ['CD', m.cd_mm.toFixed(3) + ' mm'],
      ['F-score at 2 mm', m.f2_pct.toFixed(2) + '%'],
      ['Simulation time', m.sim_s.toFixed(2) + ' s']
    ];
    $('metrics').replaceChildren(...table.map(([label,value]) => {
      const entry = element('div');
      entry.append(element('dt',label),element('dd',value));
      return entry;
    }));
    thumbs.forEach((el,n) => el.setAttribute('aria-pressed', String(n === idx)));
  }
  function sync() {
    if (!selected || pending !== null) return;
    $('elapsed').textContent = clock(video.currentTime);
    $('seek').value = video.currentTime;
    let idx = -1;
    selected.marks.forEach((m,i) => { if (video.currentTime + 0.001 >= m[mode]) idx = i; });
    stats(idx);
  }
  function seekTo(t) {
    video.pause();
    $('play').hidden = true;
    if (video.readyState >= 1) video.currentTime = t;
    else pending = t;
  }
  function jump(idx) {
    stats(idx);
    seekTo(selected.marks[idx][mode] + .10);
  }
  function setMode(next) {
    if (mode === next) return;
    mode = next;
    $('contact').setAttribute('aria-pressed', String(mode === 'press'));
    $('update').setAttribute('aria-pressed', String(mode === 'time'));
    if (active >= 0) jump(active);
    else sync();
  }
  function select(item, updateHash) {
    if (!item || item === selected) return;
    video.pause();
    const id = item.index;
    if (selected) buttons.get(selected.index)?.setAttribute('aria-current','false');
    selected = item;
    if (updateHash) {
      const hash = '#object-' + id;
      try { history.pushState(null,'',hash); } catch { location.hash = hash; }
    }
    const row = buttons.get(id);
    if (row) {
      row.setAttribute('aria-current','true');
      const list = $('library');
      const y = row.getBoundingClientRect().top - list.getBoundingClientRect().top;
      if (y < 0 || y + row.offsetHeight > list.clientHeight) list.scrollTop += y - list.clientHeight / 2;
    }
    navigation();
    active = -2;
    pending = null;
    $('error').hidden = true;
    $('play').hidden = false;
    $('object').textContent = name(item);
    document.title = name(item) + ' | V37 active touch';
    $('save').href = 'media/' + id + '.mp4';
    $('save').download = 'V37-' + item.category.replaceAll(' ','-') + '-' + id + '.mp4';
    video.poster = 'media/' + id + '.jpg';
    video.dataset.objectId = id;
    video.src = $('save').href;
    video.setAttribute('aria-label',name(item)+' simulation and reconstruction');
    $('length').textContent = clock(item.duration);
    $('elapsed').textContent = '0:00';
    $('seek').max = item.duration;
    $('seek').value = 0;
    video.load();
    video.dispatchEvent(new Event('replaychange'));
    thumbs.length = 0;
    item.marks.forEach((m,idx) => {
      const el = element('button');
      el.type = 'button';
      el.setAttribute('aria-label', 'Touch ' + m.touch + ', attempt ' + m.attempt);
      el.title = 'Touch ' + m.touch + ' · CD ' + m.cd_mm.toFixed(2) + ' mm · F-score ' + m.f2_pct.toFixed(1) + '%';
      el.append(preview(item,m.touch), element('span',String(m.touch)));
      el.addEventListener('click', () => jump(idx));
      thumbs.push(el);
    });
    $('touches').replaceChildren(...thumbs);
    $('attempts').textContent = item.attempts + ' attempts';
    for (const r of item.rejected) {
      const label = 'Attempt ' + r.attempt + ': ' + r.reason;
      const link = element('button',label);
      link.type = 'button';
      link.title = 'Jump to ' + label.toLowerCase();
      link.addEventListener('click', () => seekTo(r.time + .10));
      $('attempts').append(' · ', Number.isFinite(r.time) ? link : label);
    }
    stats(-1);
  }
  $('filter').addEventListener('input',library);
  $('order').addEventListener('change',library);
  $('prevCase').onclick = () => select(matches[matches.indexOf(selected)-1],true);
  $('nextCase').onclick = () => select(matches[matches.indexOf(selected)+1],true);
  $('contact').onclick = () => setMode('press');
  $('update').onclick = () => setMode('time');
  function clock(duration) {
    return Math.floor(duration/60) + ':' + String(Math.floor(duration % 60)).padStart(2,'0');
  }
  function showState() {
    const running = !video.paused;
    $('theatre').classList.toggle('running',running);
    $('toggle').title = running ? 'Pause' : 'Play';
    $('toggle').setAttribute('aria-label',$('toggle').title);
    if (running) $('play').hidden = true;
  }
  function toggle() {
    if (!video.paused) return video.pause();
    video.play().catch(e => {
      if (e.name !== 'AbortError') video.controls = true;
    });
  }
  video.controls = false;
  $('play').onclick = $('toggle').onclick = video.onclick = toggle;
  $('seek').oninput = () => {
    pending = null;
    video.currentTime = Number($('seek').value);
  };
  $('rate').onchange = () => { video.defaultPlaybackRate = video.playbackRate = Number($('rate').value); };
  $('expand').onclick = async () => {
    if (document.fullscreenElement) return document.exitFullscreen();
    if ($('theatre').requestFullscreen) {
      try { await $('theatre').requestFullscreen(); return; }
      catch { /* iOS also exposes a separate video fullscreen control. */ }
    }
    if (video.webkitEnterFullscreen) video.webkitEnterFullscreen();
    else video.controls = true;
  };
  document.addEventListener('fullscreenchange', () => {
    $('expand').title = document.fullscreenElement ? 'Exit full screen' : 'Full screen';
    $('expand').setAttribute('aria-label',$('expand').title);
  });
  video.addEventListener('play', showState);
  video.addEventListener('pause', showState);
  video.addEventListener('seeking', () => { $('play').hidden = true; });
  video.addEventListener('loadedmetadata', () => {
    if (pending !== null) { video.currentTime = pending; pending = null; }
  });
  video.addEventListener('timeupdate', sync);
  video.addEventListener('seeked', sync);
  video.addEventListener('error', () => {
    $('play').hidden = true;
    $('error').hidden = false;
    $('error').textContent = 'Video unavailable. Check the MP4 download or open this page in a browser with H.264 support.';
  });
  addEventListener('hashchange', () => select(playback.get(getId()) || cases[0],false));
  library();
  select(playback.get(getId()) || cases[0],false);
})();
