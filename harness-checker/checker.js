// 하네스 오배선 검사 로직 (브라우저/Node 공용, DOM 의존 없음)
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.HarnessChecker = factory();
    }
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const HEADER_WORDS = ['from', 'to', 'start', 'end', '시작', '끝', '출발', '도착', '핀', 'pin', '색상', 'color'];

    function normPin(s) {
        return String(s).trim().replace(/\s+/g, '').toUpperCase();
    }

    function isHeader(cells) {
        const first = cells[0].trim().toLowerCase();
        return HEADER_WORDS.some(w => first === w || first.startsWith(w + ' ') || first.startsWith(w + '(') || first === w + '핀');
    }

    // 텍스트(CSV / 탭 / 화살표 구분) → 배선 행 목록
    function parseTable(text) {
        const rows = [];
        const errors = [];
        const seen = new Set();
        let headerChecked = false;

        String(text || '').replace(/^﻿/, '').split(/\r?\n/).forEach((raw, idx) => {
            const lineNo = idx + 1;
            const line = raw.trim();
            if (!line || line.startsWith('#')) return;

            let cells = line.replace(/\s*(->|=>|→|↔|<->)\s*/g, ',').split(/[,\t;]/).map(c => c.trim());
            if (cells.length === 1) cells = line.split(/\s+/);
            cells = cells.map(c => c.replace(/^"(.*)"$/, '$1').trim());

            if (!headerChecked) {
                headerChecked = true;
                if (isHeader(cells)) return;
            }

            if (cells.length < 2 || !cells[0] || !cells[1]) {
                errors.push({ line: lineNo, message: 'From/To 두 핀이 필요합니다: "' + line + '"' });
                return;
            }
            const from = normPin(cells[0]);
            const to = normPin(cells[1]);
            if (from === to) {
                errors.push({ line: lineNo, message: '시작 핀과 끝 핀이 같습니다: ' + from });
                return;
            }
            const key = from < to ? from + '|' + to : to + '|' + from;
            if (seen.has(key)) {
                errors.push({ line: lineNo, message: '중복된 연결입니다: ' + from + ' ↔ ' + to });
                return;
            }
            seen.add(key);
            rows.push({ from, to, color: cells[2] ? cells[2].trim().toUpperCase() : '', line: lineNo });
        });

        return { rows, errors };
    }

    function makeUF() {
        const parent = new Map();
        function find(x) {
            if (!parent.has(x)) parent.set(x, x);
            let r = x;
            while (parent.get(r) !== r) r = parent.get(r);
            while (parent.get(x) !== r) { const n = parent.get(x); parent.set(x, r); x = n; }
            return r;
        }
        return {
            has: x => parent.has(x),
            find,
            union: (a, b) => { const ra = find(a), rb = find(b); if (ra !== rb) parent.set(ra, rb); },
            pins: () => Array.from(parent.keys())
        };
    }

    const LABELS = {
        OK: '정상',
        MISWIRE: '오배선',
        SWAP: '핀 뒤바뀜',
        OPEN: '단선',
        SHORT: '단락',
        EXTRA: '미정의 연결',
        COLOR: '색상 불일치'
    };

    // 기준 배선(ref)과 실측 배선(meas)을 비교
    function compare(refRows, measRows) {
        const refUF = makeUF();
        const measUF = makeUF();
        refRows.forEach(r => refUF.union(r.from, r.to));
        measRows.forEach(r => measUF.union(r.from, r.to));

        const measGroups = new Map();
        measUF.pins().forEach(p => {
            const root = measUF.find(p);
            if (!measGroups.has(root)) measGroups.set(root, []);
            measGroups.get(root).push(p);
        });

        const connected = (a, b) => measUF.has(a) && measUF.has(b) && measUF.find(a) === measUF.find(b);
        // 실측에서 p와 이어져 있지만 기준상 같은 회로가 아닌 핀들
        const wrongPartners = p => {
            if (!measUF.has(p)) return [];
            const net = refUF.find(p);
            return measGroups.get(measUF.find(p)).filter(q => q !== p && !(refUF.has(q) && refUF.find(q) === net));
        };
        const measColor = (a, b) => {
            const m = measRows.find(r => (r.from === a && r.to === b) || (r.from === b && r.to === a));
            return m ? m.color : '';
        };

        const results = [];
        const broken = [];
        const brokenPins = new Set();

        refRows.forEach(r => {
            if (connected(r.from, r.to)) {
                const mc = measColor(r.from, r.to);
                if (r.color && mc && r.color !== mc) {
                    results.push({
                        type: 'COLOR', from: r.from, to: r.to, expected: r.to, actual: r.to,
                        message: '연결은 맞지만 전선 색상이 다릅니다 (기준 ' + r.color + ' / 실측 ' + mc + ')'
                    });
                } else {
                    results.push({ type: 'OK', from: r.from, to: r.to, expected: r.to, actual: r.to, message: '기준과 일치' });
                }
            } else {
                broken.push(r);
                brokenPins.add(r.from);
                brokenPins.add(r.to);
            }
        });

        // 핀 뒤바뀜: 두 회로의 끝 핀이 서로 교차 연결된 경우
        const used = new Set();
        for (let i = 0; i < broken.length; i++) {
            if (used.has(i)) continue;
            for (let j = i + 1; j < broken.length; j++) {
                if (used.has(j)) continue;
                const a = broken[i], b = broken[j];
                if (connected(a.from, b.to) && connected(b.from, a.to)) {
                    used.add(i); used.add(j);
                    results.push({
                        type: 'SWAP', from: a.from + ', ' + b.from, to: a.to + ', ' + b.to,
                        expected: a.from + '→' + a.to + ', ' + b.from + '→' + b.to,
                        actual: a.from + '→' + b.to + ', ' + b.from + '→' + a.to,
                        message: a.to + ' 과 ' + b.to + ' 핀이 서로 뒤바뀌었습니다'
                    });
                    break;
                }
            }
        }

        broken.forEach((r, i) => {
            if (used.has(i)) return;
            const wf = wrongPartners(r.from);
            const wt = wrongPartners(r.to);
            if (!wf.length && !wt.length) {
                results.push({
                    type: 'OPEN', from: r.from, to: r.to, expected: r.to, actual: '(연결 없음)',
                    message: r.from + ' ↔ ' + r.to + ' 사이 도통이 없습니다'
                });
            } else {
                const parts = [];
                if (wf.length) parts.push(r.from + ' 이(가) ' + wf.join(', ') + ' 에 연결됨');
                if (wt.length) parts.push(r.to + ' 이(가) ' + wt.join(', ') + ' 에 연결됨');
                results.push({
                    type: 'MISWIRE', from: r.from, to: r.to, expected: r.to,
                    actual: wf.length ? wf.join(', ') : '(연결 없음)',
                    message: parts.join(' / ')
                });
            }
        });

        // 실측에만 있는 연결: 단락 또는 미정의 연결
        const reported = new Set();
        measRows.forEach(m => {
            if (brokenPins.has(m.from) || brokenPins.has(m.to)) return; // 위 오배선 항목에서 이미 설명됨
            const inRefA = refUF.has(m.from), inRefB = refUF.has(m.to);
            if (inRefA && inRefB) {
                const na = refUF.find(m.from), nb = refUF.find(m.to);
                if (na === nb) return;
                const key = na < nb ? na + '|' + nb : nb + '|' + na;
                if (reported.has(key)) return;
                reported.add(key);
                results.push({
                    type: 'SHORT', from: m.from, to: m.to, expected: '(분리)', actual: m.to,
                    message: '서로 다른 회로인 ' + m.from + ' 와 ' + m.to + ' 가 단락되었습니다'
                });
            } else {
                results.push({
                    type: 'EXTRA', from: m.from, to: m.to, expected: '(없음)', actual: m.to,
                    message: '기준 배선표에 없는 연결입니다'
                });
            }
        });

        const summary = { total: refRows.length };
        Object.keys(LABELS).forEach(k => { summary[k] = 0; });
        results.forEach(r => { summary[r.type]++; r.label = LABELS[r.type]; });

        results.sort((a, b) => (a.type === 'OK') - (b.type === 'OK'));
        const pass = refRows.length > 0 && results.every(r => r.type === 'OK');
        return { results, summary, pass };
    }

    function toCSV(results) {
        const esc = v => '"' + String(v).replace(/"/g, '""') + '"';
        const lines = [['판정', 'From', 'To', '기준', '실측', '내용'].map(esc).join(',')];
        results.forEach(r => lines.push([r.label, r.from, r.to, r.expected, r.actual, r.message].map(esc).join(',')));
        return '﻿' + lines.join('\r\n');
    }

    return { parseTable, compare, toCSV, LABELS, normPin };
});
