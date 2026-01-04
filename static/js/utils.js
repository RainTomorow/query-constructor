function interpolateColor(color1, color2, factor) {
    if (color1[0] == '#') color1 = color1.slice(1);
    if (color2[0] == '#') color2 = color2.slice(1);
    const r1 = parseInt(color1.substr(0,2), 16), g1 = parseInt(color1.substr(2,2), 16), b1 = parseInt(color1.substr(4,2), 16);
    const r2 = parseInt(color2.substr(0,2), 16), g2 = parseInt(color2.substr(2,2), 16), b2 = parseInt(color2.substr(4,2), 16);
    const r = Math.round(r1 + (r2 - r1) * factor), g = Math.round(g1 + (g2 - g1) * factor), b = Math.round(b1 + (b2 - b1) * factor);
    return "#" + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1);
}

const escapeSQL = (str) => typeof str === 'string' ? str.replace(/'/g, "''").replace(/"/g, '"""') : str;
const buildItem = t => `<div class="selected-item"><span style="white-space: pre;">${t}</span><button class="remove-btn">×</button></div>`;
const updateBtns = x => ['execute','export','cancel'].forEach(b=> $(`#${b==='export'?'exportxlsx':b+'Query'}Btn`).prop('disabled', b==='cancel' ? !x : x));

const fmtNum = (v, isDimension) => {
    if (isDimension) return v === null || v === undefined ? '' : v;
    if (v === null || v === undefined) return '';
    if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
    if (typeof v === 'number') {
        if (isNaN(v)) return '0';
        if (!isFinite(v)) return v > 0 ? '∞' : '-∞';
        return v.toLocaleString('de-DE');
    }
    const strVal = String(v).trim().toLowerCase();
    if (['nan','-nan'].includes(strVal)) return '0';
    if (['inf','infinity'].includes(strVal)) return '∞';
    if (['-inf','-infinity'].includes(strVal)) return '-∞';
    const parsed = parseFloat(strVal.replace(/[^0-9,.-]/g, '').replace(/\./g, '').replace(',', '.'));
    return isNaN(parsed) ? strVal : parsed.toLocaleString('de-DE');
};

const extractColumnsFromExpr = expr => {
    const regexes = [/\[([^\]]+)\]/g, /"([^"]+)"/g], cols = [];
    regexes.forEach(r => { let m; while ((m = r.exec(expr)) !== null) cols.push(`"${m[1].toLowerCase()}"`); });
    return [...new Set(cols)];
};

const minify = (sql) => sql.replace(/\s+/g, ' ').trim();

// Generic Smart Selection Logic
const selectionHistory = new Map();
function handleSmartSelection(fieldName, currentSelection, clickedValue, allPossibleValues = []) {
    const valStr = String(clickedValue);
    const currentSelStr = currentSelection.map(String); 
    const allValsStr = allPossibleValues.map(String);
    const isSelected = currentSelStr.includes(valStr);
    if (isSelected) {
        if (currentSelStr.length === 1) {
             const history = selectionHistory.get(fieldName);
             if (history && history.length > 0 && history.includes(valStr)) { selectionHistory.delete(fieldName); return history; }
             return []; 
        }
        if (allValsStr.length > 0 && currentSelStr.length === allValsStr.length) { return currentSelStr.filter(v => v !== valStr); }
        selectionHistory.set(fieldName, currentSelStr); return [valStr];
    } else {
        selectionHistory.delete(fieldName); return [...currentSelStr, valStr];
    }
}