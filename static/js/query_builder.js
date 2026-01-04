const DB_SCHEMA = CONFIG.dbSchema; 
const M = CONFIG.M;
const preSelections = CONFIG.preSelections;
const $input = $('#inputTextBox');

const getTableForColumn = (colNameRaw) => {
    const colName = colNameRaw.replace(/"/g, '').toLowerCase();
    for (const tbl of DB_SCHEMA.joinedTables) { if (tbl.columns.map(c=>c.toLowerCase()).includes(colName)) return tbl; }
    return DB_SCHEMA.main;
};

const getAliasedColumn = (colNameRaw) => {
    const tbl = getTableForColumn(colNameRaw);
    return `${tbl.alias}."${colNameRaw.replace(/"/g, '')}"`;
};

const applyAliasesToExpr = (expr) => {
    const aliasMatch = expr.match(/(\s+AS\s+)(["'][^"']+["']|[^"'\s]+)$/i); 
    let core = expr, suffix = "";
    if (aliasMatch) { suffix = aliasMatch[0]; core = expr.substring(0, aliasMatch.index); }
    const cols = extractColumnsFromExpr(core);
    cols.sort((a,b) => b.length - a.length); 
    cols.forEach(col => {
      const colNoQuotes = col.replace(/"/g, ''); const alias = getTableForColumn(col).alias;
      const regex = new RegExp(`(?<![a-z0-9_]\\.)"${colNoQuotes}"`, 'gi'); 
      core = core.replace(regex, `${alias}."${colNoQuotes}"`);
    });
    return core + suffix;
};

const buildQuery = () => {
    if (window.isManualEdit) return { mainQuery: $input.val().trim(), summaryQuery: '' };
    const [start, end] = $('.main-date-input').map((_, e) => e.value).get();
    const [compareStart, compareEnd] = $('.compare-date-input').map((_, e) => e.value).get();
    const isComparison = compareStart && compareEnd && start && end;
    const selectedDims = $('#selected-dimensions .selected-item span').map((_, e) => `"${$(e).text()}"`).get();
    const rawMeasures = $('#selected-measures .selected-item span').map((_, e) => $(e).text()).get();
    let exprs = rawMeasures.map(n => {
        const measureObj = M.find(o => Object.keys(o)[0] === n);
        return measureObj ? measureObj[n].replace(/\[([^\]]+)\]/g, '"$1"') : n;
    });
    const allActiveColumns = new Set();
    selectedDims.forEach(d => allActiveColumns.add(d.toLowerCase()));
    exprs.forEach(e => extractColumnsFromExpr(e).forEach(c => allActiveColumns.add(c.toLowerCase())));
    const filterConditions = [];
    $('[data-dropdown]').each(function () {
      const field = $(this).data('field'); const sel = $(this).data('sel') || [];
      const itemsData = CONFIG.F.find(x => x && x.field === field);
      let all = itemsData ? (itemsData.data || []) : [];
      if (field === 'segment_name' && !all.includes('null')) { all = ['null', ...all]; }
      if (sel.length && sel.length !== all.length) {
        allActiveColumns.add(`"${field}"`.toLowerCase());
        const not = sel.length > all.length / 2;
        let vals = not ? all.filter(v => !sel.includes(String(v))) : sel.map(String);
        const hasNullInList = vals.includes('null'); vals = vals.filter(x => x !== 'null');
        const colAliased = getAliasedColumn(`"${field}"`); const parts = [];
        if (vals.length > 0) {
            const valList = vals.map(x => `'${escapeSQL(x)}'`).join(',');
            if (vals.length === 1 && !not) { parts.push(`${colAliased}='${escapeSQL(vals[0])}'`); } else { parts.push(`${colAliased} ${not ? 'NOT IN' : 'IN'} (${valList})`); }
        }
        if (!not) {
            if (hasNullInList) { if (parts.length) filterConditions.push(`(${parts[0]} OR ${colAliased} IS NULL)`); else filterConditions.push(`${colAliased} IS NULL`); }
            else { if (parts.length) filterConditions.push(parts[0]); }
        } else {
            if (hasNullInList) { if (parts.length) filterConditions.push(`(${parts[0]} AND ${colAliased} IS NOT NULL)`); else filterConditions.push(`${colAliased} IS NOT NULL`); }
            else { if (parts.length) filterConditions.push(`(${parts[0]} OR ${colAliased} IS NULL)`); else filterConditions.push(`${colAliased} IS NULL`); }
        }
      }
    });
    const txamountVal = $('#txamount').val().trim();
    if (txamountVal) { allActiveColumns.add('"turnover"'); filterConditions.push(`${getAliasedColumn('"turnover"')}${txamountVal}`); }
    const cardFilter = $('#cardFilter').val().trim();
    if (cardFilter) { allActiveColumns.add('"customer_id"'); if (cardFilter === 'loyal') filterConditions.push(`${getAliasedColumn('"customer_id"')} NOT IN ('0')`); else filterConditions.push(`${getAliasedColumn('"customer_id"')}='0'`); }
    const productIdsInput = $('#loyaltyCodeInput').val().trim();
    if (productIdsInput) { allActiveColumns.add('"product_id"'); const pIds = productIdsInput.split(',').map(s => s.trim()).filter(s => s); if (pIds.length > 0) { filterConditions.push(`${getAliasedColumn('"product_id"')} IN (${pIds.map(x => `'${escapeSQL(x)}'`).join(',')})`); } }
    
    // Configurable Smart Columns
    CONFIG.smartFilterColumns.forEach(col => {
        const globalKey = `selected_${col}`;
        if (window[globalKey] && window[globalKey].length) {
            allActiveColumns.add(`"${col}"`);
            const vals = window[globalKey].map(v => `'${v}'`).join(',');
            filterConditions.push(`${getAliasedColumn(`"${col}"`)} IN (${vals})`);
        }
    });

    const activeTables = DB_SCHEMA.joinedTables.filter(tbl => { return tbl.columns.some(c => allActiveColumns.has(`"${c.toLowerCase()}"`)); });
    let joinClause = "";
    activeTables.forEach(tbl => { const joinType = tbl.defaultJoin; joinClause += ` ${joinType} ${tbl.table} ${tbl.alias} ON ${DB_SCHEMA.main.alias}."${tbl.joinOn.main}"=${tbl.alias}."${tbl.joinOn.related}"`; });

    let selectExprs = [...exprs]; let dateFilter = ""; const dateCol = getAliasedColumn('"date"');
    if (isComparison) {
        dateFilter = `( (${dateCol}>='${start}' AND ${dateCol}<='${end}') OR (${dateCol}>='${compareStart}' AND ${dateCol}<='${compareEnd}') )`;
        const p1Cond = `${dateCol}>='${start}' AND ${dateCol}<='${end}'`; const p2Cond = `${dateCol}>='${compareStart}' AND ${dateCol}<='${compareEnd}'`;
        const replaceAggs = (expr, cond) => {
            if (/FILTER\s*\(\s*WHERE/i.test(expr)) return expr.replace(/FILTER\s*\(\s*WHERE\s*([^)]+)\)/gi, `FILTER (WHERE $1 AND ${cond})`);
            return expr.replace(/(SUM|COUNT|AVG|MIN|MAX|APPROX_COUNT_DISTINCT)\s*\([^)]+\)/gi, match => `${match} FILTER (WHERE ${cond})`);
        };
        const newExprs = [];
        selectExprs.forEach(expr => {
             const aliasMatch = expr.match(/AS\s+(.*)/i); const alias = aliasMatch ? aliasMatch[1].replace(/"/g,'') : expr;
             const coreExpr = aliasMatch ? expr.substring(0, aliasMatch.index).trim() : expr; const aliasedCore = applyAliasesToExpr(coreExpr);
             const e1 = replaceAggs(aliasedCore, p1Cond); const e2 = replaceAggs(aliasedCore, p2Cond);
             newExprs.push(`${e1} AS "${alias} period 1"`); newExprs.push(`${e2} AS "${alias} period 2"`);
             newExprs.push(`ROUND((CAST(${e1} AS DOUBLE) / NULLIF(CAST(${e2} AS DOUBLE), 0) - 1) * 100, 2) AS "${alias} %"`);
        });
        selectExprs = newExprs;
    } else {
        if (start) filterConditions.push(`${dateCol}>='${start}'`); if (end) filterConditions.push(`${dateCol}<='${end}'`);
        selectExprs = selectExprs.map(e => applyAliasesToExpr(e));
    }
    if (isComparison) filterConditions.push(dateFilter);
    const finalWhereClause = filterConditions.length ? ` WHERE ${filterConditions.join(' AND ')}` : '';
    const aliasedDims = selectedDims.map(d => getAliasedColumn(d));
    const hasManyToMany = activeTables.some(t => t.type === 'many-to-many');
    let mainQuery = "";
    if (hasManyToMany) {
        const cteCols = new Set([...aliasedDims]); cteCols.add(getAliasedColumn('"id"')); 
        exprs.forEach(e => extractColumnsFromExpr(e).forEach(c => cteCols.add(getAliasedColumn(c))));
        const innerSql = `SELECT DISTINCT ${Array.from(cteCols).join(',')} FROM ${DB_SCHEMA.main.table} ${DB_SCHEMA.main.alias} ${joinClause} ${finalWhereClause}`;
        const stripPrefix = (str) => str.replace(/\b[lcr]\."([^"]+)"/g, '"$1"');
        const outerDims = aliasedDims.map(stripPrefix); const outerExprs = selectExprs.map(stripPrefix);
        mainQuery = `SELECT ${[...outerDims, ...outerExprs].join(',')} FROM (${innerSql}) t ${outerDims.length ? `GROUP BY ${outerDims.join(',')}` : ''}`;
    } else {
        mainQuery = `SELECT ${[...aliasedDims, ...selectExprs].join(',')} FROM ${DB_SCHEMA.main.table} ${DB_SCHEMA.main.alias} ${joinClause} ${finalWhereClause} ${aliasedDims.length ? `GROUP BY ${aliasedDims.join(',')}` : ''}`;
    }
    let summaryQuery = "";
    if (selectedDims.length > 0 && selectExprs.length > 0) {
        if (hasManyToMany) {
             const cteCols = new Set(); cteCols.add(getAliasedColumn('"id"'));
             exprs.forEach(e => extractColumnsFromExpr(e).forEach(c => cteCols.add(getAliasedColumn(c))));
             const innerSql = `SELECT DISTINCT ${Array.from(cteCols).join(',')} FROM ${DB_SCHEMA.main.table} ${DB_SCHEMA.main.alias} ${joinClause} ${finalWhereClause}`;
             const stripPrefix = (str) => str.replace(/\b[lcr]\."([^"]+)"/g, '"$1"');
             summaryQuery = `SELECT ${selectExprs.map(stripPrefix).join(',')} FROM (${innerSql}) t`;
        } else { summaryQuery = `SELECT ${selectExprs.join(',')} FROM ${DB_SCHEMA.main.table} ${DB_SCHEMA.main.alias} ${joinClause} ${finalWhereClause}`; }
    }
    const finalMain = minify(mainQuery); const finalSummary = minify(summaryQuery);
    $input.val(finalMain); return { mainQuery: finalMain, summaryQuery: finalSummary };
  };