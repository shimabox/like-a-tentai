// 国土地理院の住所検索。日本国内の住所・地名・施設名を座標に変える。
const ENDPOINT = 'https://msearch.gsi.go.jp/address-search/AddressSearch';
const MAX_CANDIDATES = 10;

const PREFECTURES = ('北海道 青森県 岩手県 宮城県 秋田県 山形県 福島県 茨城県 栃木県 群馬県 埼玉県 千葉県 東京都 神奈川県 '
  + '新潟県 富山県 石川県 福井県 山梨県 長野県 岐阜県 静岡県 愛知県 三重県 滋賀県 京都府 大阪府 兵庫県 奈良県 和歌山県 '
  + '鳥取県 島根県 岡山県 広島県 山口県 徳島県 香川県 愛媛県 高知県 福岡県 佐賀県 長崎県 熊本県 大分県 宮崎県 鹿児島県 沖縄県').split(' ');

// 施設名には所在地が付かず、同名の施設を見分けられない。市区町村コードの先頭 2 桁から都道府県名を補う。
function label({ title, addressCode }) {
  const prefecture = PREFECTURES[Number(addressCode?.slice(0, 2)) - 1];
  return prefecture && !title.startsWith(prefecture) ? `${title}（${prefecture}）` : title;
}

const normalize = (s) => s.normalize('NFKC').replace(/[\s、,]/g, '');

/**
 * @returns {Promise<{exact: boolean, places: {title: string, lng: number, lat: number}[]}>}
 *   exact が true なら places[0] にそのまま降りてよい。false なら候補として選んでもらう。
 */
export async function geocode(input) {
  const query = normalize(input);
  const res = await fetch(`${ENDPOINT}?q=${encodeURIComponent(query)}`, { signal: AbortSignal.timeout(12000) });
  if (!res.ok) throw new Error(`住所検索が ${res.status} を返しました`);
  return pick(query, await res.json());
}

// この検索は、該当がないと一部の文字だけが合う遠くの地名を大量に返す。
// そのまま先頭を使うと無関係な場所に降りるため、入力と合うものだけを残す。
export function pick(query, features) {
  const all = features.map((f) => ({
    title: label(f.properties),
    key: normalize(f.properties.title),
    lng: f.geometry.coordinates[0],
    lat: f.geometry.coordinates[1],
  }));
  // 名前も位置も同じ結果が、重ねて返ることがある
  const places = [...new Map(all.map((p) => [`${p.title} ${p.lng} ${p.lat}`, p])).values()];

  const head = query.slice(0, 2);
  const related = places.filter((p) => p.key.includes(head));
  if (places.length === 1) return { exact: related.length === 1, places };

  const ending = related.filter((p) => p.key.endsWith(query));
  if (ending.length === 1) return { exact: true, places: ending };

  const rest = related.filter((p) => !ending.includes(p) && p.key.includes(query));
  // 「渋谷」に対する「渋谷区」のような自治体は、同名の町名より先に出す
  const municipality = rest.filter((p) => /^[都道府県市区町村]$/.test(p.key.slice(p.key.lastIndexOf(query) + query.length)));
  const ordered = [...new Set([...municipality, ...ending, ...rest])];
  return { exact: false, places: (ordered.length ? ordered : related).slice(0, MAX_CANDIDATES) };
}
