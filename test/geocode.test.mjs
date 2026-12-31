import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pick } from '../geocode.js';

/** 住所検索が返す形の 1 件。 */
const found = (title, addressCode = '', coordinates = [139.7, 35.6]) => ({ properties: { title, addressCode }, geometry: { coordinates } });
const titles = ({ places }) => places.map((p) => p.title);

test('末尾まで合う場所が 1 つなら、そのまま降りる', () => {
  const result = pick('東京都港区芝公園', [found('東京都港区芝公園'), found('東京都港区芝大門')]);
  assert.equal(result.exact, true);
  assert.equal(result.places[0].title, '東京都港区芝公園');
  assert.deepEqual([result.places[0].lng, result.places[0].lat], [139.7, 35.6]);
});

test('同じ名前の場所がいくつもあれば、候補として返す', () => {
  const result = pick('石垣', [found('富山県魚津市石垣'), found('大字北石垣', '44211')]);
  assert.equal(result.exact, false);
  assert.equal(result.places.length, 2);
});

test('自治体を、同名の町名より先に出す', () => {
  const result = pick('渋谷', [found('神奈川県大和市渋谷'), found('京都府京都市渋谷'), found('東京都渋谷区')]);
  assert.equal(result.exact, false);
  assert.equal(titles(result)[0], '東京都渋谷区');
});

test('入力と関係のない地名しかなければ、降りずに空で返す', () => {
  const result = pick('存在しない町', [found('北海道札幌市'), found('沖縄県那覇市')]);
  assert.deepEqual(result, { exact: false, places: [] });
});

test('1 件だけ返っても、入力と関係がなければ降りない', () => {
  assert.equal(pick('存在しない町', [found('北海道札幌市')]).exact, false);
});

test('所在地の付かない名前には、都道府県名を補う', () => {
  const result = pick('石垣', [found('石垣町', '41201'), found('沖縄県石垣市', '47207')]);
  assert.deepEqual(titles(result).sort(), ['沖縄県石垣市', '石垣町（佐賀県）'].sort());
});

test('候補は 10 件までにする', () => {
  const many = Array.from({ length: 30 }, (_, i) => found(`本町${i}丁目`));
  assert.equal(pick('本町', many).places.length, 10);
});

test('名前も位置も同じ結果は 1 つにまとめる', () => {
  const tower = found('東京スカイツリー', '13107', [139.8107, 35.7095]);
  const station = found('とうきょうスカイツリー駅', '13107', [139.8093, 35.7167]);
  const result = pick('スカイツリー', [tower, station, tower, station]);
  assert.equal(result.exact, true);
  assert.deepEqual(titles(result), ['東京スカイツリー（東京都）']);
});

test('名前が同じでも、位置が違えば別の候補として残す', () => {
  const result = pick('本町', [found('本町', '13107', [139.8, 35.7]), found('本町', '13107', [139.6, 35.6])]);
  assert.equal(result.exact, false);
  assert.equal(result.places.length, 2);
});
