// 화면: 입력을 바꾸면 계산과 기록을 다시 그립니다. 방문자가 적은 글은 textContent 로만 넣습니다.
(() => {
'use strict';
const { cases, records, raw } = window.AITEAM;
const id = document.body.dataset.case; if (!id) return;
const C = cases[id];
const $ = (s, r = document) => r.querySelector(s);
const copyOf = (x) => JSON.parse(JSON.stringify(x));
// 날짜가 줄 중간에서 끊기지 않게 묶는다
const nb = (s) => s.split(/(\d{4}-\d{2}-\d{2}(?:\([일월화수목금토]\))?)/).filter(Boolean).map((x) => { if (!/^\d{4}-\d{2}-\d{2}/.test(x)) return x; const n = document.createElement('span'); n.className = 'nb'; n.textContent = x; return n; });
const h = (tag, attrs = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) { if (v === false || v == null) continue; if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else if (k in el && k !== 'list' && typeof v !== 'string') el[k] = v; else el.setAttribute(k, v); }
  el.append(...kids.flat(3).filter((x) => x != null && x !== false).flatMap((x) => (typeof x === 'string' && tag !== 'textarea' ? nb(x) : [x]))); return el;
};
const paras = (s) => String(s).split('\n').filter((l) => l.trim()).map((l) => h('p', {}, l));
const badge = (state) => h('b', { class: `badge ${{ 걸림: 'bad', 주의: 'warn', 통과: 'ok' }[state]}` }, state);
const base = C.calc(C.defaults);
let input = copyOf(C.defaults); let focus = C.focus; let calc = null; let wasOpen = null;

// ── 1 들어온 일 ──
const box = $('[data-role=fields]'); const now = $('[data-role=now]');
function setPreset(p) { input = copyOf(p.input); if (p.focus) focus = p.focus; drawFields(); update(); }
const presetBox = $('[data-role=presets]');
const group = (title, list) => list.length && h('div', { class: 'pg', role: 'group', 'aria-label': title }, h('p', { class: 'label' }, title), h('div', { class: 'chips' }, list.map((p) => h('button', { type: 'button', class: 'chip', 'data-preset': p.id, onclick: () => setPreset(p) }, p.label))));
presetBox.append(...[group('실제 실행 기록이 있는 예시', C.presets.filter((p) => p.record)), group('값만 바꿔 보기', C.presets.filter((p) => !p.record))].filter(Boolean));
$('[data-role=reset]').addEventListener('click', () => { focus = C.focus; setPreset({ input: C.defaults }); });

const intOf = (v) => (String(v).trim() === '' ? NaN : Number(v));
function drawFields() {
  box.replaceChildren();
  if (C.people) {
    const list = input[C.people]; const me = list.find((x) => x.name === focus);
    box.append(h('fieldset', { class: 'who' }, h('legend', { class: 'label' }, id === 'gym' ? '회원 고르기' : '학생 고르기'),
      h('div', { class: 'people' }, list.map((m) => h('label', { class: 'pick' }, h('input', { type: 'radio', name: 'who', value: m.name, checked: m.name === focus, onchange: () => { focus = m.name; drawFields(); update(); $(`input[value="${m.name}"]`, box).focus(); } }), h('span', {}, h('b', {}, m.name), h('small', { 'data-mini': m.name })))))));
    const fix = (k) => { if (id !== 'gym') return; if (k === 'last7' && me.last7 > me.total) me.total = me.last7; if (k === 'total' && me.last7 > me.total) me.last7 = me.total; };
    box.append(h('div', { class: 'steps' }, C.fields.map(([k, label, min, max, step]) => {
      const fid = `f-${k}`;
      const set = (v) => { me[k] = v; fix(k); for (const [x] of C.fields) if (x !== k || document.activeElement !== $(`#f-${x}`)) { const el = $(`#f-${x}`); if (el && !Number.isNaN(me[x])) el.value = me[x]; } update(); };
      const bump = (d) => () => set(Math.min(max, Math.max(min, (Number.isInteger(me[k]) ? me[k] : min) + d)));
      return h('div', { class: 'step' }, h('label', { for: fid }, label), h('div', { class: 'ctl' },
        h('button', { type: 'button', 'aria-label': `${label} 줄이기`, onclick: bump(-step) }, '−'),
        h('input', { id: fid, type: 'number', inputmode: 'numeric', min: String(min), max: String(max), step: '1', value: String(me[k]), oninput: (e) => set(intOf(e.target.value)) }),
        h('button', { type: 'button', 'aria-label': `${label} 늘리기`, onclick: bump(step) }, '+')));
    })));
    return;
  }
  C.form.forEach((f, i) => {
    const fid = `f-${i}`; const set = (v) => { input[f.key] = v; update(); };
    if (f.type === 'choice' || f.type === 'checks') {
      const many = f.type === 'checks'; const picked = many ? input[f.key].split(/,\s*/).filter(Boolean) : [input[f.key]];
      box.append(h('fieldset', { class: 'field' }, h('legend', { class: 'label' }, f.key), h('div', { class: 'opts' }, f.options.map((o) => h('label', { class: 'pick' }, h('input', { type: many ? 'checkbox' : 'radio', name: fid, value: o, checked: picked.includes(o), onchange: () => set(many ? [...box.querySelectorAll(`input[name="${fid}"]:checked`)].map((x) => x.value).join(', ') : o) }), h('span', {}, o))))));
      return;
    }
    const at = { id: fid, name: fid, autocomplete: 'off', oninput: (e) => set(e.target.value) };
    const el = f.type === 'area' ? h('textarea', { ...at, rows: '4', maxlength: '1000' }) : h('input', { ...at, type: f.type, ...(f.type === 'number' ? { inputmode: 'numeric', min: String(f.min), max: String(f.max) } : { maxlength: '60' }), ...(f.placeholder ? { placeholder: f.placeholder } : {}) });
    el.value = input[f.key];
    box.append(h('div', { class: `field${f.type === 'area' ? ' wide' : ''}` }, h('label', { class: 'label', for: fid }, f.key + (f.optional ? ' (선택)' : '')), el));
  });
}

// ── 2 계산 ──
const calcBox = $('[data-role=calc]');
const rowOf = (c, name) => c.rows.find((r) => r.name === name);
function drawCalc() {
  if (C.people) {
    calcBox.replaceChildren(h('ul', { class: 'res' }, calc.rows.map((r) => {
      const p = C.person(r, calc), b = C.person(rowOf(base, r.name), base); const changed = p.head !== b.head;
      return h('li', { class: r.name === focus ? 'on' : null }, h('div', { class: 'l' }, h('b', {}, r.name), h('span', { class: 'v' }, p.head)), h('p', {}, id === 'gym' ? `등록 ${r.days}일째, 총 ${r.total}회, 최근 7일 ${r.last7}회 · ${p.sub}` : p.sub), changed && h('p', { class: 'was' }, `처음 값에서는 ‘${b.head}’`));
    })));
    for (const r of calc.rows) { const el = $(`[data-mini="${r.name}"]`); if (el) el.textContent = C.person(r, calc).head; }
    now.replaceChildren(h('span', {}, `${C.call(focus)}, 지금 결과`), h('b', {}, C.person(rowOf(calc, focus), calc).head));
    return;
  }
  const head = C.head(calc), first = C.head(base);
  calcBox.replaceChildren(h('p', { class: 'big' }, head), head !== first && h('p', { class: 'was' }, `처음 값에서는 ‘${first}’`) || '', h('ul', { class: 'calc' }, C.lines(calc).map((x) => h('li', {}, x))));
  now.replaceChildren(h('span', {}, '지금 결과'), h('b', {}, head));
}

// ── 3 AI 팀이 쓴 글 ──
const aiBox = $('[data-role=ai]');
const src = (r) => h('p', { class: 'src' }, `${r.date} 실행 ${r.id}번 · ${r.status}`);
const msg = (f, title) => h('figure', { class: 'msg' }, h('figcaption', {}, title, h('span', {}, `${f.chars}자${f.max ? ` / 한도 ${f.max}자` : ''}`)), paras(f.text));
const clean = (s) => s.replace(/\*\*/g, '').replace(/`/g, '').replace(/^#+\s*/gm, '').replace(/^(\s*)- /gm, '$1· ');
function planPart(text) { // 방향 원문에서 앞의 두 항목(목표와 독자, 핵심 메시지)만
  const at = text.search(/^#+\s*(?:\d+\.\s*)?\d*\.?\s*목표와 독자/m); const from = at < 0 ? 0 : at;
  const rest = text.slice(from); const end = rest.search(/^#+\s*3\.\s/m);
  return `${clean(end < 0 ? rest.slice(0, 500) : rest.slice(0, end)).trim()}\n…`;
}
function sections(text, r) { // '### 대상' 별로 나눈다. 수정 내역은 싣지 않는다
  return text.split(/^###\s+/m).slice(1).map((s) => { const i = s.indexOf('\n'); const key = s.slice(0, i < 0 ? undefined : i).trim(); return { key, name: r.labels[key] || key, text: i < 0 ? '' : s.slice(i + 1).trim() }; }).filter((s) => !/^수정\s*내역/.test(s.key));
}
const SEV = { major: '중요', minor: '사소' };
const issue = (w) => h('li', {}, h('b', {}, `${SEV[w.severity] || w.severity} · ${w.where}`), h('p', {}, w.problem), h('p', {}, `제안: ${w.suggestion}`));
function review(s, shown, r) {
  const mine = s.issues.filter((w) => { const l = Object.keys(r.labels).filter((k) => `${w.where}${w.problem}`.includes(k)); return !l.length || l.some((k) => shown.includes(r.labels[k])); });
  return [h('p', {}, `판정: ${s.verdict === 'PASS' ? '통과' : '수정 요청'}`), mine.length ? h('ul', { class: 'why' }, mine.map(issue)) : h('p', {}, '지적 없음')];
}
function process(r, shown) {
  const out = []; let prev = {};
  for (const s of r.steps) {
    if (s.kind === '방향') out.push(['기획자AI의 방향 (원문 일부)', paras(planPart(s.text))]);
    else if (s.text) {
      const first = !Object.keys(prev).length; const secs = sections(s.text, r).filter((x) => shown.includes(x.name));
      const diff = secs.filter((x) => prev[x.name] !== x.text); const kept = secs.filter((x) => prev[x.name] === x.text).map((x) => x.name);
      out.push([first ? '작가AI의 초안' : '작가AI가 고친 글', [...diff.flatMap((x) => [r.labels[x.key] || secs.length > 1 ? h('p', { class: 'to' }, x.name) : null, ...paras(x.text)]), kept.length ? h('p', { class: 'note' }, `${kept.join(', ')}: 초안 그대로`) : null, /^###\s+수정\s*내역/m.test(s.text) ? h('p', {}, '…') : null]]);
      prev = Object.fromEntries(sections(s.text, r).map((x) => [x.name, x.text]));
    } else if (s.kind === '자동 검사') out.push([`자동 검사 (코드, ${s.of})`, s.fails.length ? s.fails.map((x) => h('p', {}, `걸림: ${x.replace(/^- /, '')}`)) : [h('p', {}, `통과${s.cautions.length ? `, 주의 ${s.cautions.length}건` : ''}`), ...s.cautions.map((x) => h('p', {}, `주의: ${x.replace(/^- /, '')}`))]]);
    else if (s.verdict) out.push([`검수자AI의 ${s.kind} (원문)`, review(s, shown, r)]);
  }
  const lab = Object.entries(r.labels).filter(([, n]) => shown.includes(n));
  return h('details', { class: 'fold' }, h('summary', {}, '과정 보기'),
    lab.length ? h('p', { class: 'note' }, `AI에는 이름 대신 번호를 넘깁니다. ${lab.map(([k, n]) => `${k}: ${n}`).join(', ')}`) : null,
    h('p', { class: 'note' }, '줄인 곳은 …로 표시했습니다.'),
    h('ol', { class: 'flow' }, out.map(([t, kids]) => h('li', {}, h('h4', {}, t), kids))));
}
const MEMO = { 209: '답변의 ‘따로 측정한 자료가 없어’는 상품 정보표보다 조금 더 나간 표현입니다. 보내기 전에 확인합니다.' };
function matched() { // 지금 입력에 맞는 기록과 글
  if (!C.people) { const rid = C.recordFor(input); const r = rid && records[rid]; return r ? { r, finals: r.final, all: true } : { r: null, finals: [], all: false }; }
  const names = calc.rows.map((x) => x.name); const hit = names.filter((n) => C.recordFor(input, n));
  const r = records[C.presets[0].record];
  return { r: hit.length ? r : null, finals: r.final.filter((f) => hit.includes(f.key)), hit, all: hit.length === names.length };
}
function drawAi(m) {
  const kids = []; const none = (t) => h('p', { class: 'empty' }, t);
  if (C.people) {
    if (m.finals.length) kids.push(src(m.r));
    const order = [focus, ...calc.rows.map((r) => r.name).filter((n) => n !== focus)];
    for (const n of order) {
      const p = C.person(rowOf(calc, n), calc); const f = m.finals.find((x) => x.key === n);
      if (p.state !== 'send') kids.push(h('div', { class: 'msg quiet' }, h('b', {}, C.call(n)), h('p', {}, C.idle[p.state])));
      else if (f) kids.push(msg(f, C.call(n)));
      else kids.push(h('div', { class: 'msg quiet' }, h('b', {}, C.call(n)), none('이 입력으로 실행한 기록은 없습니다.')));
    }
  } else if (m.r) kids.push(src(m.r), ...m.finals.map((f) => msg(f, f.key)));
  else kids.push(h('div', { class: 'msg quiet' }, none('이 입력으로 실행한 기록은 없습니다.')));
  if (m.r && m.finals.length) kids.push(process(m.r, m.finals.map((f) => f.key)));
  aiBox.replaceChildren(...kids);
  const d = $('[data-role=ask]'); const missing = C.people ? calc.rows.some((r) => C.person(r, calc).state === 'send' && !m.finals.some((f) => f.key === r.name)) : !m.r;
  if (missing !== wasOpen) { d.open = missing; wasOpen = missing; }
  $('[data-role=request]').value = C.request(input, calc);
}

// ── 요청문 복사와 열기 ──
const said = $('[data-role=copied]');
async function copy() {
  const t = $('[data-role=request]'); const active = document.activeElement; let ok = false;
  const tmp = h('textarea', { class: 'off', readonly: '', 'aria-hidden': 'true', tabindex: '-1' }); tmp.value = t.value; document.body.append(tmp); tmp.select();
  try { ok = document.execCommand('copy'); } catch { ok = false; } tmp.remove(); active?.focus?.({ preventScroll: true });
  if (!ok) { try { await navigator.clipboard.writeText(t.value); ok = true; } catch { ok = false; } }
  said.textContent = ok ? '요청문을 복사했습니다.' : '복사하지 못했습니다. 아래 요청문을 직접 선택해 복사해 주세요.';
  if (!ok) $('[data-role=showreq]').open = true;
}
const urls = { chatgpt: 'https://chatgpt.com/?q=', claude: 'https://claude.ai/new?q=', gemini: null };
$('[data-role=copy]').addEventListener('click', copy);
for (const b of document.querySelectorAll('[data-open]')) b.addEventListener('click', () => {
  copy(); const k = b.dataset.open; let u = 'https://gemini.google.com/app';
  if (urls[k]) { u = urls[k] + encodeURIComponent($('[data-role=request]').value); if (u.length > 6000) u = urls[k].replace('?q=', ''); }
  window.open(u, '_blank', 'noopener');
});

// ── 4 검수 시험 (n8n 처럼 처음 값으로 검사) ──
const T = records[C.testRecord]; const draft0 = sections(T.badDraft, T).map((s) => s.text)[0];
const ta = $('[data-role=draft]'); const checkBox = $('[data-role=check]'); const judge = $('[data-role=judge]');
function drawCheck() {
  if (!ta.value.trim()) checkBox.replaceChildren(h('p', {}, '초안이 비어 있습니다. 글을 적으면 코드가 바로 검사합니다.'));
  else drawFound();
  drawJudge();
}
function drawFound() {
  const [p] = C.check(ta.value, base); const lines = [...p.fails.map((x) => ['걸림', x]), ...p.cautions.map((x) => ['주의', x])];
  checkBox.replaceChildren(h('p', { class: 'verdict' }, badge(p.state), h('span', {}, `${p.chars}자${p.max ? ` / 한도 ${p.max}자` : ''}`)),
    lines.length ? h('ul', { class: 'found' }, lines.map(([k, x]) => h('li', {}, h('b', { class: k === '걸림' ? 'bad-t' : 'warn-t' }, k), ` ${x}`))) : h('p', {}, '코드가 찾은 문제는 없습니다. 뜻이 맞는지는 검수자AI와 사람이 봅니다.'),
    p.cautions.length ? h('p', { class: 'note' }, '‘주의’는 약속인지 아닌지 코드가 알 수 없어 검수자AI에게 넘깁니다.') : '');
}
function drawJudge() {
  const isRec = ta.value.trim() === draft0; if (judge.dataset.on === String(isRec)) return; judge.dataset.on = String(isRec);
  if (!isRec) { judge.replaceChildren(h('p', { class: 'empty' }, '검수자AI의 판단은 실행 기록이 있는 초안에만 보여 드립니다.')); return; }
  const revs = T.steps.filter((s) => s.verdict); 
  judge.replaceChildren(h('details', { class: 'fold' }, h('summary', {}, `검수자AI의 지적 ${revs[0].issues.length}건과 고친 글 보기`), src(T), h('h4', {}, '1차 검수 지적 (원문)'), h('ul', { class: 'why' }, revs[0].issues.map(issue)), h('h4', {}, '작가AI가 고친 글'), T.final.map((f) => msg(f, f.key)), ...(revs.length > 1 ? [h('h4', {}, `${revs[revs.length - 1].kind} (원문)`), ...review(revs[revs.length - 1], T.final.map((f) => f.key), T)] : [])));
}
ta.value = draft0; ta.addEventListener('input', drawCheck);
$('[data-role=draft-reset]').addEventListener('click', () => { ta.value = draft0; drawCheck(); });

// ── 5 사람이 할 일 ──
const okBox = $('[data-role=approve]'); const done = $('[data-role=done]'); const btn = $('[data-role=ok]');
btn.addEventListener('click', () => { done.textContent = '승인했습니다. 체험판이라 실제로 보내지는 않습니다.'; btn.disabled = true; });
function drawApprove(m) {
  const rec = m.all && m.r ? m.r : null; const check = [...(rec?.toCheck || calc.flags || [])]; const memo = rec && MEMO[rec.id];
  const n = m.finals.length;
  okBox.replaceChildren(h('p', {}, n ? `보낼 글 ${n}건이 기다리고 있습니다: ${m.finals.map((f) => f.key).join(', ')}` : '이 입력으로 쓴 글이 아직 없어, 코드가 정한 할 일만 보여 드립니다.'),
    h('h3', {}, '사람이 확인할 것'), h('ul', { class: 'calc' }, check.length ? check.map((x) => h('li', {}, x)) : h('li', {}, '따로 표시된 것 없음. 보내기 전에 한 번 읽어 봅니다.'), memo ? h('li', {}, memo) : null),
    h('h3', {}, '사람이 할 일'), h('ul', { class: 'todo' }, (rec ? rec.todo : calc.todo).map((x) => h('li', {}, x))));
  btn.disabled = false; done.textContent = '';
}

$('[data-role=hint]').textContent = C.hint;
$('[data-role=rules]').append(...C.rules.map((x) => h('li', {}, x)));
$('[data-role=checks]').textContent = `코드가 보는 것: ${C.checks}.`;
$('[data-role=draft-label]').textContent = C.people ? `${C.call(C.test)} 초안` : `${C.test} 초안`;

// ── 다시 그리기 ──
const err = $('[data-role=error]');
function update() {
  const key = JSON.stringify(input);
  for (const b of presetBox.querySelectorAll('[data-preset]')) b.setAttribute('aria-pressed', String(JSON.stringify(C.presets.find((p) => p.id === b.dataset.preset).input) === key));
  try { calc = C.calc(input); } catch (e) { err.textContent = e.message; now.replaceChildren(h('span', {}, '입력을 확인해 주세요')); document.body.dataset.invalid = '1'; return; }
  err.textContent = ''; delete document.body.dataset.invalid;
  const m = matched(); drawCalc(); drawAi(m); drawApprove(m);
}
drawFields(); update(); drawCheck();
document.documentElement.dataset.ready = '1';
})();
