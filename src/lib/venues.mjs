/**
 * 地點名稱含關鍵字時，活動頁才補地址、地圖和店內照片。
 * 其他場次只顯示試算表裡的地點，不出現門牌。
 */
const VENUES = [
  {
    match: '凹屋珈琲',
    address: '台北市士林區中山北路五段 505 巷 44 弄 2 號',
    transit: '捷運士林站 2 號出口，步行約 1–3 分鐘',
    mapUrl: 'https://maps.app.goo.gl/KLmqCZhYWMfzdTNSA',
    mapLabel: 'Google 地圖',
    photos: [
      { src: '/venues/aowu-table.webp', alt: '凹屋珈琲的長桌', width: 1600, height: 1200 },
      { src: '/venues/aowu-lounge.webp', alt: '凹屋珈琲的沙發角落', width: 1600, height: 1200 },
    ],
  },
];

/** 畫面不寫寵物友善。試算表若還留著括號，這裡拿掉。 */
export function withoutPetFriendly(value) {
  return String(value ?? '')
    .replace(/[（(]\s*寵物友善\s*[）)]/g, '')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

/** @param {unknown} venue */
export function venueNote(venue) {
  const text = String(venue ?? '');
  return VENUES.find((item) => text.includes(item.match)) ?? null;
}
