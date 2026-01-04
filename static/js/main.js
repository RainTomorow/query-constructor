$(function() {
  window.isManualEdit = false;
  window.sortOrder = [];
  window.queryStartTs = 0;
  window.isQueryCancelled = false;
  window.mySid = null;
  
  // Initialize smart columns globals (This covers customer_id, id, and txid)
  CONFIG.smartFilterColumns.forEach(c => window[`selected_${c}`] = []);

  // --- RESET FUNCTIONS ---
  window.resetCustomerId = () => {
      window['selected_customer_id'] = [];
      $('#queryResultsContainer td.dimension-cell[data-column="customer_id"]').removeClass('selected');
      buildQuery();
  };

  window.resetId = () => {
      window['selected_id'] = [];
      $('#queryResultsContainer td.dimension-cell[data-column="id"]').removeClass('selected');
      buildQuery();
  };

  window.resetTxid = () => {
      window['selected_txid'] = [];
      $('#queryResultsContainer td.dimension-cell[data-column="txid"]').removeClass('selected');
      buildQuery();
  };
  // -----------------------

  const socket = io();
  const $body = $('body');
  const $rightSidebar = $('#right-sidebar');

  // Init Lists
  $('#dimensions').html(CONFIG.D.map(x => `<div class="list-item">${x}</div>`).join(''));
  $('#measures').html(CONFIG.M.map(m => Object.keys(m)[0]).map(x => `<div class="list-item">${x}</div>`).join(''));
  
  $rightSidebar.append(`<div class="filter-row">${['Start','End'].map(l=>`<div class="date-section"><h3>Date ${l}</h3><input type="date" class="date-input main-date-input"></div>`).join('')}</div>`);
  $rightSidebar.append(`<div class="filter-row">${['Start','End'].map(l=>`<div class="date-section"><h3>Compare ${l}</h3><input type="date" class="date-input compare-date-input"></div>`).join('')}</div>`);
  for (let i = 0; i < CONFIG.T; i += 2) { 
    let rowHtml = '<div class="filter-row">';
    if (CONFIG.F[i]) rowHtml += `<div class="dropdown-section" data-dropdown="${i+1}" data-field="${CONFIG.F[i].field}"><h3>${CONFIG.F[i].title}</h3><input class="searchbar" placeholder="Search"><ul class="dropdown-list"></ul><div class="selected-items"></div></div>`;
    if (CONFIG.F[i+1]) rowHtml += `<div class="dropdown-section" data-dropdown="${i+2}" data-field="${CONFIG.F[i+1].field}"><h3>${CONFIG.F[i+1].title}</h3><input class="searchbar" placeholder="Search"><ul class="dropdown-list"></ul><div class="selected-items"></div></div>`;
    rowHtml += '</div>';
    if(rowHtml !== '<div class="filter-row"></div>') $rightSidebar.append(rowHtml);
  }

  $(document).on('click', '.list-item', function(){
    window.isManualEdit = false; const $this=$(this), type=$this.closest('.scrollable-list').find('.list-title').text().toLowerCase(), $sel=$(`#selected-${type}`);
    $this.toggleClass('selected'); if($this.hasClass('selected')) $sel.append(buildItem($this.text())); else $sel.find(`.selected-item:contains('${$this.text()}')`).remove(); buildQuery();
  });

  $(document).on('click', '.remove-btn', function(){
    window.isManualEdit = false; const $item=$(this).closest('.selected-item'), text=$item.find('span').text(), type=$item.closest('.selected-items').attr('id')?.replace('selected-','');
    if(type) $(`#${type} .list-item:contains('${text}')`).removeClass('selected'); $item.remove(); buildQuery();
  });

  const setupDropdown = function(){
    const $section=$(this), field=$section.data('field'), preSelVal=CONFIG.preSelections[field]||null, initialSel=preSelVal?[String(preSelVal)]:[], itemsData=CONFIG.F.find(x=>x&&x.field===field);
    let items = itemsData ? (itemsData.data || []) : []; if (field === 'segment_name' && !items.includes('null')) { items = ['null', ...items]; }
    $section.data('sel', initialSel);
    const refresh=()=>{
      const sel = $section.data('sel') || []; const searchTerm=$section.find('.searchbar').val().toLowerCase();
      const dropHtml=`<li class="select-all">Select All</li><li class="clear-all">Clear</li>${items.map(i=>`<li class="dropdown-item${sel.includes(String(i))?' selected':''}">${i}</li>`).join('')}`;
      const $dropList=$section.find('.dropdown-list'); $dropList.html(dropHtml);
      if(searchTerm)$dropList.find('.dropdown-item').each(function(){$(this).toggle($(this).text().toLowerCase().includes(searchTerm));});
      $section.find('.selected-items').html(sel.slice(0,50).map(buildItem).join('')+(sel.length>50?`<div class="more-indicator">+${sel.length-50}</div>`:''));
      const colName=$section.find('h3').text(); $('#queryResultsContainer').find(`td.dimension-cell[data-column="${colName}"]`).each(function(){$(this).toggleClass('selected',sel.includes(String($(this).data('original-value'))));});
    };
    refresh();
    $section.on('click','.searchbar',e=>{e.stopPropagation();$('.dropdown-list').not($section.find('.dropdown-list')).hide();$section.find('.dropdown-list').toggle();})
    .on('click','.dropdown-item, .select-all, .clear-all',function(e){
      e.stopPropagation();window.isManualEdit=false; let sel = $section.data('sel') || []; const val = String($(this).text());
      if($(this).hasClass('select-all')){ const searchTerm=$section.find('.searchbar').val().toLowerCase(),filteredItems=searchTerm?items.filter(it=>String(it).toLowerCase().includes(searchTerm)):items;sel = filteredItems.map(it=>String(it)); } 
      else if($(this).hasClass('clear-all')) { sel = []; } else { if(sel.includes(val)) sel = sel.filter(x=>x!==val); else sel.push(val); }
      $section.data('sel', sel); refresh();buildQuery();})
    .on('click','.remove-btn',function(e){ e.stopPropagation();window.isManualEdit=false; let sel = $section.data('sel') || []; const val=String($(this).prev().text()),idx=sel.indexOf(val); if(idx>-1)sel.splice(idx,1); $section.data('sel', sel); refresh();buildQuery();})
    .on('input','.searchbar',function(){$section.find('.dropdown-list').show();const q=$(this).val().toLowerCase();$section.find('.dropdown-item').each(function(){$(this).toggle($(this).text().toLowerCase().includes(q));});});
  };
  $('[data-dropdown]').each(setupDropdown);
  $(document).on('click', e => { if (!$(e.target).closest('.dropdown-section').length) $('.dropdown-list').hide(); });

  ['dimensions','measures'].forEach(type=>{new Sortable(document.getElementById(`selected-${type}`),{animation:150,onEnd:()=>{window.isManualEdit=false;buildQuery();}});});
  $('#inputTextBox').on('input',()=>window.isManualEdit=true);
  $('.date-input, #loyaltyCodeInput').on('input',()=>{window.isManualEdit=false;buildQuery();});

  $('#toggleCFBtn').click(function(){ measureConditionalFormattingEnabled=!measureConditionalFormattingEnabled; $(this).text(measureConditionalFormattingEnabled?'Formatting ON':'Formatting OFF'); if($('#queryResultsContainer').data('fullData'))renderTable($('#queryResultsContainer').data('fullData')); });
  
  $('#copyToClipboardBtn').click(function(){
    const $btn=$(this),origTxt=$btn.text();$btn.text("Copying...").prop('disabled',true); const params={sortOrder:JSON.stringify(window.sortOrder),sid:window.mySid};
    let evtRec=false,evtTimeout=null;
    const txtExportListener=resp=>{ evtRec=true;clearTimeout(evtTimeout);socket.off('text_export_complete',txtExportListener);socket.off('query_error',txtErrListener); const txtData=resp.textData; if(txtData!==undefined){ if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(txtData).then(()=>$('#uploadStatus').text('Data copied!').css('color','green')).catch(err=>$('#uploadStatus').text("Couldn't copy").css('color','red'));} else{const ta=document.createElement("textarea");ta.value=txtData;ta.style.position="fixed";ta.style.left="-9999px";document.body.appendChild(ta);ta.focus();ta.select();try{document.execCommand('copy');$('#uploadStatus').text('Data copied!').css('color','green');}catch(err){$('#uploadStatus').text("Couldn't copy").css('color','red');}document.body.removeChild(ta);} }else{$('#uploadStatus').text('No data for copying.').css('color','orange');} $btn.text(origTxt).prop('disabled',false);setTimeout(()=>$('#uploadStatus').text('').css('color',''),3000); };
    const txtErrListener=errResp=>{ evtRec=true;clearTimeout(evtTimeout);socket.off('text_export_complete',txtExportListener);socket.off('query_error',txtErrListener); $('#uploadStatus').text(errResp.error||'Copying error.').css('color','red');$btn.text(origTxt).prop('disabled',false);setTimeout(()=>$('#uploadStatus').text('').css('color',''),3000); };
    socket.on('text_export_complete',txtExportListener); socket.on('query_error',txtErrListener);
    evtTimeout=setTimeout(()=>{if(!evtRec){socket.off('text_export_complete',txtExportListener);socket.off('query_error',txtErrListener);$('#uploadStatus').text('Copying timeout').css('color','red');$btn.text(origTxt).prop('disabled',false);setTimeout(()=>$('#uploadStatus').text('').css('color',''),3000);}},30000);
    $.get('/request_text_export',params).fail((xhr,txtStat,errThrown)=>{if(!evtRec){clearTimeout(evtTimeout);socket.off('text_export_complete',txtExportListener);socket.off('query_error',txtErrListener);$('#uploadStatus').text("Couldn't copy: "+(xhr.responseJSON?.error||errThrown)).css('color','red');$btn.text(origTxt).prop('disabled',false);setTimeout(()=>$('#uploadStatus').text('').css('color',''),3000);}});
  });
  
  $('#exportxlsxBtn').click(function(){ 
    const $button = $(this); const originalText = $button.text(); $button.text("Exporting...").prop('disabled', true); $('#uploadStatus').text('Request for Excel export...').css('color', 'blue');
    const queryParams = { sortOrder: JSON.stringify(window.sortOrder), sid: window.mySid }; let eventReceived = false, eventTimeoutId = null;
    const exportCompleteListener = (response) => { eventReceived = true; clearTimeout(eventTimeoutId); socket.off('export_complete', exportCompleteListener); socket.off('query_error', exportErrorListener); if (response && response.data) { try { const byteArray = new Uint8Array(response.data); const blob = new Blob([byteArray], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }); const link = document.createElement('a'); link.href = URL.createObjectURL(blob); link.download = 'query_results.xlsx'; document.body.appendChild(link); link.click(); document.body.removeChild(link); URL.revokeObjectURL(link.href); $('#uploadStatus').text('Export done.').css('color', 'green'); } catch (e) { $('#uploadStatus').text('Excel error').css('color', 'red'); } } else { $('#uploadStatus').text('Export error: no data.').css('color', 'red'); } $button.text(originalText).prop('disabled', false); setTimeout(() => $('#uploadStatus').text('').css('color', ''), 5000); };
    const exportErrorListener = (errorResponse) => { eventReceived = true; clearTimeout(eventTimeoutId); socket.off('export_complete', exportCompleteListener); socket.off('query_error', exportErrorListener); $('#uploadStatus').text(errorResponse.error || "Excel export failed.").css('color', 'red'); $button.text(originalText).prop('disabled', false); setTimeout(() => $('#uploadStatus').text('').css('color', ''), 5000); };
    socket.on('export_complete', exportCompleteListener); socket.on('query_error', exportErrorListener);
    eventTimeoutId = setTimeout(() => { if (!eventReceived) { socket.off('export_complete', exportCompleteListener); socket.off('query_error', exportErrorListener); $('#uploadStatus').text("Excel export timed out.").css('color', 'red'); $button.text(originalText).prop('disabled', false); setTimeout(() => $('#uploadStatus').text('').css('color', ''), 5000); } }, 60000); 
    $.get('/export_to_excel', queryParams).fail(function(jqXHR) { if (!eventReceived) { clearTimeout(eventTimeoutId); socket.off('export_complete', exportCompleteListener); socket.off('query_error', exportErrorListener); $('#uploadStatus').text("Failed to initiate Excel export: " + (jqXHR.responseJSON?.error || jqXHR.statusText)).css('color', 'red'); $button.text(originalText).prop('disabled', false); setTimeout(() => $('#uploadStatus').text('').css('color', ''), 5000); } });
  });

  socket.on('connect',()=>{window.mySid=socket.id;});
  ['result','error','cancelled'].forEach(evt=>{
    socket.on(`query_${evt}`,data=>{
      if (window.isQueryCancelled) return;
      if(evt==='result'){
        const renderStart = performance.now(); const queryEndTs = performance.now();
        if(data.summaryResults)renderTable({columns:data.summaryColumns,rows:data.summaryResults},true); renderTable({columns:data.columns,rows:data.results});
        const renderEnd = performance.now(); const renderTimeMs = (renderEnd - renderStart).toFixed(1); const totalTimeSec = (queryEndTs - window.queryStartTs) / 1000; const overheadSec = Math.max(0, totalTimeSec - data.metrics.exec_time_sec).toFixed(2); const delta = data.metrics.ram_delta_mb; const deltaColor = delta > 0 ? "#ffcccb" : "#a6e9a6";
        if (data.metrics) { $('#benchmarkBar').html(`<span>Status: <strong style="color:#a6e9a6">Done</strong></span><span>Rows: <strong>${data.metrics.rows_fetched.toLocaleString()}</strong></span><span>DB Exec: <strong>${data.metrics.exec_time_sec}s</strong></span><span>Network+Overhead: <strong>${overheadSec}s</strong></span><span>JS Render: <strong>${renderTimeMs}ms</strong></span><span>RAM Peak: <strong>${data.metrics.peak_ram_mb}MB</strong></span><span>RAM Delta: <strong style="color:${deltaColor}">${delta > 0 ? "+" : ""}${delta}MB</strong></span><span>Sys RAM: <strong>${data.metrics.system_ram_pct}%</strong></span>`); }
      } else {
        $('#queryResultsContainer').html(`<p${evt==='error'?' style="color:red"':''}>${evt==='error'?data.error:'Query cancelled'}</p>`); $('#querySummaryContainer').empty(); $('#benchmarkBar').html(`<span>Status: <strong style="color: #dc3545">${evt === 'error' ? 'Error' : 'Cancelled'}</strong></span>`);
      }
      updateBtns(false);
    });
  });

  $('#executeQueryBtn').click(()=>{ const query=buildQuery(); if(!query.mainQuery.trim()){ $('#uploadStatus').text('Please select dimensions/measures or enter a query.').css('color','red'); return; } window.isQueryCancelled = false; $('#benchmarkBar').html(`<span>Status: <strong style="color:#ffd700">Running...</strong></span>`); window.queryStartTs = performance.now(); socket.emit('execute_query',query);updateBtns(true); });
  $('#explainBtn').click(()=>{ const rawSql = $('#inputTextBox').val().trim(); if(!rawSql) { $('#uploadStatus').text('Please generate or enter a query to explain.').css('color','red'); return; } const explainSql = "PRAGMA explain_output = 'all'; EXPLAIN " + rawSql; window.isQueryCancelled = false; $('#benchmarkBar').html(`<span>Status: <strong style="color:#17a2b8">Explaining...</strong></span>`); window.queryStartTs = performance.now(); socket.emit('execute_query', { mainQuery: explainSql, summaryQuery: '' }); updateBtns(true); });
  $('#cancelQueryBtn').click(()=>{ window.isQueryCancelled = true; socket.emit('cancel_query'); updateBtns(false); $('#benchmarkBar').html(`<span>Status: <strong style="color: #dc3545">Cancelled (User Force)</strong></span>`); });

  if(CONFIG.predefinedQuery) { $('#inputTextBox').val(CONFIG.predefinedQuery); buildQuery(); }
});