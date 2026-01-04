let measureConditionalFormattingEnabled = false;
const $container = $('#queryResultsContainer');
const $summary = $('#querySummaryContainer');
const D = CONFIG.D;
const F = CONFIG.F;

const renderTable = ({ columns, rows }, isSummary) => {
    const $target = isSummary ? $summary : $container;
    if (!rows?.length || (isSummary && !$('#selected-measures .selected-item').length)) { $target.empty(); return; }
    const colNames = columns; const columnTypes = colNames.map(c => D.includes(c) ? 'dimension' : 'measure');
    if (!isSummary) $container.data('fullData', { columns, rows });
    const dimensionDropdowns = new Map();
    $('[data-dropdown]').each(function(){
      const field = $(this).data('field'), title = $(this).find('h3').text();
      dimensionDropdowns.set(title, { field, element: $(this), selected: $(this).data('sel') || [] });
    });
    let sortedRows = rows;
    if (!isSummary && window.sortOrder.length > 0) {
      sortedRows = [...rows].sort((a, b) => {
        for (const { col, direction } of window.sortOrder) {
          let aVal = a[col], bVal = b[col]; const columnName = colNames[col];
          if (columnName === "txid") { const aNum = parseInt(String(aVal).replace(/\D/g,''),10), bNum = parseInt(String(bVal).replace(/\D/g,''),10); if(!isNaN(aNum)&&!isNaN(bNum)){if(aNum!==bNum)return(aNum-bNum)*direction;continue;} }
          if (columnName === "date" || /^\d{4}-\d{2}-\d{2}$/.test(aVal)) { const dateA=new Date(aVal),dateB=new Date(bVal); if(dateA&&dateB&&!isNaN(dateA)&&!isNaN(dateB)){if(dateA<dateB)return -1*direction;if(dateA>dateB)return 1*direction;continue;} }
          const toNumber=(val)=>{if(typeof val==='number')return val;if(typeof val==='string'){const parsed=parseFloat(val.replace(/\./g,'').replace(',','.'));return !isNaN(parsed)?parsed:NaN;}return NaN;}; 
          const aNum=toNumber(aVal),bNum=toNumber(bVal); if(!isNaN(aNum)&&!isNaN(bNum)){if(aNum!==bNum)return(aNum-bNum)*direction;continue;}
          const cmp=String(aVal).localeCompare(String(bVal)); if(cmp!==0)return cmp*direction;
        } return 0;
      });
    }
    const displayRows = sortedRows.slice(0, 5000);
    $target.html(
      `<div style="width:100${!isSummary ? ';height:100%' : ''}">
        <table border="1" cellpadding="5" style="border-collapse:collapse;width:auto;table-layout:auto;">
          <thead style="${isSummary ? '' : 'position:sticky;top:0;background:white;z-index:1'}"><tr>
            ${colNames.map((c,i)=>`<th data-col="${i}" style="cursor:pointer">${c}${!isSummary?(()=>{const s=window.sortOrder.find(it=>it.col===i);return s?`<span>${s.direction===1?'▲':'▼'}</span>`:''})():''}</th>`).join('')}
          </tr></thead>
          <tbody>
            ${displayRows.map(r=>`<tr>${r.map((c,i)=>{
                const colName=colNames[i], isDim=columnTypes[i]==='dimension', hasDrop=dimensionDropdowns.has(colName);
                let cellCls="dimension-cell";
                const isSpecialSelected = CONFIG.smartFilterColumns.some(sc => sc === colName && window[`selected_${sc}`] && window[`selected_${sc}`].includes(String(c)));
                if(isSpecialSelected){cellCls+=" selected";}
                return`<td class="${cellCls}" data-column="${colName}" data-original-value="${c}" style="text-align:${/^-?\d*\.?\d+$/.test(String(c))?'right':'left'}">${fmtNum(c,isDim)}</td>`;
            }).join('')}</tr>`).join('')}
          </tbody>
        </table>
        ${(!isSummary && rows.length > 5000) ? `<div style="margin-top:10px;color:#777">Showing 5000 of ${fmtNum(rows.length)} rows</div>` : ''}
      </div>`
    );
    if (!isSummary) {
        const table = $target.find('table');
        for (let i = 0; i < colNames.length; i++) {
            const isPercentCol = colNames[i].trim().endsWith('%'); const isMeasureCol = columnTypes[i] === 'measure';
            if (isPercentCol) {
                let values = []; table.find('tbody tr').each(function () { const num = parseFloat($(this).find('td').eq(i).text().replace(/[^\d,.-]/g, '').replace(/\./g, '').replace(',', '.')); if (!isNaN(num)) values.push(num); });
                if (values.length > 0) { const maxAbs = Math.max(...values.map(v => Math.abs(v))); table.find('tbody tr').each(function () { const $cell = $(this).find('td').eq(i); const num = parseFloat($cell.text().replace(/[^\d,.-]/g, '').replace(/\./g, '').replace(',', '.')); if (!isNaN(num)) { const ratio = maxAbs === 0 ? 0 : Math.abs(num) / maxAbs; $cell.css('background-color', interpolateColor("#ffffff", num >= 0 ? "#90EE90" : "#FFCCCB", ratio)); } }); }
            } else if (measureConditionalFormattingEnabled && isMeasureCol) {
                let values = []; table.find('tbody tr').each(function () { const num = parseFloat($(this).find('td').eq(i).text().replace(/[^\d,.-]/g, '').replace(/\./g, '').replace(',', '.')); if (!isNaN(num)) values.push(num); });
                if (values.length > 0) { const min = Math.min(...values), max = Math.max(...values); table.find('tbody tr').each(function () { const $cell = $(this).find('td').eq(i), txt = $cell.text(); if (txt === '∞' || txt === '-∞') { $cell.css('background-color', interpolateColor("#f0fff0", "#00bf00", txt === '∞' ? 1 : 0)); return; } const num = parseFloat(txt.replace(/[^\d,.-]/g, '').replace(/\./g, '').replace(',', '.')); if (!isNaN(num)) { const ratio = (max - min === 0) ? 0 : (num - min) / (max - min); $cell.css('background-color', interpolateColor("#f0fff0", "#00bf00", ratio)); } }); }
            }
        }
        $target.find('th').click(function(){ const col=$(this).data('col'), existIdx=window.sortOrder.findIndex(it=>it.col===col); if(existIdx!==-1){window.sortOrder[existIdx].direction=-window.sortOrder[existIdx].direction;const[exist]=window.sortOrder.splice(existIdx,1);window.sortOrder.unshift(exist);} else{window.sortOrder.unshift({col:col,direction:1});} renderTable($container.data('fullData')); });
        
        $target.find('td.dimension-cell').on('click',function(){
            const $cell=$(this), colName=$cell.data('column'), cellVal=String($cell.data('original-value'));
            const $drop=$(`[data-dropdown] h3`).filter(function(){return $(this).text().trim()===colName;}).closest('[data-dropdown]');
            if($drop.length){
                let currentSel = $drop.data('sel') || []; const field = $drop.data('field'); const itemsData=F.find(x=>x&&x.field===field);
                let allItems = itemsData ? (itemsData.data || []) : []; 
                if (field === 'segment_name' && !allItems.includes('null')) { allItems = ['null', ...allItems]; }
                let newSel = handleSmartSelection(colName, currentSel, cellVal, allItems); $drop.data('sel', newSel);
                const items=allItems; const dropHtml=`<li class="select-all">Select All</li><li class="clear-all">Clear</li>${items.map(i=>`<li class="dropdown-item${newSel.includes(String(i))?' selected':''}">${i}</li>`).join('')}`;
                $drop.find('.dropdown-list').html(dropHtml); $drop.find('.selected-items').html(newSel.slice(0,50).map(buildItem).join('')+(newSel.length>50?`<div class="more-indicator">+${newSel.length-50}</div>`:''));
                $target.find(`td.dimension-cell[data-column="${colName}"]`).each(function(){$(this).toggleClass('selected',newSel.includes(String($(this).data('original-value'))));}); buildQuery();
            } else if (CONFIG.smartFilterColumns.includes(colName)) {
                const globalKey = `selected_${colName}`;
                window[globalKey] = handleSmartSelection(`special_${colName}_history`, window[globalKey] || [], cellVal); 
                $target.find(`td.dimension-cell[data-column="${colName}"]`).each(function(){$(this).toggleClass('selected', window[globalKey].includes(String($(this).data('original-value'))));}); 
                buildQuery();
            }
        });
        
        $target.find('td.dimension-cell').on('dblclick',function(){
            const $cell=$(this), colName=$cell.data('column'), fullData=$container.data('fullData');
            if(fullData&&fullData.rows){
                const colIdx=colNames.indexOf(colName); if(colIdx===-1)return; const $drop=$(`[data-dropdown] h3`).filter(function(){return $(this).text().trim()===colName;}).closest('[data-dropdown]');
                if($drop.length){
                    const allValInView=[...new Set(fullData.rows.map(row=>String(row[colIdx])))].filter(v=>v!=='null'&&v!=='None');
                    let curSel=$drop.data('sel')||[]; const selectedVisibleCount=allValInView.filter(val=>curSel.includes(val)).length;
                    if(allValInView.length>0 && selectedVisibleCount===allValInView.length) curSel=[]; else curSel=[...new Set([...curSel,...allValInView])];
                    $drop.data('sel',curSel); const field=$drop.data('field'); const itemsData=F.find(x=>x&&x.field===field);
                    let items = itemsData ? (itemsData.data || []) : []; if (field === 'segment_name' && !items.includes('null')) { items = ['null', ...items]; }
                    const dropHtml=`<li class="select-all">Select All</li><li class="clear-all">Clear</li>${items.map(i=>`<li class="dropdown-item${curSel.includes(String(i))?' selected':''}">${i}</li>`).join('')}`;
                    $drop.find('.dropdown-list').html(dropHtml); $drop.find('.selected-items').html(curSel.slice(0,50).map(buildItem).join('')+(curSel.length>50?`<div class="more-indicator">+${curSel.length-50}</div>`:''));
                    $target.find(`td.dimension-cell[data-column="${colName}"]`).each(function(){$(this).toggleClass('selected',curSel.includes(String($(this).data('original-value'))));}); buildQuery();
                } else if (CONFIG.smartFilterColumns.includes(colName)) {
                    const globalKey = `selected_${colName}`;
                    window[globalKey]=window[globalKey]||[]; const allValInView=[...new Set(fullData.rows.map(row=>String(row[colIdx])))]; const allCurVisSel=allValInView.every(val=>window[globalKey].includes(val));
                    if(allCurVisSel) window[globalKey]=window[globalKey].filter(val=>!allValInView.includes(val)); else allValInView.forEach(val=>{if(window[globalKey].indexOf(val)===-1)window[globalKey].push(val);});
                    $target.find(`td.dimension-cell[data-column="${colName}"]`).each(function(){$(this).toggleClass('selected',window[globalKey].includes(String($(this).data('original-value'))));}); buildQuery();
                }
            }
        });
    }
};