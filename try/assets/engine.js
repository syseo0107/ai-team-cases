// AI 팀 사례 체험: 계산과 자동 검사 코드. n8n 예시 워크플로의 코드를 그대로 옮겼습니다(site/try/gen-engine.mjs 가 만듭니다).
(() => {
'use strict';
const one = (json) => ({ first: () => ({ json }) });
const lib = (() => {
// ── 공통 도구: 작가AI 글을 대상별로 나누고 글자 수를 셉니다(공백·줄바꿈 포함) ──
const norm = (s) => String(s).replace(/[#*_`\[\]{}<>:：]/g, '').replace(/\s+/g, '').trim();
function splitDraft(text, items) {
  const found = {};
  let cur = null;
  for (const line of String(text || '').replace(/\r\n/g, '\n').split('\n')) {
    const isHead = /^\s{0,3}#{1,6}\s+\S/.test(line) || /^\s*\*\*[^*]+\*\*\s*$/.test(line);
    const n = norm(line);
    const hit = isHead ? items.find((i) => norm(i.key) === n) : null;
    if (hit) { cur = hit.key; found[cur] = []; continue; }
    if (/^수정내역/.test(n) || /^\s{0,3}#{1,3}\s+\S/.test(line)) { cur = null; continue; }
    if (cur) found[cur].push(line);
  }
  return items.map((i) => {
    const body = (found[i.key] || []).filter((l) => !/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)).join('\n').trim();
    const chars = [...body].length;
    return { key: i.key, max: i.max || null, body, chars, missing: !body, over: !!(i.max && chars > i.max) };
  });
}
// ── 자동 검사: LLM 이 정확히 하지 못하는 글자 수·금액·점수 대조를 코드가 합니다 ──
const CAUTION = [['보장', /보장/], ['무제한', /무제한/], ['100%', /100\s?(%|퍼센트|프로)/], ['최고', /최고/], ['1위', /(?<!\d)1\s?위/], ['절대', /절대/], ['언제든', /언제든/]];
const UNIT = { 억: 1e8, 천만: 1e7, 백만: 1e6, 십만: 1e5, 만: 1e4, 천: 1e3, 백: 1e2 };
const wonText = (n) => `${n.toLocaleString('en-US')}원`;
// "45,000원", "4만 5천 원", "75만 원", "오만 원" 을 모두 숫자로 바꿉니다.
function amounts(s, bare = true) {
  const out = [];
  const num = (x) => Number(x.replace(/,/g, ''));
  for (const m of s.matchAll(/(?<![\d.,])((?:\d[\d,]*(?:\.\d+)?\s*(?:억|천만|백만|십만|만|천|백)\s*){0,3}(?:\d[\d,]*)?)\s*원(?!칙)/g)) {
    if (!/\d/.test(m[1])) continue;
    let v = 0;
    for (const t of m[1].matchAll(/(\d[\d,]*(?:\.\d+)?)\s*(억|천만|백만|십만|만|천|백)?/g)) v += num(t[1]) * (UNIT[t[2]] || 1);
    out.push({ raw: m[0].trim(), value: Math.round(v) });
  }
  for (const m of s.matchAll(/(?<![가-힣\d])(?<!\d\s)((?:[일이삼사오육칠팔구십백천]*만\s)?[일이삼사오육칠팔구십백천만]*[십백천만])\s*원(?!칙)/g)) {
    let total = 0; let sec = 0; let d = 0;
    for (const c of m[1].replace(/\s/g, "")) {
      const i = '일이삼사오육칠팔구'.indexOf(c);
      if (i >= 0) d = i + 1;
      else if (c === '만') { total += (sec + d || 1) * 1e4; sec = 0; d = 0; } else { sec += (d || 1) * { 십: 10, 백: 100, 천: 1000 }[c]; d = 0; }
    }
    out.push({ raw: m[0].trim(), value: total + sec + d });
  }
  for (const m of s.matchAll(/₩\s*(\d[\d,]*)/g)) out.push({ raw: m[0], value: num(m[1]) });
  for (const m of s.matchAll(/(?<![\d.,:])(\d+(?:\.\d+)?)만(?!\s*(?:\d|원|천|명|개|건|회|자|보))/g)) out.push({ raw: m[0], value: Math.round(Number(m[1]) * 1e4) });
  if (bare) for (const m of s.matchAll(/(?<![\d.,₩])(?<!₩\s)\d{1,3}(?:,\d{3})+(?![\d,]|\s*(?:원|억|만|천))/g)) out.push({ raw: m[0], value: num(m[0]) });
  return out;
}
const sentenceOf = (s, i) => {
  const a = Math.max(s.lastIndexOf('\n', i - 1), s.lastIndexOf('. ', i - 1), s.lastIndexOf('! ', i - 1), s.lastIndexOf('? ', i - 1)) + 1;
  const m = s.slice(i).search(/[.!?](\s|$)|\n/);
  return s.slice(a, m < 0 ? s.length : i + m + 1).trim().slice(0, 120);
};
// 이름표를 실제 이름으로 되돌립니다. 그 글의 주인공 이름표만 되돌리고, 다른 사람의 이름표는 남겨 검사에서 걸리게 합니다.
const restore = (s, item) => (item.label ? s.replace(new RegExp(`\\{\\s*${item.label}\\s*\\}`, 'g'), () => item.as) : s);

function checkDraft(draft, items) {
  return splitDraft(draft, items).map((p, i) => {
    const it = items[i]; const c = it.check || {};
    const body = restore(p.body, it);
    const chars = [...body].length;
    const over = !!(it.max && chars > it.max);
    const fails = []; const cautions = [];
    const name = it.name || it.key;
    if (p.missing) fails.push('글을 찾지 못했습니다. 제목을 글자 그대로 쓰고 그 아래에 글을 씁니다.');
    else {
      if (over) fails.push(`글자 수 초과: ${chars}자, 한도 ${it.max}자 → ${chars - it.max}자 줄이기`);
      if (c.amounts) {
        for (const a of amounts(body, !c.points)) if (!c.amounts.includes(a.value)) fails.push(`허용 목록에 없는 금액: "${a.raw}" (${wonText(a.value)}) → ${c.amounts.length ? `쓸 수 있는 금액은 ${c.amounts.map(wonText).join(', ')}` : '이 글에는 금액을 쓰지 않습니다'}`);
      }
      if (c.points) {
        for (const m of body.matchAll(/((?:\d+(?:\.\d+)?\s*(?:점\s*)?(?:,|·|→|~|과|와)\s*)*)(\d+(?:\.\d+)?)\s*점/g)) {
          for (const n of m[0].match(/\d+(?:\.\d+)?/g)) if (!c.points.includes(Number(n))) fails.push(`기록에 없는 점수: "${n}점" → 쓸 수 있는 점수는 ${[...new Set(c.points)].join(', ')}`);
        }
      }
      if (c.start && !body.startsWith(c.start)) fails.push(`시작 문구 누락: "${c.start}"(으)로 시작해야 하는데 "${body.slice(0, 20)}…"(으)로 시작합니다`);
      for (const [label, re] of c.banned || []) { const m = body.match(new RegExp(re, 'i')); if (m) fails.push(`금지 표현(${label}): "${sentenceOf(body, m.index)}"`); }
      const left = body.match(/\{[^{}\n]*\}/g) || [];
      if (it.label) left.push(...(body.match(new RegExp(`(?<!\\{\\s*)${it.label.replace(/\d+$/, '')}\\d+`, 'g')) || []));
      if (left.length) fails.push(`되돌리지 못한 이름표: ${[...new Set(left)].join(', ')} → 이 글에는 {${it.label || '이름표'}}만 글자 그대로 씁니다`);
      for (const h of c.rows || []) if (!body.split('\n').some((l) => l.replace(/^[\s|*_•-]+/, '').startsWith(h))) fails.push(`항목 누락: "${h}"`);
      for (const [label, re] of CAUTION) { const m = body.match(re); if (m) cautions.push(`"${label}": ${sentenceOf(body, m.index)}`); }
      if (it.label && new RegExp(`\\{\\s*${it.label}\\s*\\}(?!${c.after})`).test(p.body)) cautions.push(`이름표 바로 뒤에 다른 글자가 붙음(받침에 따라 조사가 어색할 수 있음)`);
    }
    return { ...p, name, as: it.as, body, chars, over, fails: [...new Set(fails)], cautions };
  });
}
const lengthLine = (s) => (s.missing ? `${s.key}: 글을 찾지 못함` : `${s.key}: ${s.chars}자${s.max ? ` / 한도 ${s.max}자` : ' (한도 없음)'}`);
const hide = (s, x) => (s.name !== s.key ? x.split(s.as).join(s.key) : x); // AI 에게 줄 때는 다시 이름표로
const failLines = (parts) => parts.flatMap((s) => s.fails.map((x) => `- ${s.key}: ${hide(s, x)}`));
const cautionLines = (parts) => parts.flatMap((s) => s.cautions.map((x) => `- ${s.key}: ${hide(s, x)}`));
function checkNote(parts) {
  const f = failLines(parts); const c = cautionLines(parts);
  return [
    '[코드 자동 검사 결과 · 최신 초안]',
    `글자 수(이름을 되돌린 뒤, 공백과 줄바꿈 포함): ${parts.map(lengthLine).join(', ')}`,
    f.length ? `실패:\n${f.join('\n')}` : '실패 없음: 글자 수, 금액·점수, 시작 문구, 금지어, 이름표를 코드가 확인했습니다.',
    ...(c.length ? [`주의 표현 (약속인지 부정문인지 확인하세요. 약속이면 고쳐야 하고, 부정문이면 괜찮습니다):\n${c.join('\n')}`] : []),
  ].join('\n');
}
// ── 손님이 쓴 글 다루기: 전화번호·이메일을 가리고, 자료라는 표시(<문의>)로 감쌉니다 ──
const maskContact = (s) => String(s ?? '')
  .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[이메일]')
  .replace(/(?<![\d-])(?:\+?82[-.\s]?\(?0?\)?|\(?0)\d{1,2}\)?[-.\s]?\d{3,4}[-.\s]?\d{4}(?!\d)/g, '[전화번호]')
  .replace(/(?<![\d,-])1[568]\d{2}-\d{4}(?![\d원])/g, '[전화번호]');
const plain = (s) => maskContact(s).replace(/[<>]/g, (c) => (c === '<' ? '‹' : '›')); // 꺾쇠를 바꿔 <문의> 표시를 흉내 내지 못하게 합니다
const quoted = (s) => `<문의>\n${plain(s)}\n</문의>`;
return { splitDraft, checkDraft, checkNote, amounts, maskContact, plain, quoted };
})();
const raw = {
gym: {
data() {
// 가상 데이터 — 실제로 쓸 때는 이 노드를 회원 명부 시트 읽기로 바꿉니다. 가게와 회원은 모두 가상입니다.
return [{ json: {
  gym: {
    name: '온핏', plan: '3개월', eventFrom: '2027-01-01', eventTo: '2027-01-31',
    pt: ['첫 회 기구 사용법', '둘째 회 운동 순서 정하기'],
    quiet: '평일 14~17시', firstDay: '20분(걷기 10분 + 기구 2개)', sendAt: '10:00', noSend: '21:00~08:00', max: 120,
  },
  members: [
    { name: '김민준', joined: '2027-01-15', plan: '3개월', total: 0, last7: 0, pt: '미예약' },
    { name: '이서연', joined: '2027-01-12', plan: '3개월', total: 0, last7: 0, pt: '미예약' },
    { name: '박지호', joined: '2027-01-08', plan: '3개월', total: 0, last7: 0, pt: '미예약' },
    { name: '최유진', joined: '2027-01-08', plan: '3개월', total: 3, last7: 3, pt: '미예약' },
    { name: '정하은', joined: '2027-01-01', plan: '3개월', total: 1, last7: 0, pt: '첫 회 완료' },
    { name: '한도현', joined: '2027-01-01', plan: '3개월', total: 0, last7: 0, pt: '미예약' },
  ],
} }];
},
rules($, $input) {
// 규칙 계산 — 등록 뒤 며칠째인지와 출석 횟수로 오늘 할 일을 정합니다. (경과일 = 기준일 − 등록일)
// ── 날짜 도구 (시간대 영향을 받지 않게 날짜 글자만으로 계산) ──
const day = (s, label = '날짜') => {
  const m = String(s).trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  const t = m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : NaN;
  if (!m || new Date(t).getUTCMonth() !== +m[2] - 1) throw new Error(`${label} '${s}' 을(를) 읽지 못했습니다. 2027-01-15 처럼 적어 주세요.`);
  return Math.round(t / 86400000);
};
const iso = (n) => new Date(n * 86400000).toISOString().slice(0, 10);
const withDow = (n) => `${iso(n)}(${'일월화수목금토'[new Date(n * 86400000).getUTCDay()]})`;
const won = (n) => `${n.toLocaleString('en-US')}원`;
const { input } = $('입력 정리').first().json;
const { gym, members } = $input.first().json;
const today = day(input['기준일'], '기준일');

const decide = (d, m) => {
  if (d === 0) return ['환영', `환영 인사와 첫날 ${gym.firstDay} 안내`];
  if (d === 3 && m.total === 0) return ['첫 방문 권유', `한산한 시간(${gym.quiet})을 알려 주며 첫 방문 권유`];
  if (d === 7 && m.last7 === 0) return ['재방문 권유', '부담을 낮춘 재방문 권유'];
  if (d === 7 && m.last7 === 1) return ['요일 정하기', '올 요일 하나 정하기 제안'];
  if (d === 7) return m.pt === '미예약' ? ['칭찬 + PT 첫 회', `출석 칭찬과 무료 PT ${gym.pt[0]} 예약 안내`] : ['칭찬', '출석 칭찬만'];
  if (d === 14 && m.total >= 4) return ['칭찬 + PT 둘째 회', `출석 칭찬과 무료 PT ${gym.pt[1]} 예약 안내`];
  if (d === 14 && m.total >= 1) return ['다시 시작 제안', '20분 루틴으로 다시 시작 제안'];
  if (d === 14) return ['대표 전화', '문자 없이 대표가 직접 전화'];
  return ['없음', '오늘 할 일 없음'];
};

const rows = members.map((m) => {
  const joined = day(m.joined, `${m.name} 등록일`);
  const days = today - joined;
  const [action, detail] = decide(days, m);
  const ptOk = m.plan === gym.plan && joined >= day(gym.eventFrom) && joined <= day(gym.eventTo);
  return { ...m, call: `${m.name.slice(1)}님`, days, action, detail, ptOk };
});
const send = rows.filter((r) => !['대표 전화', '없음'].includes(r.action));
const phone = rows.filter((r) => r.action === '대표 전화');
return [{ json: {
  rows,
  items: send.map((r) => ({ key: r.name, max: gym.max })),
  facts: send.map((r) => ({ key: r.name, text: `- ${r.name} (호칭 ${r.call}) | 등록 ${r.days}일째 | 총 출석 ${r.total}회 | 최근 7일 ${r.last7}회 | 무료 PT ${r.ptOk ? `대상, ${r.pt}` : '대상 아님'} | 오늘 할 일: ${r.detail}${r.total === 0 && r.days > 0 ? " (아직 첫 방문 전이라 '다시'라고 쓰지 않음)" : ''}` })),
  summary: [`기준일 ${withDow(today)}`, ...rows.map((r) => `${r.name}: 등록 ${r.days}일째, 총 ${r.total}회 → ${r.action}`)],
  flags: phone.map((r) => `전화 대상: ${r.name} (문자를 쓰지 않았습니다)`),
  todo: [
    send.length ? `문자 ${send.length}건을 읽어 보고 ${gym.sendAt}에 보내기 (${gym.noSend} 발송 금지): ${send.map((r) => r.name).join(', ')}` : '오늘 보낼 문자 없음',
    phone.length ? `대표가 직접 전화할 회원 ${phone.length}명: ${phone.map((r) => `${r.name} (등록 ${r.days}일째, 출석 0회)`).join(', ')}` : '전화할 회원 없음',
  ],
} }];
},
check(data) {
function won(n) { return `${n.toLocaleString('en-US')}원`; }
const { gym } = data;
const check = () => ({ amounts: [], start: `${gym.name}이에요.`, banned: [['할인', '할인'], ['감량', '감량'], ['kg', 'kg|㎏|킬로']] });
return check;
},
},
flower: {
data() {
// 가상 데이터 — 실제로 쓸 때는 이 노드를 예약 장부 시트 읽기로 바꿉니다. 가게와 예약 현황은 모두 가상입니다.
return [{ json: { shop: {
  name: '오월꽃방',
  prices: { 미니: 25000, 기본: 45000, 풍성: 70000 },
  pickupDates: ['2027-02-12', '2027-02-13', '2027-02-14'], open: '11:00', close: '19:00',
  deadline: '2027-02-10 18:00', perDay: 20,
  booked: { '2027-02-12': 20, '2027-02-13': 14, '2027-02-14': 17 },
  max: 300,
} } }];
},
rules($, $input) {
// 규칙 계산 — 예약 마감, 픽업 기간, 하루 수량, 픽업 시간을 순서대로 확인합니다.
// ── 날짜 도구 (시간대 영향을 받지 않게 날짜 글자만으로 계산) ──
const day = (s, label = '날짜') => {
  const m = String(s).trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  const t = m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : NaN;
  if (!m || new Date(t).getUTCMonth() !== +m[2] - 1) throw new Error(`${label} '${s}' 을(를) 읽지 못했습니다. 2027-01-15 처럼 적어 주세요.`);
  return Math.round(t / 86400000);
};
const iso = (n) => new Date(n * 86400000).toISOString().slice(0, 10);
const withDow = (n) => `${iso(n)}(${'일월화수목금토'[new Date(n * 86400000).getUTCDay()]})`;
const won = (n) => `${n.toLocaleString('en-US')}원`;
// ── 손님이 쓴 글 다루기: 전화번호·이메일을 가리고, 자료라는 표시(<문의>)로 감쌉니다 ──
const maskContact = (s) => String(s ?? '')
  .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[이메일]')
  .replace(/(?<![\d-])(?:\+?82[-.\s]?\(?0?\)?|\(?0)\d{1,2}\)?[-.\s]?\d{3,4}[-.\s]?\d{4}(?!\d)/g, '[전화번호]')
  .replace(/(?<![\d,-])1[568]\d{2}-\d{4}(?![\d원])/g, '[전화번호]');
const plain = (s) => maskContact(s).replace(/[<>]/g, (c) => (c === '<' ? '‹' : '›')); // 꺾쇠를 바꿔 <문의> 표시를 흉내 내지 못하게 합니다
const quoted = (s) => `<문의>\n${plain(s)}\n</문의>`;
const { input } = $('입력 정리').first().json;
const { shop } = $input.first().json;
const clock = (s, label) => {
  const m = String(s).trim().match(/(\d{1,2}):(\d{2})$/);
  if (!m || +m[1] > 23 || +m[2] > 59) throw new Error(`${label} '${s}' 을(를) 읽지 못했습니다. 14:00 처럼 적어 주세요.`);
  return +m[1] * 60 + +m[2];
};
const moment = (s, label) => day(s, label) * 1440 + clock(s, label);

const asked = moment(input['문의 받은 시각'], '문의 받은 시각');
const closed = asked > moment(shop.deadline, '예약 마감');
const want = day(input['희망 날짜'], '희망 날짜');
const wantIso = iso(want);
const inPeriod = shop.pickupDates.includes(wantIso);
const booked = inPeriod ? shop.booked[wantIso] || 0 : null;
const left = inPeriod ? Math.max(0, shop.perDay - booked) : null;
const full = inPeriod && left === 0;
const t = clock(input['희망 시간'], '희망 시간');
const timeOk = t >= clock(shop.open) && t <= clock(shop.close);
const openDays = shop.pickupDates.filter((d) => d !== wantIso).map((d) => ({ date: withDow(day(d)), left: Math.max(0, shop.perDay - (shop.booked[d] || 0)) })).filter((d) => d.left > 0);
const deadlineText = `${withDow(day(shop.deadline))} ${shop.deadline.slice(-5)}`;
const period = `${withDow(day(shop.pickupDates[0]))}~${withDow(day(shop.pickupDates[shop.pickupDates.length - 1]))}`;
const others = openDays.map((d) => `${d.date} ${d.left}건 남음`).join(', ');

const ok = !closed && inPeriod && !full && timeOk;
const result = ok ? '예약 가능' : closed ? '예약 마감 뒤 문의' : !inPeriod ? '픽업 기간 밖' : full ? '그날 마감' : '픽업 시간 밖';
const guide = [];
if (closed) guide.push('예약 마감이 지나 새 예약을 받지 못한다고 안내. 기준표에 다른 방법이 없으므로 대안은 [확인 필요]로 표시');
else {
  if (!inPeriod) guide.push(`픽업 기간(${period}) 안내${others ? `, 가능한 날짜: ${others}` : ''}`);
  if (full) guide.push(`${withDow(want)}은 마감. 대기 명단 등록 가능(취소분이 나오면 순서대로 연락)${others ? `, 다른 날짜: ${others}` : ''}`);
  if (!timeOk) guide.push(`픽업은 ${shop.open}~${shop.close}만 가능하다고 안내`);
  if (ok) guide.push(`예약 가능(${withDow(want)} ${input['희망 시간']}, ${left}건 남음). 전액 계좌이체 선결제로 확정되고 취소는 ${deadlineText}까지라고 안내`);
}
const size = input['크기'] || '미정';
const price = shop.prices[size];
const ledger = ok ? `장부에 가예약으로 올리기: ${withDow(want)} ${input['희망 시간']}, 크기 ${size}${price ? ` ${won(price)}` : ''}, 입금 대기`
  : (!closed && full) ? `손님이 원하면 장부의 대기 명단에 올리기: ${withDow(want)}, 크기 ${size}${price ? ` ${won(price)}` : ''}, 희망 시간 ${input['희망 시간']}${timeOk ? '' : `(범위 밖이라 ${shop.open} 이후로 다시 확인)`}`
  : '장부에 올릴 내용 없음(손님 답을 받은 뒤 결정)';
return [{ json: {
  result, closed, inPeriod, booked, left, full, timeOk, openDays, guide, ledger,
  items: [{ key: '답장', max: shop.max }],
  facts: [
    { text: `- 문의 받은 시각: ${input['문의 받은 시각']} (예약 마감 ${closed ? '지남' : '전'})` },
    { text: `- 희망: ${withDow(want)} ${input['희망 시간']}, 크기 ${size}${price ? `(${won(price)})` : ''}` },
    { text: `- 그날 예약: ${inPeriod ? `${booked}/${shop.perDay}건, ${left}건 남음` : '픽업 기간이 아님'} | 희망 시간: ${timeOk ? '가능' : '범위 밖'}` },
    { text: `- 판정: ${result}` },
    { text: `- 답장에서 안내할 것: ${guide.join(' / ')}` },
    { text: `- 손님 문의(원문):\n${quoted(input['문의 내용'])}` },
  ],
  summary: [`판정: ${result}`, `희망일 ${withDow(want)}: ${inPeriod ? `${booked}/${shop.perDay}건` : '픽업 기간 밖'}`, `희망 시간 ${input['희망 시간']}: ${timeOk ? '가능' : `${shop.open}~${shop.close} 밖`}`, ...(others && !closed ? [`다른 날짜: ${others}`] : [])],
  flags: closed ? ['예약 마감 뒤 문의라 대안을 사람이 정해야 합니다'] : [],
  todo: ['답장을 읽어 보고 [확인 필요] 자리를 채운 뒤 직접 보내기', ledger],
} }];
},
check(data) {
function won(n) { return `${n.toLocaleString('en-US')}원`; }
const { shop } = data;
const check = () => ({ amounts: Object.values(shop.prices) });
return check;
},
},
english: {
data() {
// 가상 데이터 — 실제로 쓸 때는 이 노드를 출석·시험 기록 시트 읽기로 바꿉니다. 학원과 학생은 모두 가상입니다.
return [{ json: {
  school: { name: '리드잉글리시', className: '중1 화·목반', month: '2027년 3월', lessons: 9, tests: 4, max: 350 },
  students: [
    { name: '김하늘', attended: 9, scores: [70, 75, 85, 90], homework: 9, memo: '지문을 소리 내어 읽기 시작함. be동사와 일반동사의 부정문을 섞어 씀.' },
    { name: '이도윤', attended: 7, scores: [80, 60, 65, 55], homework: 4, memo: '결석 뒤 진도 공백이 있음. 수업 중 질문은 적극적임.' },
    { name: '박서아', attended: 9, scores: [95, 90, 95, 100], homework: 8, memo: '단어는 안정적임. 긴 지문은 시간 안에 끝내지 못함.' },
  ],
} }];
},
rules($, $input) {
// 규칙 계산 — 단어 시험 평균과 추이, 과제 제출률, 전화 상담 대상을 정합니다.
const { school, students } = $input.first().json;
const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const fmt = (n) => String(Math.round(n * 10) / 10);
const rows = students.map((s) => {
  const mean = avg(s.scores);
  const diff = avg(s.scores.slice(-2)) - avg(s.scores.slice(0, 2)); // 뒤 2회 평균 − 앞 2회 평균
  const trend = diff >= 10 ? '상승' : diff <= -10 ? '하락' : '유지';
  const absent = school.lessons - s.attended;
  const homeworkRate = Math.round((s.homework / school.lessons) * 100);
  const why = [trend === '하락' && '단어 시험 하락', absent >= 2 && `결석 ${absent}회`, homeworkRate < 60 && `과제 제출률 ${homeworkRate}%`].filter(Boolean);
  return { ...s, mean, diff, trend, absent, homeworkRate, phone: why.length > 0, why };
});
const phone = rows.filter((r) => r.phone);
const sign = (n) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${fmt(Math.abs(n))}`;
return [{ json: {
  rows,
  items: rows.map((r) => ({ key: r.name, max: school.max })),
  facts: rows.map((r) => ({ key: r.name, text: `- ${r.name} | 출석 ${r.attended}/${school.lessons}(결석 ${r.absent}회) | 단어 시험 ${r.scores.join(', ')} | 평균 ${fmt(r.mean)}점 | 추이 ${sign(r.diff)} ${r.trend} | 과제 ${r.homework}/${school.lessons}(${r.homeworkRate}%) | 전화 상담 ${r.phone ? `필요(${r.why.join(', ')})` : '아님'} | 강사 메모: ${r.memo}` })),
  summary: rows.map((r) => `${r.name}: 평균 ${fmt(r.mean)}, ${sign(r.diff)} ${r.trend}, 과제 ${r.homeworkRate}%${r.phone ? ' → 전화 상담' : ''}`),
  flags: phone.map((r) => `전화 대상: ${r.name} 학부모 (${r.why.join(', ')})`),
  todo: [
    `리포트 ${rows.length}건을 읽어 보고 학부모에게 직접 보내기: ${rows.map((r) => r.name).join(', ')}`,
    phone.length ? `이번 주 안에 전화할 학부모 ${phone.length}명: ${phone.map((r) => `${r.name} (${r.why.join(', ')})`).join(', ')}` : '전화할 학부모 없음',
  ],
} }];
},
check(data) {
function won(n) { return `${n.toLocaleString('en-US')}원`; }
const { school } = data;
const check = (item, calc) => {
  const r = calc.rows.find((x) => x.name === item.name); const r1 = (n) => Math.round(n * 10) / 10;
  return { amounts: [], points: [...r.scores, r1(r.mean), r1(Math.abs(r.diff))], start: `${item.name} 학부모님`, banned: [['특강', '특강'], ['등수', '등수'], ['석차', '석차'], ['꼴찌', '꼴찌']] };
};
return check;
},
},
shop: {
data() {
// 가상 데이터 — 실제로 쓸 때는 이 노드를 상품·정책 시트 읽기로 바꿉니다. 스토어와 상품은 모두 가상입니다.
return [{ json: {
  store: {
    name: '담온', product: '스테인리스 텀블러 500ml', price: 19800,
    colors: { 차콜: '판매 중', 올리브: '판매 중', 아이보리: '품절(2027-01-20 재입고 예정)' },
    specs: ['이중 진공', '손잡이 달린 뚜껑', '바닥 지름 7cm'],
    noData: ['보온·보냉 유지 시간', '식기세척기 사용 가능 여부'],
    shipping: 3000, freeFrom: 30000, returnDays: 7, returnFee: 6000, max: 200,
  },
  samples: {
    A: { text: '보온 몇 시간 가나요? 아침 커피가 점심까지 따뜻한지 궁금해요.', received: '' },
    B: { text: '1월 8일에 받았는데 색이 생각과 달라요. 한 번도 안 썼는데 반품되나요?', received: '2027-01-08' },
    C: { text: '뚜껑 손잡이가 깨진 채로 왔어요.', received: '' },
  },
} }];
},
rules($, $input) {
// 규칙 계산 — 받은 날부터 며칠째인지, 문의에 나온 색상의 재고, 사람이 꼭 봐야 하는 문의인지 정합니다.
// ── 날짜 도구 (시간대 영향을 받지 않게 날짜 글자만으로 계산) ──
const day = (s, label = '날짜') => {
  const m = String(s).trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  const t = m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : NaN;
  if (!m || new Date(t).getUTCMonth() !== +m[2] - 1) throw new Error(`${label} '${s}' 을(를) 읽지 못했습니다. 2027-01-15 처럼 적어 주세요.`);
  return Math.round(t / 86400000);
};
const iso = (n) => new Date(n * 86400000).toISOString().slice(0, 10);
const withDow = (n) => `${iso(n)}(${'일월화수목금토'[new Date(n * 86400000).getUTCDay()]})`;
const won = (n) => `${n.toLocaleString('en-US')}원`;
// ── 손님이 쓴 글 다루기: 전화번호·이메일을 가리고, 자료라는 표시(<문의>)로 감쌉니다 ──
const maskContact = (s) => String(s ?? '')
  .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[이메일]')
  .replace(/(?<![\d-])(?:\+?82[-.\s]?\(?0?\)?|\(?0)\d{1,2}\)?[-.\s]?\d{3,4}[-.\s]?\d{4}(?!\d)/g, '[전화번호]')
  .replace(/(?<![\d,-])1[568]\d{2}-\d{4}(?![\d원])/g, '[전화번호]');
const plain = (s) => maskContact(s).replace(/[<>]/g, (c) => (c === '<' ? '‹' : '›')); // 꺾쇠를 바꿔 <문의> 표시를 흉내 내지 못하게 합니다
const quoted = (s) => `<문의>\n${plain(s)}\n</문의>`;
const { input } = $('입력 정리').first().json;
const { store, samples } = $input.first().json;
const sample = samples[(String(input['시험 문의']).match(/^[ABC](?=\s|·|$)/) || [])[0]] || null;
const text = sample ? sample.text : input['문의 내용'];
const received = sample ? sample.received : input['받은 날짜'];
if (!text) throw new Error("'직접 입력'을 골랐으면 문의 내용을 적어 주세요.");

const today = day(input['기준일'], '기준일');
const days = received ? today - day(received, '받은 날짜') : null;
if (days !== null && days < 0) throw new Error('받은 날짜가 기준일보다 뒤입니다.');
const within = days === null ? null : days <= store.returnDays;
const colors = Object.entries(store.colors).filter(([c]) => text.includes(c)).map(([c, s]) => `${c} ${s}`);
const broken = /깨[진졌지져]|파손|불량|고장|찌그러|금이 ?가|흠집|새는|새요|오배송|다른 (상품|색|제품)이? ?(왔|배송)/.test(text);

return [{ json: {
  text, received, days, within, colors, broken,
  items: [{ key: '답변', max: store.max }],
  facts: [
    { text: `- 기준일: ${withDow(today)}` },
    { text: `- 고객 문의(원문):\n${quoted(text)}` },
    { text: `- 받은 날짜: ${received ? `${withDow(day(received))}, ${days}일 지남 → 교환·반품 ${store.returnDays}일 ${within ? '이내' : '지남'}` : '알 수 없음'}` },
    { text: `- 문의에 나온 색상 재고: ${colors.length ? colors.join(', ') : '색상 언급 없음'}` },
    { text: `- 불량·파손·오배송으로 보이는 말: ${broken ? '있음(사람이 한 번 더 확인)' : '없음'}` },
  ],
  summary: [`문의: ${plain(text)}`, received ? `받은 지 ${days}일, ${store.returnDays}일 ${within ? '이내' : '지남'}` : '받은 날짜 없음', ...(colors.length ? [`재고: ${colors.join(', ')}`] : []), ...(broken ? ['불량·파손 문의 → 사람 확인'] : [])],
  flags: broken ? ['⚠️ 사람 확인 필수: 불량·파손 문의입니다'] : [],
  todo: [
    ...(broken ? ['사진을 받아 확인한 뒤 교환 또는 환불을 정하기'] : []),
    '답변을 읽어 보고 스토어 문의란에 직접 올리기',
    ...(/보온|보냉|식기세척기|따뜻|차갑|시원/.test(text) ? [`상품 정보표에 없는 자료를 묻는 문의입니다. 제조사에 확인해 채우기: ${store.noData.join(', ')}`] : []),
  ],
} }];
},
check(data) {
function won(n) { return `${n.toLocaleString('en-US')}원`; }
const { store } = data;
const check = () => ({ amounts: [store.price, store.shipping, store.freeFrom, store.returnFee], start: `안녕하세요, ${store.name}입니다.`, banned: [['숫자+시간', '\\d+\\s*시간']] });
return check;
},
},
studio: {
data() {
// 가상 데이터 — 실제로 쓸 때는 이 노드를 단가표 시트 읽기로 바꿉니다. 스튜디오와 금액은 모두 가상입니다.
return [{ json: { studio: {
  name: '스튜디오 모아',
  prices: { 로고: 600000, 메뉴판: 200000 }, menuSpec: 'A4 양면 1종', bundle: 750000,
  drafts: 2, revisions: 2, extraRevision: 50000,
  days: { 로고: 14, 메뉴판: 7 }, deposit: 0.5, files: ['AI', 'PNG', 'PDF'], excluded: ['인쇄', '간판 제작'], max: 400,
} } }];
},
rules($, $input) {
// 규칙 계산 — 요청 항목을 단가표와 대조해 합계, 계약금, 잔금, 필요한 기간을 냅니다.
const { input } = $('입력 정리').first().json;
const { studio } = $input.first().json;
const won = (n) => `${n.toLocaleString('en-US')}원`;
// ── 손님이 쓴 글 다루기: 전화번호·이메일을 가리고, 자료라는 표시(<문의>)로 감쌉니다 ──
const maskContact = (s) => String(s ?? '')
  .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[이메일]')
  .replace(/(?<![\d-])(?:\+?82[-.\s]?\(?0?\)?|\(?0)\d{1,2}\)?[-.\s]?\d{3,4}[-.\s]?\d{4}(?!\d)/g, '[전화번호]')
  .replace(/(?<![\d,-])1[568]\d{2}-\d{4}(?![\d원])/g, '[전화번호]');
const plain = (s) => maskContact(s).replace(/[<>]/g, (c) => (c === '<' ? '‹' : '›')); // 꺾쇠를 바꿔 <문의> 표시를 흉내 내지 못하게 합니다
const quoted = (s) => `<문의>\n${plain(s)}\n</문의>`;
const asked = [...new Set(String(input['요청 항목']).split(/[,，、·\/\n]/).map((s) => plain(s).trim().slice(0, 30)).filter(Boolean))];
if (!asked.length) throw new Error('요청 항목을 하나 이상 적어 주세요.');
const priced = Object.keys(studio.prices).filter((k) => asked.includes(k));
const separate = asked.filter((k) => !(k in studio.prices));
const bundled = priced.includes('로고') && priced.includes('메뉴판');
const total = bundled ? studio.bundle : priced.reduce((a, k) => a + studio.prices[k], 0);
const deposit = Math.round(total * studio.deposit);
const balance = total - deposit;
const need = priced.reduce((a, k) => a + studio.days[k], 0);
const hope = Number(input['희망 기간(일)']);
if (!Number.isFinite(hope) || hope <= 0) throw new Error('희망 기간은 1 이상의 숫자로 적어 주세요.');
const gap = need - hope;
const gapText = !priced.length ? '별도 견적 뒤 결정' : gap > 0 ? `희망보다 ${gap}일 김` : gap < 0 ? `일정 충분(희망보다 ${-gap}일 짧음)` : '일정 충분(희망 기간과 같음)';
return [{ json: {
  asked, priced, separate, bundled, total, deposit, balance, need, hope, gap,
  items: [{ key: '답장', max: studio.max }, { key: '제안서', max: null }],
  facts: [
    { text: `- 의뢰인: ${plain(input['의뢰인']).slice(0, 40)}` },
    { text: `- 요청 항목: ${asked.join(', ')}` },
    { text: `- 단가표에 있는 항목: ${priced.length ? `${priced.join(', ')}${bundled ? ' (묶음가 적용)' : ''}` : '없음'}` },
    { text: `- 별도 견적 항목(금액을 말하지 않음): ${separate.length ? separate.join(', ') : '없음'}` },
    { text: priced.length ? `- 합계 ${won(total)} | 계약금 ${won(deposit)} | 잔금 ${won(balance)} (부가세 포함)` : '- 합계: 별도 견적 뒤 결정' },
    { text: `- 필요한 기간: ${priced.length ? `계약금 입금일부터 ${need}일` : '별도 견적 뒤 결정'} | 희망 기간: ${hope}일 | ${gapText}` },
    { text: `- 문의(원문):\n${quoted(input['문의 내용'])}` },
  ],
  summary: [priced.length ? `합계 ${won(total)}${bundled ? '(묶음가)' : ''}, 계약금 ${won(deposit)}, 잔금 ${won(balance)}` : '단가표에 있는 항목 없음', `별도 견적: ${separate.join(', ') || '없음'}`, `필요한 기간 ${need}일, 희망 ${hope}일 → ${gapText}`],
  flags: separate.length ? [`별도 견적 항목: ${separate.join(', ')} (금액을 답하지 않았습니다)`] : [],
  todo: ['답장과 제안서를 읽어 보고 [확인 필요] 자리를 채운 뒤 직접 보내기', ...(separate.length ? [`별도 견적 내기: ${separate.join(', ')} (수량과 사양을 받은 뒤)`] : []), ...(priced.length ? [`계약금 ${won(deposit)} 입금을 확인한 뒤 작업 시작`] : [])],
} }];
},
check(data) {
function won(n) { return `${n.toLocaleString('en-US')}원`; }
const { studio } = data;
const check = (item, calc) => ({
  amounts: [...new Set([...Object.values(studio.prices), studio.bundle, studio.extraRevision, ...(calc.priced.length ? [calc.total, calc.deposit, calc.balance] : [])])],
  ...(item.key === '제안서' ? { rows: ['범위', '포함하지 않는 것', '시안과 수정', '일정', '비용', '결제', '전달 파일'] } : {}),
});
return check;
},
}
};
for (const r of Object.values(raw)) {
  r.run = (input, data = r.data()[0].json) => r.rules(() => one({ input }), one(data))[0].json;
  r.item = (key, max, calc, data = r.data()[0].json) => { const it = { key, name: key, max }; return { ...it, check: r.check(data)(it, calc) }; };
}
window.AITEAM = { cases: {}, records: {}, raw, lib };
})();
