// 실행: node --test harness-checker/checker.test.js
const test = require('node:test');
const assert = require('node:assert');
const { parseTable, compare } = require('./checker.js');

const REF = 'From,To,Color\nCN1-1,CN2-1,RED\nCN1-2,CN2-2,BLK\nCN1-3,CN2-3,WHT\nCN1-4,CN2-4,GRN\n';
const ref = () => parseTable(REF).rows;
const types = (measText) => {
    const out = compare(ref(), parseTable(measText).rows);
    return { out, list: out.results.map(r => r.type).sort() };
};

test('파싱: 헤더, 주석, 탭/화살표 구분, 대소문자 정규화', () => {
    const p = parseTable('# 주석\nFrom\tTo\ncn1-1\tcn2-1\nCN1-2 -> CN2-2\nCN1-3 → CN2-3 ; wht\n');
    assert.deepStrictEqual(p.errors, []);
    assert.deepStrictEqual(p.rows.map(r => [r.from, r.to, r.color]), [
        ['CN1-1', 'CN2-1', ''], ['CN1-2', 'CN2-2', ''], ['CN1-3', 'CN2-3', 'WHT']
    ]);
});

test('파싱: 잘못된 행과 중복은 오류로 보고', () => {
    const p = parseTable('A1,B1\nA2\nA3,A3\nB1,A1\n');
    assert.strictEqual(p.rows.length, 1);
    assert.deepStrictEqual(p.errors.map(e => e.line), [2, 3, 4]);
});

test('전부 일치하면 합격', () => {
    const { out } = types(REF);
    assert.strictEqual(out.pass, true);
    assert.strictEqual(out.summary.OK, 4);
});

test('행 순서와 From/To 방향이 달라도 합격', () => {
    const { out } = types('CN2-4,CN1-4\nCN2-3,CN1-3\nCN1-2,CN2-2\nCN1-1,CN2-1\n');
    assert.strictEqual(out.pass, true);
});

test('단선', () => {
    const { out, list } = types('CN1-1,CN2-1\nCN1-2,CN2-2\nCN1-3,CN2-3\n');
    assert.strictEqual(out.pass, false);
    assert.deepStrictEqual(list, ['OK', 'OK', 'OK', 'OPEN']);
});

test('핀 뒤바뀜은 한 건으로 묶어 보고', () => {
    const { out, list } = types('CN1-1,CN2-2\nCN1-2,CN2-1\nCN1-3,CN2-3\nCN1-4,CN2-4\n');
    assert.deepStrictEqual(list, ['OK', 'OK', 'SWAP']);
    assert.strictEqual(out.results[0].type, 'SWAP');
});

test('오배선: 엉뚱한 핀으로 연결', () => {
    const { out, list } = types('CN1-1,CN2-1\nCN1-2,CN2-2\nCN1-3,CN2-3\nCN1-4,CN2-5\n');
    assert.deepStrictEqual(list, ['MISWIRE', 'OK', 'OK', 'OK']);
    assert.strictEqual(out.results[0].actual, 'CN2-5');
});

test('단락: 정상 회로 두 개가 서로 붙음', () => {
    const { list } = types(REF + 'CN2-1,CN2-2\n');
    assert.deepStrictEqual(list, ['OK', 'OK', 'OK', 'OK', 'SHORT']);
});

test('미정의 연결', () => {
    const { out, list } = types(REF + 'CN1-9,CN2-9\n');
    assert.deepStrictEqual(list, ['EXTRA', 'OK', 'OK', 'OK', 'OK']);
    assert.strictEqual(out.pass, false);
});

test('색상 불일치', () => {
    const { list } = types('CN1-1,CN2-1,BLU\nCN1-2,CN2-2,BLK\nCN1-3,CN2-3\nCN1-4,CN2-4,GRN\n');
    assert.deepStrictEqual(list, ['COLOR', 'OK', 'OK', 'OK']);
});

test('분기(스플라이스) 회로는 같은 회로 안의 어떤 경로로 이어져도 정상', () => {
    const r = parseTable('A1,B1\nA1,B2\n').rows;
    const out = compare(r, parseTable('A1,B1\nB1,B2\n').rows);
    assert.strictEqual(out.pass, true);
});

test('기준이 비어 있으면 합격 아님', () => {
    assert.strictEqual(compare([], []).pass, false);
});
