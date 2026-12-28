// 시작: 설정 읽고 첫 화면 띄우기
// 모든 파일이 같은 전역 범위를 씀 (index.html의 순서대로 불러옴: core → trend → tier → units → blitz → traits → collect → start)
'use strict';

// ---------- 시작 ----------
(async () => {
  if (WEB) {
    document.body.classList.add('web');
    [document.querySelector('.tab[data-view="collect"]'), $('f-days'), $('f-patch').closest('label'), $('go-collect'), $('f-merge').closest('label')]
      .forEach((x) => x && x.classList.add('webhide'));
  }
  if (!WEB) $('foot').textContent = '모은 경기를 읽고 계산하는 중이야. 처음 한 번만 조금 걸려…';
  try { META = await ipc.meta(); } catch (e) {
    if (WEB) { document.body.append(el('p', 'webfail', '아직 올라온 데이터가 없어. PC 앱에서 "웹에 올리기"를 먼저 해줘.')); return; }
    throw e;
  }
  LABEL = { ...(META.allLabels || {}) };
  META.platforms.forEach((p) => (LABEL[p.id] = p.label));
  const s = await ipc.getSettings();
  $('key').value = s.apiKey || '';
  $('riot-id').value = s.riotId || '';
  const mp = $('my-plat'); mp.replaceChildren();
  META.platforms.forEach((p) => { const o = document.createElement('option'); o.value = p.id; o.textContent = p.label; mp.append(o); });
  mp.value = s.myPlatform || 'KR';
  $('autostart').checked = s.autoStart !== false;
  renderPlatToggles(s.platforms || []);
  $('c-tier').querySelectorAll('input').forEach((i) => (i.checked = (s.tiers || []).includes(i.value)));
  $('n-players').value = s.playersPerPlatform; $('n-max').value = s.maxNewMatches;
  $('repeat').checked = s.repeat !== false; $('repeat-min').value = s.repeatMinutes || 20;
  updateEta();
  if (!WEB) renderPatchList(META.patches);
  askPatch();
  setSummary(META.summary);
  renderTiles({});
  if (!WEB) { renderDataDir(); renderGh(); }
  await loadStats();
  if (WEB) { webStamp(); return; }
  // 지난번 결과를 먼저 띄웠으면, 경기를 다 읽은 뒤 새 결과로 바꿈
  if (!stats || stats.saved) ipc.ready().then(refreshSummary).then(loadStats);
  if (!META.summary.total) showView('collect');
  if (s.autoStart !== false && s.apiKey) {
    log('앱을 켜서 자동으로 수집을 시작해.');
    $('start').click();
  }
})();
