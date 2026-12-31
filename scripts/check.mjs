import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import yaml from 'js-yaml';
import { splitEvents, formatEventDate } from '../src/lib/classify.mjs';
import { buildMonthGrid, defaultMonth, eventDays, shortEventName } from '../src/lib/calendar.mjs';
import { eventsFromCsv, loadOfferings, loadRecaps, mergePinnedEvents, parseEventsCsv, parseNewsCsv } from '../src/lib/load.ts';
import {
  eventJsonLd,
  isPromoted,
  ASK_NOTE,
  publishedOnly,
  resolveSignup,
} from '../src/lib/signup.mjs';
import { compactTime } from '../src/lib/schedule.mjs';
import { themeArt } from '../src/lib/theme-art.mjs';
import { venueNote } from '../src/lib/venues.mjs';

const events = yaml.load(fs.readFileSync('src/data/events.yml', 'utf8'), {
  schema: yaml.JSON_SCHEMA,
});
assert.ok(Array.isArray(events) && events.length >= 1, 'events.yml 至少要有一場');

const first = events[0];
assert.equal(first.date, '2026-11-22');
assert.equal(first.startTime, '14:30');
assert.equal(first.endTime, '16:30');
assert.equal(first.doorTime, '14:00');
assert.equal(compactTime(first), '14:30–16:30');
assert.equal(first.schedule, '14:00 開放入場｜14:30 開始｜預計 16:30 結束');
assert.equal(first.timeNote, '結束後可留在現場交流到 17:30');
assert.equal(first.registrationUrl, '');
assert.equal(first.accentColor, '#D9A441');
assert.equal(first.venue, '士林 凹屋珈琲');
assert.equal(first.price, 'NT$1,000／人（店內飲品任選一杯）');
assert.equal(first.capacity, '限額 10 人，確定開課');
assert.equal(first.id, 'osmanthus-tea-room-2026-11');
assert.equal(first.title, '「晚寄的桂花」每月主題調香小聚 #1');
assert.match(
  first.description,
  /茶室：一杯桂花、空氣裡的大吉嶺、溫暖的木桌。那個下午，秋天會悄悄變成冬天。桂花在秋天寄出，到的時候已經是冬天了。/,
);
assert.equal(first.description.includes('季節交接前寄出'), false);
assert.equal(first.description.includes('剛泡好的大吉嶺'), false);
assert.match(first.description, /秋天的桂花到了尾聲，晚了一點寄給妳。/);
assert.match(first.description, /入座先點一杯喜歡的飲品，再開始調香/);
assert.equal(first.description.includes('桂花飲品'), false);
assert.equal(first.description.includes('桂花烏龍'), false);
assert.match(first.takeHome, /10ml/);
assert.match(first.takeHome, /配方卡/);

const forbidden = ['損益', '成本', '利潤', '小樹屋', '天南星', '紅豆杉', '租金', '成團'];
for (const word of forbidden) {
  assert.equal(first.description.includes(word), false, `說明不該出現內部字眼：${word}`);
}

const { upcoming, past } = splitEvents(
  [
    { date: '2026-11-21', startTime: '14:00', title: 'future' },
    { date: '2026-01-01', startTime: '10:00', title: 'old' },
    { date: '2026-10-15', startTime: '09:00', title: 'today' },
  ],
  '2026-10-15',
);
assert.deepEqual(
  upcoming.map((event) => event.title),
  ['today', 'future'],
);
assert.deepEqual(
  past.map((event) => event.title),
  ['old'],
);
assert.equal(formatEventDate('2026-11-21'), '2026年11月21日（六）');
assert.equal(formatEventDate('2026-11-22'), '2026年11月22日（日）');

const moved = splitEvents([{ date: '2026-11-21', startTime: '14:00', title: 'boundary' }], '2026-11-22');
assert.equal(moved.past[0].title, 'boundary');
assert.equal(moved.upcoming.length, 0);

assert.equal(fs.existsSync('src/data/products.csv'), false);
assert.equal(fs.existsSync('src/components/Offerings.astro'), false);

const sheet = eventsFromCsv(
  '標題,日期,開始時間,結束時間,地點,價格,人數,說明,帶走,報名連結,主題色\n測試場,2026-12-01,14:00,16:00,台北,"NT$1,000／人",限額 10 人，確定開課,說明,一瓶,,#D9A441\n',
);
assert.equal(sheet.length, 1);
assert.equal(sheet[0].title, '測試場');
assert.equal(sheet[0].registrationUrl, '');
assert.equal(sheet[0].accentColor, '#D9A441');
assert.equal(eventsFromCsv('not,a,header\nx,y,z\n').length, 0);

const sheetLiveShape = parseEventsCsv(
  '"活動代號","活動名稱","日期","開始時間","結束時間","地點","費用","人數","帶走的東西","報名連結","主題色","活動介紹","備註"\n"id-1","測試場","2026-12-01","14:00","16:00","台北","NT$1,000／人","限額 10 人，確定開課","","","#D9A441","第一段\n\n第二段","忽略"\n',
);
assert.equal(sheetLiveShape.error, null);
assert.equal(sheetLiveShape.events[0].id, 'id-1');
assert.equal(sheetLiveShape.events[0].takeHome, '');
assert.match(sheetLiveShape.events[0].description, /第一段\n\n第二段/);
const freeTime = parseEventsCsv(
  '活動名稱,日期,開始時間,結束時間\n測試場,2026-11-22,"14:00 開放入場｜14:30 開始｜預計 16:30 結束\n結束後可留在現場交流到 17:30",16:15\n',
);
assert.equal(freeTime.error, null);
assert.equal(freeTime.events[0].doorTime, '14:00');
assert.equal(freeTime.events[0].startTime, '14:30');
assert.equal(freeTime.events[0].endTime, '16:30');
assert.equal(freeTime.events[0].schedule, '14:00 開放入場｜14:30 開始｜預計 16:30 結束');
assert.equal(freeTime.events[0].timeNote, '結束後可留在現場交流到 17:30');
const timeColumn = parseEventsCsv('活動名稱,日期,時間\n測試場,2026-12-01,14:00–16:30\n');
assert.equal(timeColumn.error, null);
assert.equal(timeColumn.events[0].startTime, '14:00');
assert.equal(timeColumn.events[0].endTime, '16:30');
assert.equal(timeColumn.events[0].schedule, '');
const badAccent = parseEventsCsv('活動名稱,日期,主題色\n測試場,2026-12-01,#GGG\n');
assert.match(badAccent.error, /主題色/);
assert.equal(eventsFromCsv('活動名稱,日期,主題色\n測試場,2026-12-01,#GGG\n').length, 0);

const newsSheet = parseNewsCsv(
  '日期,標題,內文,連結,圖片連結,顯示,備註\n2026-10-16,較舊,內文,,,"是",忽略\n2026-10-01,隱藏,內文,,,"否",\n2026-10-20,較新,內文,https://postea.cc/events/,,是,\n',
);
assert.equal(newsSheet.error, null);
assert.deepEqual(
  newsSheet.items.map((item) => item.title),
  ['較新', '較舊'],
);
assert.equal(newsSheet.items[0].link, 'https://postea.cc/events/');
assert.match(parseNewsCsv('日期,標題,內文,連結,圖片連結,顯示\n2026-10-16,標題,內文,,,也許\n').error, /顯示/);

const news = yaml.load(fs.readFileSync('src/data/news.yml', 'utf8'), { schema: yaml.JSON_SCHEMA });
assert.equal(news[0].date, '2026-10-16');
assert.equal(news[0].title, '第一場主題小聚「晚寄的桂花」11/22 登場');
assert.match(news[0].body, /2026-11-22（日）/);
assert.match(news[0].body, /14:00 開放入場，14:30 開始，預計 16:30 結束/);
assert.equal(news[0].body.includes('2026-11-21'), false);
assert.equal(news[0].body.includes('16:15'), false);
assert.match(news[0].link, /postea\.cc\/events/);
assert.match(news[0].body, /限額 10 人，確定開課/);
assert.match(news[0].body, /士林 凹屋珈琲。/);
assert.equal(news[0].body.includes('寵物'), false);
assert.match(news[0].body, /NT\$1,000／人（店內飲品任選一杯）/);
assert.equal(news[0].body.includes('桂花飲品'), false);

const theme = fs.readFileSync('src/styles/theme.css', 'utf8');
for (const hex of ['#FAFAFA', '#F2EEEB', '#454545', '#62A297', '#3A7268', '#AF3332', '#66704F', '#D9A441', '#3A2C10']) {
  assert.ok(theme.includes(hex), `theme.css 缺少 ${hex}`);
}
assert.equal(theme.includes('#D4082C'), false);
assert.equal(theme.includes('#545454'), false);
assert.match(theme, /LXGW WenKai TC/);
assert.equal(theme.includes('Noto'), false);
assert.equal(theme.includes('ZCOOL'), false);
const fontLink = fs.readFileSync('src/layouts/Base.astro', 'utf8');
assert.match(fontLink, /family=LXGW\+WenKai\+TC:wght@300;400;700/);
assert.equal(fontLink.includes('Noto'), false);
assert.equal(fontLink.includes('ZCOOL'), false);
assert.equal(fontLink.includes('Postéa'), false);
assert.match(fontLink, /sameAs: \[site\.instagram, site\.xUrl\]/);
assert.equal(fontLink.includes('lineUrl'), false);

const site = yaml.load(fs.readFileSync('src/data/site.yml', 'utf8'), { schema: yaml.JSON_SCHEMA });
assert.equal(site.wordmark, 'POSTÈA');
assert.equal(site.name, 'Postèa 香語所');
assert.equal(site.instagram, 'https://www.instagram.com/postea.scent/');
assert.equal(site.instagramHandle, 'postea.scent');
assert.equal(site.instagramDm, 'https://ig.me/m/postea.scent');
assert.equal(site.xUrl, 'https://x.com/postea_scent');
assert.equal(site.xHandle, 'postea_scent');
assert.equal(Object.hasOwn(site, 'lineUrl'), false);
assert.equal(Object.hasOwn(site, 'lineId'), false);
assert.equal(site.sheetId, '1VIyh9mh76vbfhPye9M4UE1KYYs0ORjj-hxTGaeFwiGg');

const offerings = yaml.load(fs.readFileSync('src/data/offerings.yml', 'utf8'), {
  schema: yaml.JSON_SCHEMA,
});
assert.equal(offerings.explore.title, '調香探索與體驗');
assert.equal(offerings.explore.subtitle, '為你一個人調的香');
assert.match(offerings.explore.body, /或一瓶 50ml 空間噴霧/);
assert.deepEqual(
  offerings.explore.prices.map((price) => price.label),
  ['一對一', '兩人同行', '三至四人同行'],
);
assert.deepEqual(
  offerings.explore.prices.map((price) => price.amount),
  ['2,000', '1,800', '1,600'],
);
assert.equal(offerings.explore.duration, '約 1.5 至 2 小時');
assert.equal(offerings.explore.sprayVolume, '50ml');
assert.equal(offerings.explore.cta, '');
assert.equal(offerings.explore.href, '');
assert.equal(offerings.gathering.title, '每月主題調香');
assert.equal(offerings.gathering.prices[0].label, '每人');
assert.equal(offerings.gathering.prices[0].amount, '1,000');
assert.equal(offerings.gathering.prices[0].note, '店內飲品任選一杯');
assert.equal(offerings.gathering.takeHome, '10ml 主題香水');
assert.equal(offerings.gathering.cta, '看本月主題');
assert.equal(offerings.gathering.href, '/events');
assert.ok(offerings.gathering.tags.includes('限額 10 人，確定開課'));
assert.equal(offerings.choose.title, '怎麼選？');
assert.match(offerings.choose.paragraphs[0], /選每月主題調香。/);
assert.match(offerings.choose.paragraphs[1], /選調香探索與體驗。/);
assert.equal(JSON.stringify(offerings).includes('待補'), false);
assert.equal(JSON.stringify(offerings).includes('＿'), false);
const loadedOfferings = loadOfferings();
assert.equal(loadedOfferings.explore.takeHome, '30ml 淡香水或 50ml 空間噴霧（二選一）');
assert.equal(loadedOfferings.explore.duration, '約 1.5 至 2 小時');
assert.equal(loadedOfferings.gathering.takeHome, '10ml 主題香水');
assert.equal(loadedOfferings.explore.takeHome.includes('＿'), false);
assert.equal(loadedOfferings.explore.prices.length, 3);
const experiences = fs.readFileSync('src/pages/experiences.astro', 'utf8');
assert.match(experiences, /私訊 IG 預約/);
assert.match(experiences, /私訊 X 預約/);
assert.match(experiences, /site\.instagramDm/);
assert.equal(experiences.includes('LINE'), false);
assert.match(experiences, /calendar-blank/);
assert.match(experiences, /為自己調一支香/);
assert.equal(experiences.includes('\u7232'), false);
assert.equal(fs.readFileSync('src/pages/admin/index.astro', 'utf8').includes('noindex'), true);
assert.equal(fs.readFileSync('src/components/Header.astro', 'utf8').includes('/admin'), false);
assert.match(experiences, /兩個人一起調/);
assert.match(experiences, /補香/);
assert.match(experiences, /href="\/book\/\?plan=solo"/);
assert.match(experiences, /href="\/gifts\/\?plan=solo"/);
assert.equal(experiences.includes('LINE'), false);
assert.equal(/#[\w-]+/.test(experiences), false);
for (const file of ['README.md', 'src/pages/experiences.astro', 'src/pages/index.astro', 'docs/維護說明.md']) {
  const text = fs.readFileSync(file, 'utf8');
  for (const retired of ['$1500', '$2500', '香遇淡香水', '香信', '香遇空間噴霧', '保養油', '＿＿']) {
    assert.equal(text.includes(retired), false, `${file} 仍有舊價目：${retired}`);
  }
}

assert.equal(shortEventName(first.title), '晚寄的桂花');
const november = buildMonthGrid(2026, 11);
assert.equal(november[0], 1);
assert.equal(november[20], 21);
assert.equal(defaultMonth([{ date: '2026-11-21' }], '2026-10-15'), '2026-11');
assert.equal(fs.existsSync('src/pages/posters.astro'), false);
assert.equal(fs.existsSync('src/pages/events.astro'), false);
assert.equal(fs.existsSync('src/data/posters.yml'), false);
const header = fs.readFileSync('src/components/Header.astro', 'utf8');
assert.equal(header.includes('文宣'), false);
assert.match(header, /aria-label="選單"/);
assert.match(header, /name="list"/);
assert.match(header, /calendar-blank/);
assert.match(header, /newspaper/);
assert.match(header, /最新消息/);
assert.ok(fs.existsSync('src/pages/news/index.astro'));
const workflow = fs.readFileSync('.github/workflows/pages.yml', 'utf8');
assert.match(workflow, /cron: '7 22 \* \* \*'/);
assert.equal(workflow.includes("cron: '30 16 * * *'"), false);
assert.match(workflow, /workflow_dispatch/);
const css = fs.readFileSync('src/styles/global.css', 'utf8');
assert.match(css, /details\.menu::details-content/);

const at = (iso) => new Date(iso);
const session = {
  id: 'osmanthus-tea-room-2026-11',
  title: '晚寄的桂花',
  date: '2026-11-22',
  startTime: '14:30',
  endTime: '16:30',
  doorTime: '14:00',
  schedule: '14:00 開放入場｜14:30 開始｜預計 16:30 結束',
  timeNote: '結束後可留在現場交流到 17:30',
  venue: '士林 凹屋珈琲',
  price: 'NT$1,000／人（店內飲品任選一杯）',
  capacity: '限額 10 人，確定開課',
  registrationUrl: '',
};
assert.equal(resolveSignup(session, at('2026-10-16T12:00:00+08:00')).status, '即將開放');
assert.equal(resolveSignup(session, at('2026-10-16T12:00:00+08:00')).action, 'ask');
assert.equal(resolveSignup(session, at('2026-10-16T12:00:00+08:00')).openLabel, '開放時間待公布');
assert.equal(resolveSignup({ ...session, signupStatus: '已取消' }, at('2026-12-01T12:00:00+08:00')).status, '已取消');
assert.equal(resolveSignup(session, at('2026-11-22T16:30:00+08:00')).status, '已結束');
assert.equal(resolveSignup(session, at('2026-11-22T14:30:00+08:00')).status, '報名截止');
assert.equal(resolveSignup(session, at('2026-11-22T14:29:00+08:00')).status, '即將開放');
const openWindow = {
  signupStatus: '報名中',
  signupOpen: '2026-11-01 10:00',
  signupClose: '2026-11-21 12:00',
};
assert.equal(
  resolveSignup({ ...session, ...openWindow, signupMethod: '表單' }, at('2026-11-10T12:00:00+08:00')).status,
  '即將開放',
);
assert.equal(
  resolveSignup(
    { ...session, ...openWindow, signupMethod: '表單', registrationUrl: 'https://forms.gle/abc' },
    at('2026-11-10T12:00:00+08:00'),
  ).action,
  'form',
);
const lineOnly = resolveSignup(
  { ...session, ...openWindow, signupMethod: 'LINE' },
  at('2026-11-10T12:00:00+08:00'),
);
assert.equal(lineOnly.status, '即將開放');
assert.equal(lineOnly.action, 'ask');
const lineWithForm = resolveSignup(
  { ...session, ...openWindow, signupMethod: 'LINE', registrationUrl: 'https://forms.gle/abc' },
  at('2026-11-10T12:00:00+08:00'),
);
assert.equal(lineWithForm.status, '報名中');
assert.equal(lineWithForm.action, 'form');
const osmanthusWindow = {
  signupStatus: '報名中',
  signupOpen: '2026-10-27 12:00',
  signupClose: '2026-11-19 23:59',
  registrationUrl: 'https://forms.gle/abc',
};
const beforeNoon = resolveSignup({ ...session, ...osmanthusWindow }, at('2026-10-27T06:07:00+08:00'));
assert.equal(beforeNoon.status, '即將開放');
assert.equal(beforeNoon.action, 'ask');
assert.equal(beforeNoon.openLabel, '報名開放時間：2026年10月27日 12:00');
assert.equal(beforeNoon.closeLabel, '');
assert.equal(resolveSignup({ ...session, ...osmanthusWindow }, at('2026-10-27T12:00:00+08:00')).action, 'form');
const osmanthusOpen = resolveSignup({ ...session, ...osmanthusWindow }, at('2026-10-27T12:01:00+08:00'));
assert.equal(osmanthusOpen.status, '報名中');
assert.equal(osmanthusOpen.closeLabel, '報名截止：11/19（四）23:59');
assert.equal(lineWithForm.closeLabel, '報名截止：11/21（六）12:00');
const dateOnlyClose = resolveSignup(
  {
    ...session,
    signupStatus: '報名中',
    signupOpen: '2026-11-01',
    signupClose: '2026-11-19',
    registrationUrl: 'https://forms.gle/abc',
  },
  at('2026-11-10T12:00:00+08:00'),
);
assert.equal(dateOnlyClose.closeLabel, '報名截止：11/19（四）23:59');
const noClose = resolveSignup(
  {
    ...session,
    signupStatus: '報名中',
    signupOpen: '2026-11-01 10:00',
    registrationUrl: 'https://forms.gle/abc',
  },
  at('2026-11-10T12:00:00+08:00'),
);
assert.equal(noClose.status, '報名中');
assert.equal(noClose.closeLabel, '');
const clampedClose = resolveSignup(
  {
    ...session,
    signupStatus: '報名中',
    signupOpen: '2026-11-01 10:00',
    signupClose: '2026-11-22 18:00',
    registrationUrl: 'https://forms.gle/abc',
  },
  at('2026-11-22T15:00:00+08:00'),
);
assert.equal(clampedClose.status, '報名中');
assert.equal(clampedClose.closeLabel, '報名截止：11/22（日）16:30');
assert.equal(
  resolveSignup({ ...session, signupStatus: '已額滿' }, at('2026-11-10T12:00:00+08:00')).status,
  '即將開放',
);
assert.equal(
  resolveSignup(
    { ...session, signupStatus: '已額滿', signupOpen: '2026-12-01' },
    at('2026-10-16T12:00:00+08:00'),
  ).status,
  '即將開放',
);
assert.equal(
  resolveSignup(
    { ...session, signupStatus: '已額滿', signupOpen: '2026-11-01', signupClose: '2026-11-21 13:00' },
    at('2026-11-10T12:00:00+08:00'),
  ).status,
  '已額滿',
);
assert.equal(
  resolveSignup(
    { ...session, signupStatus: '報名中', signupOpen: '2026-11-01', registrationUrl: 'https://forms.gle/abc' },
    at('2026-10-16T12:00:00+08:00'),
  ).status,
  '即將開放',
);
assert.equal(resolveSignup({ ...session, signupStatus: '也許' }, at('2026-10-16T12:00:00+08:00')).status, '即將開放');
assert.equal(
  resolveSignup(
    {
      ...session,
      signupStatus: '報名中',
      signupOpen: '2026-11-01',
      signupClose: '2026-11-22 18:00',
      registrationUrl: 'https://forms.gle/abc',
    },
    at('2026-11-22T17:00:00+08:00'),
  ).status,
  '已結束',
);
assert.equal(
  resolveSignup(
    {
      ...session,
      signupStatus: '報名中',
      signupOpen: '2026-11-01',
      signupClose: '2026-11-20 18:00',
      registrationUrl: 'https://forms.gle/abc',
    },
    at('2026-11-20T18:00:00+08:00'),
  ).status,
  '報名截止',
);
assert.equal(isPromoted({ ...session, signupStatus: '已取消' }, at('2026-10-16T12:00:00+08:00')), false);
assert.equal(isPromoted(session, at('2026-10-16T12:00:00+08:00')), true);
assert.match(ASK_NOTE, /私訊不代表報名完成/);
const signupView = fs.readFileSync('src/components/SignupActions.astro', 'utf8');
assert.match(signupView, /前往報名/);
assert.match(signupView, /在新視窗開啟報名表/);
assert.match(signupView, /這個按鈕會前往外部報名頁面/);
assert.match(signupView, /私訊 IG 詢問/);
assert.match(signupView, /私訊 X 詢問/);
assert.match(signupView, /ASK_NOTE/);
assert.match(signupView, /closeLabel/);
assert.equal(signupView.includes('LINE'), false);
const about = fs.readFileSync('src/pages/about.astro', 'utf8');
assert.match(about, /Instagram、X 的私訊方式/);
assert.match(about, /私訊 IG 詢問/);
assert.equal(about.includes('LINE'), false);

function filesUnder(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...filesUnder(full));
    else out.push(full);
  }
  return out;
}
const bannedLine = ['line.me', '144eqxql', 'LINE 詢問', '用 LINE', '開啟 LINE', 'lineUrl', 'lineId'];
for (const file of [...filesUnder('src'), ...filesUnder('docs'), 'README.md']) {
  const text = fs.readFileSync(file, 'utf8');
  for (const token of bannedLine) {
    assert.equal(text.includes(token), false, `${file} 仍有 ${token}`);
  }
}

const optionalSheet = parseEventsCsv(
  '活動名稱,日期,發布狀態,報名狀態,報名開放時間,報名截止時間,報名方式\n公開場,2026-12-01,公開,報名中,下週三,不是時間,LINE\n草稿場,2026-12-02,草稿,,,,\n空白場,2026-12-03,,,,,\n',
);
assert.equal(optionalSheet.error, null);
assert.equal(optionalSheet.events[0].signupOpen, '下週三');
assert.equal(resolveSignup(optionalSheet.events[0], at('2026-10-16T12:00:00+08:00')).status, '即將開放');
assert.deepEqual(
  publishedOnly(optionalSheet.events).map((event) => event.title),
  ['公開場', '空白場'],
);
assert.equal(publishedOnly([{ title: '秘密', publishStatus: '秘密' }]).length, 1);
const detailLd = eventJsonLd(session, { siteUrl: 'https://postea.cc', name: 'Postèa 香語所' }, at('2026-10-16T12:00:00+08:00'));
assert.equal(detailLd.url, 'https://postea.cc/events/osmanthus-tea-room-2026-11/');
assert.equal(detailLd.startDate, '2026-11-22T14:30:00+08:00');
assert.equal(detailLd.doorTime, '2026-11-22T14:00:00+08:00');
assert.equal(detailLd.endDate, '2026-11-22T16:30:00+08:00');
assert.equal(JSON.stringify(detailLd).includes('streetAddress'), false);
assert.equal(detailLd.offers, undefined);
const selling = eventJsonLd(
  { ...session, ...openWindow, signupMethod: '表單', registrationUrl: 'https://forms.gle/abc' },
  { siteUrl: 'https://postea.cc' },
  at('2026-11-10T12:00:00+08:00'),
);
assert.equal(selling.offers.url, 'https://forms.gle/abc');
assert.equal(selling.offers.price, '1000');
const lineSelling = eventJsonLd(
  { ...session, ...openWindow, signupMethod: 'LINE', registrationUrl: 'https://forms.gle/abc' },
  { siteUrl: 'https://postea.cc' },
  at('2026-11-10T12:00:00+08:00'),
);
assert.equal(lineSelling.offers.url, 'https://forms.gle/abc');
assert.equal(
  eventJsonLd(
    { ...session, ...openWindow, signupMethod: 'LINE' },
    { siteUrl: 'https://postea.cc' },
    at('2026-11-10T12:00:00+08:00'),
  ).offers,
  undefined,
);
const place = venueNote(session.venue);
assert.equal(place.address, '台北市士林區中山北路五段 505 巷 44 弄 2 號');
assert.equal(place.transit, '捷運士林站 2 號出口，步行約 1–3 分鐘');
assert.equal(place.mapUrl, 'https://maps.app.goo.gl/KLmqCZhYWMfzdTNSA');
assert.equal(place.pet, undefined);
assert.equal(place.petCare, undefined);
assert.deepEqual(
  place.photos.map((photo) => photo.alt),
  ['凹屋珈琲的長桌', '凹屋珈琲的沙發角落'],
);
for (const photo of place.photos) {
  const file = fs.readFileSync(`public${photo.src}`);
  assert.ok(file.length < 300 * 1024, `${photo.src} 超過 300KB`);
  assert.equal(file.includes(Buffer.from('Exif')), false, `${photo.src} 仍有 Exif`);
  assert.equal(file.includes(Buffer.from('GPS')), false, `${photo.src} 仍有 GPS`);
}
assert.equal(venueNote('台北市區')?.photos, undefined);
assert.equal(venueNote('台北市區'), null);
assert.equal(JSON.stringify(detailLd).includes('505 巷'), false);

const art = themeArt({ id: 'osmanthus-tea-room-2026-11', title: '晚寄的桂花' });
assert.equal(art.alt, '晚寄的桂花 No. 01 主題郵票');
assert.equal(art.cover.width, 1600);
assert.equal(art.cover.height, 1000);
assert.equal(art.simple.width, 160);
assert.equal(art.shareWidth, 1200);
assert.equal(art.shareHeight, 630);
for (const file of [
  art.cover.src,
  art.share,
  art.simple.src,
  ...art.cover.webp.map(([src]) => src),
  ...art.cover.png.map(([src]) => src),
  ...art.simple.webp.map(([src]) => src),
  ...art.simple.png.map(([src]) => src),
]) {
  assert.ok(fs.existsSync(`public${file}`), `缺少主題圖 ${file}`);
}
const coverSheet = parseEventsCsv('活動名稱,日期,封面圖\n測試場,2026-12-01,https://postea.cc/cover.png\n');
assert.equal(coverSheet.error, null);
assert.equal(coverSheet.events[0].coverImage, 'https://postea.cc/cover.png');
assert.equal(themeArt(coverSheet.events[0]).custom, 'https://postea.cc/cover.png');
const badCover = parseEventsCsv('活動名稱,日期,封面圖\n測試場,2026-12-01,不是網址\n');
assert.equal(badCover.error, null);
assert.equal(themeArt({ id: 'osmanthus-tea-room-2026-11', coverImage: '不是網址' }).share.endsWith('share.png'), true);

const bannedPhrases = [`滿 ${4} 人`, `4–${10} 人`, `4-${10} 人`, `未滿 ${4} 人`];
function collectText(dir, acc = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.git') continue;
    const full = `${dir}/${entry.name}`;
    if (entry.isDirectory()) collectText(full, acc);
    else if (/\.(astro|yml|yaml|md|mjs|ts|css|html)$/.test(entry.name)) acc.push(full);
  }
  return acc;
}
for (const file of [...collectText('src'), ...collectText('docs'), ...collectText('content'), ...collectText('scripts'), 'README.md']) {
  const text = fs.readFileSync(file, 'utf8');
  for (const phrase of bannedPhrases) {
    assert.equal(text.includes(phrase), false, `${file} 仍有最低人數寫法`);
  }
}
for (const file of [...collectText('src'), ...collectText('docs'), ...collectText('content'), 'README.md']) {
  const text = fs.readFileSync(file, 'utf8');
  assert.equal(text.includes('15:23'), false, `${file} 不該出現 15:23`);
  assert.equal(text.includes('小雪'), false, `${file} 不該出現小雪`);
  assert.equal(text.includes('桂花飲品'), false, `${file} 不該出現桂花飲品`);
  assert.equal(text.includes('含一杯飲品'), false, `${file} 不該出現含一杯飲品`);
}
for (const file of ['src/pages/about.astro', 'src/pages/experiences.astro', 'src/data/site.yml', 'src/components/EventDetail.astro']) {
  assert.equal(fs.readFileSync(file, 'utf8').includes('TODO'), false, `${file} 仍有待辦字樣`);
}
assert.equal(fs.readFileSync('src/pages/experiences.astro', 'utf8').includes('studio-table'), false);
assert.equal(site.about.includes('TODO'), false);

assert.equal(fs.readFileSync('public/CNAME', 'utf8').trim(), 'postea.cc');
assert.equal(fs.existsSync('public/brand/stamp.png'), false);
assert.ok(fs.existsSync('public/brand/stamp.svg'));
assert.ok(fs.existsSync('public/brand/logo.svg'));
const logoPng = fs.readFileSync('public/brand/logo.png');
assert.equal(logoPng.toString('ascii', 12, 16), 'IHDR');
assert.equal(logoPng.readUInt32BE(16), 1200);
assert.equal(logoPng.readUInt32BE(20), 924);
const ogPng = fs.readFileSync('public/brand/og.png');
assert.equal(ogPng.toString('ascii', 12, 16), 'IHDR');
assert.equal(ogPng.readUInt32BE(16), 1200);
assert.equal(ogPng.readUInt32BE(20), 630);
assert.ok(ogPng.length < 300 * 1024, 'og.png 超過 300KB');
const fav = fs.readFileSync('public/favicon.png');
assert.equal(fav.toString('ascii', 12, 16), 'IHDR');
assert.equal(fav.readUInt32BE(16), 192);
assert.equal(fav.readUInt32BE(20), 192);
const fav32 = fs.readFileSync('public/favicon-32.png');
assert.equal(fav32.readUInt32BE(16), 32);
assert.equal(fav32.readUInt32BE(20), 32);
for (const file of ['src/components/Header.astro', 'src/pages/index.astro']) {
  const text = fs.readFileSync(file, 'utf8');
  assert.equal(text.includes('stamp.svg'), true, `${file} 沒用向量郵票`);
  assert.equal(text.includes('stamp.png'), false, `${file} 仍指向點陣郵票`);
  assert.equal(text.includes('logo.png'), false, `${file} 不該用完整標誌`);
}
assert.equal(fs.readFileSync('README.md', 'utf8').includes('public/brand/logo.png'), true);
assert.ok(fs.existsSync('content/recaps/_example.md'));
const recaps = loadRecaps();
assert.equal(recaps.length, 1);
assert.equal(recaps[0].slug, '2026-11-22-osmanthus');
assert.equal(recaps[0].title, '《主題調香 No. 01 晚寄的桂花》寄到了');
assert.equal(recaps[0].date, '2026-11-22');
assert.equal(recaps[0].eventId, 'osmanthus-tea-room-2026-11');
assert.equal(recaps[0].photos.length, 3);
assert.equal(recaps[0].photos[0].src, '/images/recaps/osmanthus-standee.webp');
assert.equal(recaps[0].share, '/recaps/2026-11-22-osmanthus-og.jpg');
assert.equal(recaps[0].shareAlt, '《主題調香 No. 01 晚寄的桂花》活動紀錄');
assert.equal(recaps[0].shareWidth, 1600);
assert.equal(recaps[0].shareHeight, 900);
function jpegSize(file) {
  const data = fs.readFileSync(file);
  let index = 2;
  while (index < data.length - 8) {
    if (data[index] !== 0xff) {
      index += 1;
      continue;
    }
    const marker = data[index + 1];
    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      return { height: data.readUInt16BE(index + 5), width: data.readUInt16BE(index + 7) };
    }
    if (marker === 0xd8 || marker === 0xd9) {
      index += 2;
      continue;
    }
    index += 2 + data.readUInt16BE(index + 2);
  }
  throw new Error(`找不到 JPEG 尺寸：${file}`);
}
const recapOg = jpegSize(`public${recaps[0].share}`);
assert.equal(recapOg.width, recaps[0].shareWidth);
assert.equal(recapOg.height, recaps[0].shareHeight);
const yishiOg = jpegSize('public/events/yishi-shanhai-2026-12-og.jpg');
assert.equal(yishiOg.width, 1600);
assert.equal(yishiOg.height, 900);
const yishiArt = themeArt({
  id: 'yishi-shanhai-2026-12',
  title: '《異市界山海線》',
  coverImage: '/events/yishi-shanhai-2026-12-og.jpg',
  shareWidth: 1600,
  shareHeight: 900,
});
assert.equal(yishiArt.shareWidth, yishiOg.width);
assert.equal(yishiArt.shareHeight, yishiOg.height);
const osmanthusShare = fs.readFileSync('public/themes/theme-2026-11-osmanthus-tea-room-share.png');
assert.equal(osmanthusShare.readUInt32BE(16), 1200);
assert.equal(osmanthusShare.readUInt32BE(20), 630);
assert.match(fontLink, /canonicalPath = path === '\/' \? '\/' : `\$\{path\}\/`;/);
assert.match(fontLink, /wideShare \? 'summary_large_image' : 'summary'/);
assert.match(recaps[0].body, /一共 12 位朋友來收信/);
assert.equal(recaps[0].body.includes('陳化'), false);
assert.equal(recaps[0].excerpt.includes('陳化'), false);
assert.equal(recaps[0].title.includes('陳化'), false);
assert.equal(recaps[0].photos.some((photo) => photo.alt.includes('陳化')), false);
assert.match(recaps[0].body, /Postèa/);
assert.equal(recaps[0].body.includes('寵物'), false);
assert.equal(recaps[0].body.includes('香料'), false);
assert.equal(/[0-9]+\s*(?:g|克|公克)/i.test(recaps[0].body), false);
for (const photo of recaps[0].photos) {
  assert.ok(fs.existsSync(`public${photo.src}`), photo.src);
  assert.ok(photo.alt);
}
assert.equal(fs.readFileSync('src/components/EventDetail.astro', 'utf8').includes('看這場的活動紀錄'), true);
const eventPage = fs.readFileSync('src/components/EventDetail.astro', 'utf8');
assert.equal(eventPage.includes('寵物友善'), false);
assert.equal(eventPage.includes('毛孩'), false);
const petVenue = parseEventsCsv('活動名稱,日期,地點\n測試場,2026-12-01,士林 凹屋珈琲（寵物友善）\n');
assert.equal(petVenue.error, null);
assert.equal(petVenue.events[0].venue, '士林 凹屋珈琲');
const ended = resolveSignup(session, at('2026-12-02T12:00:00+08:00'));
assert.equal(ended.status, '已結束');
assert.equal(ended.action, 'recent');

const tourPage = fs.readFileSync('src/components/MarketTour.astro', 'utf8');
const tourData = fs.readFileSync('src/data/pinned-events.yml', 'utf8');
const tourText = `${tourPage}\n${tourData
  .split('\n')
  .filter((line) => !line.trim().startsWith('#'))
  .join('\n')}`;
for (const banned of ['ml', '毫升', '入場費', 'LINE', 'line.me', '景點舉例', '沿途停靠', '4/6/6', '16 個', '16個', '活動資訊放在主頁', '報名中', '前往報名', 'Postéa', '#']) {
  assert.equal(tourText.includes(banned), false, `市集頁不該出現 ${banned}`);
}
for (const required of [
  '途經：',
  '第一站｜浮光海岸',
  '第二站｜雲棲莊園',
  '第三站｜暮色山林',
  '晨光棧橋',
  '燈塔浪花',
  '蜜桃果園',
  '玫瑰溫室',
  '檜木林道',
  '山頂營火',
  '現場預約',
  '市集報名（主辦單位表單）',
  'https://forms.gle/ihUzeLUuxm29xaob8',
  'target="_blank"',
  'noopener',
  '進場市集請先用主辦單位的表單報名',
  'NT$800／人',
]) {
  assert.equal(tourText.includes(required), true, `市集頁缺少 ${required}`);
}
assert.equal(shortEventName('《異市界山海線》'), '異市界山海線');
const tour = {
  id: 'yishi-shanhai-2026-12',
  title: '《異市界山海線》',
  date: '2026-12-19',
  endDate: '2026-12-20',
  startTime: '14:00',
  endTime: '20:30',
  venue: '伍拾玖！香語所攤位',
  price: 'NT$800／人',
  booking: 'onsite',
  registrationUrl: '',
};
assert.deepEqual(eventDays(tour), ['2026-12-19', '2026-12-20']);
const beforeTour = resolveSignup(tour, at('2026-12-07T12:00:00+08:00'));
assert.equal(beforeTour.status, '現場預約');
assert.equal(beforeTour.action, 'onsite');
assert.equal(beforeTour.openLabel, '');
const duringTour = resolveSignup(tour, at('2026-12-19T18:00:00+08:00'));
assert.equal(duringTour.status, '現場預約');
assert.equal(duringTour.action, 'onsite');
const lastHour = resolveSignup(tour, at('2026-12-20T20:29:00+08:00'));
assert.equal(lastHour.status, '現場預約');
assert.equal(resolveSignup(tour, at('2026-12-20T20:30:00+08:00')).status, '已結束');
const tourLd = eventJsonLd(tour, { siteUrl: 'https://postea.cc' }, at('2026-12-07T12:00:00+08:00'));
assert.equal(tourLd.offers, undefined);
assert.equal(JSON.stringify(tourLd).includes('streetAddress'), false);
assert.equal(tourLd.location.name, '伍拾玖！香語所攤位');
assert.equal(isPromoted(tour, at('2026-12-07T12:00:00+08:00')), true);
const sheetClash = mergePinnedEvents([{ id: 'yishi-shanhai-2026-12', date: '2026-12-19' }], [tour]);
assert.equal(sheetClash.length, 1);
assert.equal(mergePinnedEvents([{ id: 'osmanthus-tea-room-2026-11', date: '2026-11-22' }], [tour]).length, 2);

console.log('check ok');
