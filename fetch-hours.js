// fetch-hours.js
import fs from 'fs/promises';
import axios from 'axios';

const PLACE_ID = process.env.PLACE_ID;
const API_KEY  = process.env.PLACES_API_KEY;

const toHHMM = (v) => {
  if (v == null) return '';
  const s = String(v).replace(':','').padStart(4,'0');
  return `${s.slice(0,2)}:${s.slice(2,4)}`;
};

function pickHHMM(node) {
  if (!node) return null;
  if (typeof node.time === 'string' && node.time.length >= 3) return node.time;
  const h = node.hour ?? node.hours;
  const m = node.minute ?? node.minutes ?? 0;
  if (Number.isInteger(h)) return `${String(h).padStart(2,'0')}${String(m).padStart(2,'0')}`;
  return null;
}

// 曜日(gday)に一致する営業時間をすべて抽出する
function extractSlots(data, gday) {
const allPeriods = data?.currentOpeningHours?.periods;

if (!Array.isArray(allPeriods)) {
  throw new Error('Current opening hours unavailable');
}
  
  const found = [];
  const seen = new Set();

  for (const p of allPeriods) {
    if (p.open && p.open.day === gday) {
      const s = toHHMM(pickHHMM(p.open));
      const e = toHHMM(pickHHMM(p.close));
      if (s && e) {
        const key = `${s}-${e}`;
        if (!seen.has(key)) {
          found.push({ start: s, end: e });
          seen.add(key);
        }
      }
    }
  }
  return found.sort((a, b) => a.start.localeCompare(b.start));
}

const pad2 = n => String(n).padStart(2,'0');
function localDate(offset, baseUtc = new Date()) {
  return new Date(baseUtc.getTime() + offset * 60000);
}

function statusNow(slots, now) {
  const toNum = s => Number(String(s).replace(':',''));
  const cur = toNum(`${pad2(now.getUTCHours())}:${pad2(now.getUTCMinutes())}`);
  if (slots.length === 0) return '定休日';
  for (const t of slots) {
    if (toNum(t.start) <= cur && cur < toNum(t.end)) return '営業中';
  }
  return '準備中';
}

(async () => {
  try {
    const url = `https://places.googleapis.com/v1/places/${PLACE_ID}`;
    const { data } = await axios.get(url, {
      params: {
        key: API_KEY,
        languageCode: 'ja',
        fields: 'id,displayName,utcOffsetMinutes,regularOpeningHours.periods,currentOpeningHours.periods',
      }
    });

const offset   = data?.utcOffsetMinutes ?? 540;
const localNow = localDate(offset);

const days = Array.from({ length: 7 }, (_, i) => {
  const date = new Date(localNow);
  date.setUTCDate(date.getUTCDate() + i);

  const gDay = date.getUTCDay();
  const slots = extractSlots(data, gDay);

  return {
    date: date.toISOString().slice(0, 10),
    gDay,
    slots
  };
});

const json = {
  fetchedAtLocal: localNow.toISOString(),
  utcOffsetMinutes: offset,
  name: data?.displayName?.text || 'そば処 幸山',
  days,
  today: {
    ...days[0],
    statusNow: statusNow(days[0].slots, localNow)
  },
  tomorrow: days[1]
};

    await fs.writeFile('opening-hours.json', JSON.stringify(json, null, 2), 'utf8');
    console.log('✅ Success: All slots fetched.');
  } catch (e) {
    console.error('❌ Error:', e.message);
    process.exitCode = 1;
  }
})();
