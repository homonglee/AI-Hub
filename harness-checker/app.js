// 하네스 오배선 검사기 화면 동작
(function () {
    'use strict';

    const HC = window.HarnessChecker;
    const $ = id => document.getElementById(id);
    const SVG_NS = 'http://www.w3.org/2000/svg';

    const SEVERITY = { OK: 'ok', COLOR: 'warn', MISWIRE: 'bad', SWAP: 'bad', OPEN: 'bad', SHORT: 'bad', EXTRA: 'bad' };
    const CHIP_ORDER = ['OK', 'MISWIRE', 'SWAP', 'OPEN', 'SHORT', 'EXTRA', 'COLOR'];

    const SAMPLE_REF = [
        'From,To,Color',
        'CN1-1,CN2-1,RED',
        'CN1-2,CN2-2,BLK',
        'CN1-3,CN2-3,WHT',
        'CN1-4,CN2-4,GRN',
        'CN1-5,CN2-5,BLU',
        'CN1-6,CN2-6,YEL',
        'CN1-7,CN2-7,ORG',
        'CN1-8,CN2-8,BRN'
    ].join('\n');

    // 3·4번 뒤바뀜, 5번 색상 다름, 6번 오배선, 7번 단선
    const SAMPLE_MEAS = [
        'From,To,Color',
        'CN1-1,CN2-1,RED',
        'CN1-2,CN2-2,BLK',
        'CN1-3,CN2-4,WHT',
        'CN1-4,CN2-3,GRN',
        'CN1-5,CN2-5,PNK',
        'CN1-6,CN2-9,YEL',
        'CN1-8,CN2-8,BRN'
    ].join('\n');

    let last = null;

    function el(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined) node.textContent = text;
        return node;
    }

    function showErrors(listId, errors) {
        const list = $(listId);
        list.replaceChildren();
        errors.forEach(e => list.appendChild(el('li', '', e.line + '번째 줄: ' + e.message)));
    }

    function run() {
        const ref = HC.parseTable($('ref-input').value);
        const meas = HC.parseTable($('meas-input').value);
        showErrors('ref-errors', ref.errors);
        showErrors('meas-errors', meas.errors);

        if (!ref.rows.length) {
            showErrors('ref-errors', ref.errors.concat([{ line: 1, message: '기준 배선표에 연결이 없습니다.' }]));
            $('result').hidden = true;
            last = null;
            return;
        }

        const out = HC.compare(ref.rows, meas.rows);
        // 입력 줄 자체가 잘못된 경우 합격으로 보지 않는다
        const inputBad = ref.errors.length + meas.errors.length > 0;
        last = { ref: ref.rows, meas: meas.rows, out };

        renderVerdict(out, inputBad);
        renderChips(out.summary);
        renderDiagram(ref.rows, meas.rows, out);
        renderTable();
        $('result').hidden = false;
        $('verdict').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    function renderVerdict(out, inputBad) {
        const v = $('verdict');
        const ng = out.results.length - out.summary.OK;
        const pass = out.pass && !inputBad;
        v.className = 'verdict ' + (pass ? 'pass' : 'fail');
        v.replaceChildren(document.createTextNode(pass ? '합격 (OK)' : '불합격 (NG)'));
        let detail;
        if (pass) detail = '기준 연결 ' + out.summary.total + '개가 모두 일치합니다';
        else if (ng) detail = '기준 연결 ' + out.summary.total + '개 중 문제 ' + ng + '건이 발견되었습니다';
        else detail = '읽지 못한 입력 줄이 있습니다. 위 오류를 수정한 뒤 다시 검사하세요';
        v.appendChild(el('small', '', detail));
    }

    function renderChips(summary) {
        const box = $('chips');
        box.replaceChildren();
        CHIP_ORDER.forEach(type => {
            const n = summary[type];
            box.appendChild(el('span', 'chip ' + SEVERITY[type] + (n ? ' on' : ''), HC.LABELS[type] + ' ' + n));
        });
    }

    function renderTable() {
        if (!last) return;
        const onlyNg = $('only-ng').checked;
        const body = $('result-body');
        body.replaceChildren();
        const rows = last.out.results.filter(r => !onlyNg || r.type !== 'OK');
        rows.forEach(r => {
            const tr = el('tr');
            const badgeCell = el('td');
            badgeCell.appendChild(el('span', 'badge ' + SEVERITY[r.type], r.label));
            tr.appendChild(badgeCell);
            [r.from, r.to, r.expected, r.actual].forEach(v => tr.appendChild(el('td', 'pin', v)));
            tr.appendChild(el('td', '', r.message));
            body.appendChild(tr);
        });
        if (!rows.length) {
            const tr = el('tr');
            const td = el('td', '', '불량 항목이 없습니다.');
            td.colSpan = 6;
            tr.appendChild(td);
            body.appendChild(tr);
        }
    }

    function svg(tag, attrs, text) {
        const node = document.createElementNS(SVG_NS, tag);
        Object.keys(attrs || {}).forEach(k => node.setAttribute(k, attrs[k]));
        if (text !== undefined) node.textContent = text;
        return node;
    }

    // 왼쪽(From 핀) - 오른쪽(To 핀) 배선도
    function renderDiagram(refRows, measRows, out) {
        const side = new Map();
        const left = [], right = [];
        const place = (pin, preferLeft) => {
            if (side.has(pin)) return;
            side.set(pin, preferLeft ? 'L' : 'R');
            (preferLeft ? left : right).push(pin);
        };
        refRows.forEach(r => { place(r.from, true); place(r.to, false); });
        measRows.forEach(r => { place(r.from, true); place(r.to, false); });

        const badPins = new Set();
        out.results.forEach(r => {
            if (r.type === 'OK' || r.type === 'COLOR') return;
            (r.from + ',' + r.to + ',' + r.actual).split(',').forEach(p => badPins.add(p.trim()));
        });

        const rowH = 30, padY = 24, labelW = 110, gap = 300;
        const width = labelW * 2 + gap;
        const height = padY * 2 + Math.max(left.length, right.length, 1) * rowH;
        const xL = labelW, xR = labelW + gap;
        const pos = new Map();
        left.forEach((p, i) => pos.set(p, { x: xL, y: padY + i * rowH + rowH / 2 }));
        right.forEach((p, i) => pos.set(p, { x: xR, y: padY + i * rowH + rowH / 2 }));

        const root = svg('svg', {
            width, height, viewBox: '0 0 ' + width + ' ' + height,
            role: 'img', 'aria-label': '기준 대비 실측 배선도'
        });

        const refKey = new Set(refRows.map(r => pairKey(r.from, r.to)));
        const okKey = new Set(out.results.filter(r => r.type === 'OK' || r.type === 'COLOR').map(r => pairKey(r.from, r.to)));

        const wire = (a, b, cls) => {
            const p = pos.get(a), q = pos.get(b);
            if (!p || !q) return;
            const style = {
                ok: { stroke: '#1a7f37', 'stroke-width': 2.5 },
                bad: { stroke: '#c62828', 'stroke-width': 2.5 },
                missing: { stroke: '#999', 'stroke-width': 1.5, 'stroke-dasharray': '6 5' }
            }[cls];
            let d;
            if (p.x === q.x) {
                // 같은 쪽 핀끼리의 연결(단락 등)은 안쪽으로 휘어 그린다
                const bend = p.x === xL ? p.x + 70 : p.x - 70;
                d = 'M' + p.x + ',' + p.y + ' Q' + bend + ',' + (p.y + q.y) / 2 + ' ' + q.x + ',' + q.y;
            } else {
                const mid = (p.x + q.x) / 2;
                d = 'M' + p.x + ',' + p.y + ' C' + mid + ',' + p.y + ' ' + mid + ',' + q.y + ' ' + q.x + ',' + q.y;
            }
            root.appendChild(svg('path', Object.assign({ d, fill: 'none', 'stroke-linecap': 'round' }, style)));
        };

        // 빠진 기준 연결 → 정상 연결 → 잘못된 실제 연결 순으로 겹쳐 그린다
        refRows.forEach(r => { if (!okKey.has(pairKey(r.from, r.to))) wire(r.from, r.to, 'missing'); });
        refRows.forEach(r => { if (okKey.has(pairKey(r.from, r.to))) wire(r.from, r.to, 'ok'); });
        measRows.forEach(r => {
            const k = pairKey(r.from, r.to);
            if (refKey.has(k)) return;
            const isBad = badPins.has(r.from) || badPins.has(r.to);
            wire(r.from, r.to, isBad ? 'bad' : 'ok');
        });

        pos.forEach((p, pin) => {
            const isLeft = p.x === xL;
            const bad = badPins.has(pin);
            root.appendChild(svg('circle', {
                cx: p.x, cy: p.y, r: 5, fill: '#fff',
                stroke: bad ? '#c62828' : '#333', 'stroke-width': 2
            }));
            root.appendChild(svg('text', {
                x: isLeft ? p.x - 12 : p.x + 12, y: p.y + 4,
                'text-anchor': isLeft ? 'end' : 'start',
                'font-size': 12, 'font-family': 'ui-monospace, Menlo, Consolas, monospace',
                'font-weight': bad ? 700 : 400, fill: bad ? '#c62828' : '#000'
            }, pin));
        });

        $('diagram').replaceChildren(root);
    }

    function pairKey(a, b) { return a < b ? a + '|' + b : b + '|' + a; }

    function bindFile(inputId, targetId) {
        $(inputId).addEventListener('change', e => {
            const file = e.target.files[0];
            if (!file) return;
            file.text().then(text => { $(targetId).value = text; });
            e.target.value = '';
        });
    }

    function saveCSV() {
        if (!last) return;
        const blob = new Blob([HC.toCSV(last.out.results)], { type: 'text/csv;charset=utf-8' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        const d = new Date();
        const stamp = d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0');
        a.download = 'harness-check-' + stamp + '.csv';
        a.click();
        URL.revokeObjectURL(a.href);
    }

    $('run-btn').addEventListener('click', run);
    $('sample-btn').addEventListener('click', () => {
        $('ref-input').value = SAMPLE_REF;
        $('meas-input').value = SAMPLE_MEAS;
        run();
    });
    $('clear-btn').addEventListener('click', () => {
        $('ref-input').value = '';
        $('meas-input').value = '';
        showErrors('ref-errors', []);
        showErrors('meas-errors', []);
        $('result').hidden = true;
        last = null;
    });
    $('only-ng').addEventListener('change', renderTable);
    $('csv-btn').addEventListener('click', saveCSV);
    $('print-btn').addEventListener('click', () => window.print());
    bindFile('ref-file', 'ref-input');
    bindFile('meas-file', 'meas-input');
})();
