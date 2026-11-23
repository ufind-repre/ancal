(function () {
  'use strict';

  const storageKey = 'ancal-calibration-expiry-v1';
  const dayMilliseconds = 86400000;
  const h = value => escapeHtml(value);
  const copy = value => JSON.parse(JSON.stringify(value));
  const digits = value => window.ancalIdentity ? window.ancalIdentity.key(value) : String(value || '').replace(/\D/g, '');
  const validOwner = value => window.ancalIdentity ? window.ancalIdentity.validDocument(value) : [11,14].includes(digits(value).length);
  const tagKey = value => String(value || '').trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  const canonicalId = item => digits(item.cnpj) + '-' + tagKey(item.tag);
  const fold = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  let dates = {};
  let activeTooltip = null;
  const agenda = { query: '', state: 'all', from: '', through: '', invalidDate: false, selectedId: '', collapsed: new Set() };

  function daysInMonth(year, month) { return new Date(Date.UTC(year, month, 0)).getUTCDate(); }
  function validISO(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const [year, month, day] = value.split('-').map(Number);
    return year >= 1000 && month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(year, month);
  }
  function validMonthISO(value) {
    if (typeof value !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) return false;
    return Number(value.slice(0, 4)) >= 1000;
  }
  function validScheduleISO(value) { return validISO(value) || validMonthISO(value); }
  function iso(year, month, day) { return String(year).padStart(4, '0') + '-' + String(month).padStart(2, '0') + '-' + String(day).padStart(2, '0'); }
  function todayISO() {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
    const part = key => parts.find(value => value.type === key).value;
    return part('year') + '-' + part('month') + '-' + part('day');
  }
  function horizonISO() {
    const [year, month, day] = todayISO().split('-').map(Number);
    const nextMonth = month === 12 ? 1 : month + 1;
    const nextYear = month === 12 ? year + 1 : year;
    return iso(nextYear, nextMonth, Math.min(day, daysInMonth(nextYear, nextMonth)));
  }
  function ordinal(value) {
    const [year, month, day] = value.split('-').map(Number);
    return Math.floor(Date.UTC(year, month - 1, day) / dayMilliseconds);
  }
  function addDays(value, count) { return new Date((ordinal(value) + count) * dayMilliseconds).toISOString().slice(0, 10); }
  function formatDate(value) { return validMonthISO(value) ? value.slice(5, 7) + '/' + value.slice(0, 4) : validISO(value) ? value.slice(8, 10) + '/' + value.slice(5, 7) + '/' + value.slice(0, 4) : 'A definir'; }
  function isPortal() { return typeof portalMode !== 'undefined' && portalMode === true; }
  function companyList() { return window.ancalAccess?.getCompanies() || clients.map(client => ({ name: client[0], cnpj: client[1], city: '' })); }
  function mayView(cnpj) {
    if (!isPortal()) return validOwner(cnpj);
    const account = window.ancalAccess?.getPreviewAccount();
    if (!account || account.status !== 'active') return false;
    const allowed = window.ancalAccess.getAllowedCompanies(account.id);
    const selected = document.querySelector('#clientCompanySelect')?.value;
    const company = allowed.find(item => item.id === selected);
    return Boolean(company && digits(company.cnpj) === digits(cnpj));
  }
  function catalog() {
    const seen = new Set();
    const account = isPortal() ? window.ancalAccess?.getPreviewAccount() : null;
    const selected = isPortal() ? document.querySelector('#clientCompanySelect')?.value : '';
    const company = account ? window.ancalAccess.getAllowedCompanies(account.id).find(item => item.id === selected) : null;
    const items = isPortal() ? window.ancalEquipment?.forCompany(company?.cnpj) : window.ancalEquipment?.getAll();
    return (items || []).filter(item => {
      if (!item || item.incomplete || !validOwner(item.cnpj) || !item.name || !tagKey(item.tag)) return false;
      const id = canonicalId(item);
      if (seen.has(id)) return false;
      seen.add(id); return true;
    });
  }
  function persist() { try { localStorage.setItem(storageKey, JSON.stringify({ dates })); } catch (_) { /* Keep the calendar snapshot usable for this session. */ } }
  function initialize() {
    let stored = false;
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || 'null');
      if (saved && saved.dates && typeof saved.dates === 'object' && !Array.isArray(saved.dates)) {
        stored = true;
        Object.entries(saved.dates).forEach(([id, value]) => { if (validScheduleISO(value)) dates[id] = value; });
      }
    } catch (_) { /* Initialize a new illustrative snapshot when storage cannot be read. */ }
    if (!stored) {
      const offsets = {
        '12345678000190-bal-024': 10,
        '12345678000190-auto-012': 25,
        '12345678000190-term-045': 90,
        '45890123000117-pip-118': 5,
        '45890123000117-cent-018': 80,
        '08765432000155-th-036': 20,
        '23456789000122-term-057': -7,
        '44371412000130-ph-009': 120
      };
      const today = todayISO();
      catalog().forEach(item => {
        const id = canonicalId(item);
        if (Object.hasOwn(offsets, id)) dates[id] = addDays(today, offsets[id]);
      });
    }
    catalog().forEach(item => {
      if (Object.hasOwn(item, 'nextCalibrationISO')) {
        if (validScheduleISO(item.nextCalibrationISO)) dates[canonicalId(item)] = item.nextCalibrationISO;
        else delete dates[canonicalId(item)];
      }
    });
    persist();
  }
  function schedule(item) {
    const id = canonicalId(item);
    let next = dates[id] || '';
    if (Object.hasOwn(item, 'nextCalibrationISO')) {
      next = validScheduleISO(item.nextCalibrationISO) ? item.nextCalibrationISO : '';
      if (next && dates[id] !== next) { dates[id] = next; persist(); }
      else if (!next && Object.hasOwn(dates, id)) { delete dates[id]; persist(); }
    }
    if (!validScheduleISO(next)) return { nextCalibrationISO: '', state: 'unknown', daysRemaining: null };
    if (validMonthISO(next)) return { nextCalibrationISO: next, state: next < todayISO().slice(0, 7) ? 'expired' : next <= horizonISO().slice(0, 7) ? 'soon' : 'ok', precision: 'month', daysRemaining: null, label: 'Mês/ano informado' };
    const remaining = ordinal(next) - ordinal(todayISO());
    return { nextCalibrationISO: next, state: remaining < 0 ? 'expired' : ordinal(next) <= ordinal(horizonISO()) ? 'soon' : 'ok', precision: 'day', daysRemaining: remaining };
  }
  function scheduleFor(cnpj, tag) {
    if (!mayView(cnpj)) return { nextCalibrationISO: '', state: 'unknown', daysRemaining: null };
    const item = catalog().find(entry => digits(entry.cnpj) === digits(cnpj) && tagKey(entry.tag) === tagKey(tag));
    return item ? copy(schedule(item)) : { nextCalibrationISO: '', state: 'unknown', daysRemaining: null };
  }
  function withSchedule(item) {
    return {
      id: canonicalId(item), cnpj: item.cnpj, client: String(item.client || ''), name: String(item.name || ''),
      tag: String(item.tag || ''), serial: String(item.serial || ''), ...schedule(item)
    };
  }
  function orderAlerts(items) { return items.sort((a, b) => a.nextCalibrationISO.localeCompare(b.nextCalibrationISO) || a.name.localeCompare(b.name, 'pt-BR')); }
  function forCompany(cnpj) {
    if (!mayView(cnpj)) return [];
    return copy(orderAlerts(catalog().filter(item => digits(item.cnpj) === digits(cnpj)).map(withSchedule).filter(item => item.state === 'soon')));
  }
  function all() {
    if (isPortal()) return [];
    return copy(orderAlerts(catalog().map(withSchedule).filter(item => item.state === 'soon')));
  }
  function daysLabel(item) {
    if (item.state === 'unknown') return 'Data não informada';
    if (validMonthISO(item.nextCalibrationISO)) return 'Mês/ano informado';
    if (item.daysRemaining === 0) return 'Vence hoje';
    if (item.daysRemaining < 0) return `Vencido há ${Math.abs(item.daysRemaining)} ${item.daysRemaining === -1 ? 'dia' : 'dias'}`;
    return `Em ${item.daysRemaining} ${item.daysRemaining === 1 ? 'dia' : 'dias'}`;
  }
  function badge(cnpj) {
    if (!forCompany(cnpj).length) return '';
    const tooltipId = 'expiry-tip-' + digits(cnpj);
    return `<button type="button" class="expiry-client-indicator" title="Calibração vencendo" aria-label="Calibração vencendo" aria-describedby="${tooltipId}" data-expiry-action="open" data-expiry-company="${h(cnpj)}" data-expiry-cnpj="${h(cnpj)}"><span class="expiry-indicator-dot" aria-hidden="true"></span><span class="expiry-tooltip" id="${tooltipId}" role="tooltip">Calibração vencendo</span></button>`;
  }
  function banner(cnpj) {
    if (cnpj ? !mayView(cnpj) : isPortal()) return '';
    const items = cnpj ? forCompany(cnpj) : all();
    return `<section class="expiry-banner${items.length ? '' : ' is-empty'}" data-expiry-from="${todayISO()}" data-expiry-through="${horizonISO()}"><span class="expiry-banner-icon" aria-hidden="true">◷</span><div class="expiry-banner-copy"><strong>${items.length} ${items.length === 1 ? 'equipamento com calibração vencendo' : 'equipamentos com calibração vencendo'}</strong><span>Próximo 1 mês calendário · ${formatDate(todayISO())} a ${formatDate(horizonISO())}, incluindo hoje.</span></div><button type="button" class="btn" data-expiry-action="open" ${cnpj ? `data-expiry-cnpj="${h(cnpj)}"` : ''}>Ver alertas →</button></section>`;
  }
  function modalList(items) {
    return items.length ? `<ul class="expiry-modal-list">${items.map(item => `<li><div class="expiry-list-instrument"><strong>${h(item.name)}</strong><span>${h(item.tag)} · ${h(item.client)}</span></div><div class="expiry-list-date"><strong>${formatDate(item.nextCalibrationISO)}</strong><span>${h(daysLabel(item))}</span></div></li>`).join('')}</ul>` : '<div class="expiry-modal-empty"><strong>Nenhuma calibração vencendo neste período.</strong><span>Os alertas incluem hoje e vão até um mês calendário à frente.</span></div>';
  }
  function openCompany(cnpj) {
    if (!mayView(cnpj)) return;
    hideTooltip();
    const company = companyList().find(item => digits(item.cnpj) === digits(cnpj));
    const items = forCompany(cnpj);
    openModal('Calibrações vencendo', (company?.name || cnpj) + ' · até ' + formatDate(horizonISO()), `${modalList(items)}<p class="expiry-data-note">Datas ilustrativas de calibração para esta demonstração. O prazo de uma OS é acompanhado separadamente.</p><div class="modal-actions"><button type="button" class="btn btn-primary" data-expiry-action="close">Entendi</button></div>`);
  }
  function openAll() {
    if (isPortal()) return;
    hideTooltip();
    openModal('Calibrações vencendo', 'Equipamentos do laboratório · até ' + formatDate(horizonISO()), `${modalList(all())}<p class="expiry-data-note">Datas ilustrativas de calibração para esta demonstração. O período inclui hoje e exclui datas já vencidas.</p><div class="modal-actions"><button type="button" class="btn btn-primary" data-expiry-action="close">Entendi</button></div>`);
  }
  function companyDetail(cnpj) {
    if (isPortal()) return;
    hideTooltip();
    const company = companyList().find(item => digits(item.cnpj) === digits(cnpj));
    if (!company) return;
    openModal('Cadastro da empresa', company.name, `<div class="record-detail"><div><span>Empresa</span><strong>${h(company.name)}</strong></div><div><span>CNPJ</span><strong>${h(company.cnpj)}</strong></div><div><span>Cidade</span><strong>${h(company.city || 'A informar')}</strong></div></div>${banner(company.cnpj)}<div class="modal-actions"><button type="button" class="btn" data-expiry-action="close">Fechar</button></div>`);
  }
  function devNote() {
    return '<aside class="expiry-dev-note"><span class="expiry-dev-label">NOTA DE DESENVOLVIMENTO</span><strong>Alerta antecipado dos padrões de referência</strong><p>Na versão definitiva, enviar e-mails de alerta sobre os padrões de referência dois meses antes do vencimento.</p><small>Fluxo previsto. Nenhum e-mail é enviado neste protótipo.</small></aside>';
  }
  function stateLabel(item) {
    const label = { soon: 'Vencendo em 1 mês', expired: 'Já vencido', ok: 'Em dia', unknown: 'Sem data informada' }[item.state];
    return `<span class="expiry-status expiry-status-${item.state}"><i aria-hidden="true"></i>${label}</span>`;
  }
  function rangeError() {
    if (agenda.invalidDate || (agenda.from && !validISO(agenda.from)) || (agenda.through && !validISO(agenda.through))) return 'Selecione datas válidas para o período.';
    return agenda.from && agenda.through && agenda.from > agenda.through ? 'A data final deve ser igual ou posterior à data inicial.' : '';
  }
  function inRange(value) {
    if (!agenda.from && !agenda.through) return true;
    if (!validScheduleISO(value)) return false;
    const [year, month] = value.split('-').map(Number);
    const first = validMonthISO(value) ? value + '-01' : value;
    const last = validMonthISO(value) ? iso(year, month, daysInMonth(year, month)) : value;
    return (!agenda.from || last >= agenda.from) && (!agenda.through || first <= agenda.through);
  }
  function agendaItems() {
    const companies = new Map(companyList().map(company => [digits(company.cnpj), company]));
    return catalog().map(item => {
      const entry = withSchedule(item);
      entry.client = companies.get(digits(entry.cnpj))?.name || entry.client || 'Empresa não informada';
      return entry;
    });
  }
  function agendaMatches(items) {
    if (rangeError()) return [];
    const query = fold(agenda.query.trim());
    return items.filter(item => fold([item.client, item.cnpj, item.name, item.tag, item.serial].join(' ')).includes(query) && (agenda.state === 'all' || item.state === agenda.state) && inRange(item.nextCalibrationISO));
  }
  function companyGroups(items) {
    const groups = new Map();
    items.forEach(item => {
      const key = digits(item.cnpj);
      if (!groups.has(key)) groups.set(key, { key, name: item.client, cnpj: item.cnpj, items: [] });
      groups.get(key).items.push(item);
    });
    return [...groups.values()].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR') || a.key.localeCompare(b.key));
  }
  function agendaTable(matches, items) {
    const totals = new Map(companyGroups(items).map(group => [group.key, group.items.length]));
    return `<table class="expiry-table expiry-grouped-table"><thead><tr><th class="expiry-select-column"><span class="expiry-sr-only">Selecionar equipamento</span></th><th>EQUIPAMENTO / IDENTIFICAÇÃO</th><th>PRÓXIMA CALIBRAÇÃO</th><th>CONTAGEM</th><th>SITUAÇÃO</th><th class="expiry-certificate-cell">CERTIFICADO</th></tr></thead>${companyGroups(matches).map(group => {
      const expanded = !agenda.collapsed.has(group.key), bodyId = 'expiry-company-items-' + group.key;
      const count = group.items.length, total = totals.get(group.key);
      return `<tbody data-expiry-company-group="${h(group.key)}"><tr class="expiry-company-row"><th colspan="6" scope="rowgroup"><button type="button" class="expiry-company-toggle" data-expiry-action="toggle-company" data-expiry-group-key="${h(group.key)}" aria-expanded="${expanded}" aria-controls="${h(bodyId)}"><span class="expiry-company-chevron" aria-hidden="true">${expanded ? '⌄' : '›'}</span><span class="expiry-company-name"><strong>${h(group.name)}</strong><small>${h(group.cnpj)}</small></span><span class="expiry-company-count">${count === total ? count : `${count} de ${total}`} ${total === 1 ? 'equipamento' : 'equipamentos'}</span></button></th></tr></tbody><tbody id="${h(bodyId)}" data-expiry-company-items="${h(group.key)}"${expanded ? '' : ' hidden'}>${group.items.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR') || a.tag.localeCompare(b.tag, 'pt-BR')).map(item => `<tr data-expiry-equipment-id="${h(item.id)}" data-expiry-state="${item.state}" data-expiry-search="${h(fold([item.client, item.cnpj, item.name, item.tag, item.serial].join(' ')))}"${agenda.selectedId === item.id ? ' class="is-selected"' : ''}><td class="expiry-select-column"><input type="radio" name="calibrationEquipment" id="expiry-select-${h(item.id)}" value="${h(item.id)}" data-expiry-select aria-label="Selecionar ${h(item.name)} ${h(item.tag)} de ${h(item.client)}"${agenda.selectedId === item.id ? ' checked' : ''}></td><td class="client-cell"><label class="expiry-equipment-choice" for="expiry-select-${h(item.id)}"><strong>${h(item.name)}</strong><span>${h(item.tag)}${item.serial ? ` · Série: ${h(item.serial)}` : ''}</span></label></td><td>${formatDate(item.nextCalibrationISO)}</td><td>${h(daysLabel(item))}</td><td>${stateLabel(item)}</td><td class="expiry-certificate-cell"><button type="button" class="btn expiry-certificate-button" data-expiry-action="certificates" data-expiry-equipment-id="${h(item.id)}" aria-label="Consultar certificado de ${h(item.name)} ${h(item.tag)} de ${h(item.client)}">Consultar certificado</button></td></tr>`).join('')}</tbody>`;
    }).join('')}</table>`;
  }
  function selectionState(panel, matches) {
    const selected = matches.find(item => item.id === agenda.selectedId);
    if (!selected) agenda.selectedId = '';
    panel.querySelectorAll('[data-expiry-select]').forEach(input => {
      input.checked = input.value === agenda.selectedId;
      input.closest('tr').classList.toggle('is-selected', input.checked);
    });
    const button = panel.querySelector('[data-expiry-action="open-equipment"]');
    button.disabled = !selected;
    button.dataset.expiryEquipmentId = selected?.id || '';
    panel.querySelector('[data-expiry-selection]').textContent = selected ? `${selected.tag} · ${selected.name} · ${selected.client}` : 'Selecione um equipamento para abrir o cadastro.';
  }
  function refreshAgenda(panel) {
    if (isPortal() || !panel) return;
    const items = agendaItems(), matches = agendaMatches(items), error = rangeError();
    if (!matches.some(item => item.id === agenda.selectedId)) agenda.selectedId = '';
    panel.querySelector('[data-expiry-table]').innerHTML = agendaTable(matches, items);
    panel.querySelector('.expiry-empty').hidden = matches.length > 0 || Boolean(error);
    const errorElement = panel.querySelector('[data-expiry-range-error]');
    errorElement.textContent = error; errorElement.hidden = !error;
    const through = panel.querySelector('#calibrationExpiryThrough');
    through.setCustomValidity(error); through.setAttribute('aria-invalid', String(Boolean(error)));
    panel.querySelector('#calibrationExpiryFrom').setAttribute('aria-invalid', String(Boolean(error)));
    const count = companyGroups(matches).length;
    panel.querySelector('[data-expiry-result]').textContent = `${matches.length} ${matches.length === 1 ? 'equipamento' : 'equipamentos'} · ${count} ${count === 1 ? 'empresa' : 'empresas'}`;
    const toggle = panel.querySelector('[data-expiry-action="toggle-all"]');
    toggle.disabled = !count;
    toggle.textContent = companyGroups(matches).some(group => !agenda.collapsed.has(group.key)) ? 'Recolher empresas' : 'Expandir empresas';
    selectionState(panel, matches);
  }
  function renderCalibrations() {
    if (isPortal()) return '';
    const items = agendaItems(), matches = agendaMatches(items), error = rangeError();
    if (!matches.some(item => item.id === agenda.selectedId)) agenda.selectedId = '';
    const selected = matches.find(item => item.id === agenda.selectedId), count = companyGroups(matches).length;
    return `${heading('Calibrações', 'Acompanhe a próxima calibração de cada instrumento do catálogo.', '<button type="button" class="btn btn-primary" data-expiry-action="open">Ver alertas de vencimento</button>')}${banner()}
      <section class="panel table-panel expiry-panel"><div class="expiry-section-head"><div><h2>Agenda de calibração dos equipamentos</h2><p>Equipamentos agrupados por empresa · expanda ou recolha cada grupo</p></div></div><div class="expiry-agenda-filters"><label class="expiry-agenda-filter expiry-agenda-search"><span>Buscar equipamento ou empresa</span><input type="search" class="expiry-search" value="${h(agenda.query)}" aria-label="Buscar equipamento, empresa ou identificação" placeholder="Nome, identificação, série ou documento"></label><label class="expiry-agenda-filter"><span>Situação</span><select id="calibrationExpiryFilter" class="expiry-filter" name="calibrationExpiryFilter">${[['all', 'Todos os equipamentos'], ['soon', 'Vencendo em 1 mês'], ['expired', 'Já vencidos'], ['ok', 'Em dia'], ['unknown', 'Sem data informada']].map(([value, label]) => `<option value="${value}"${agenda.state === value ? ' selected' : ''}>${label}</option>`).join('')}</select></label><fieldset class="expiry-date-range"><legend>Próxima calibração</legend><label class="expiry-agenda-filter"><span>De</span><input type="date" id="calibrationExpiryFrom" min="1000-01-01" max="9999-12-31" value="${h(agenda.from)}" aria-describedby="expiryRangeHelp expiryRangeError" aria-invalid="${Boolean(error)}"></label><label class="expiry-agenda-filter"><span>Até</span><input type="date" id="calibrationExpiryThrough" min="1000-01-01" max="9999-12-31" value="${h(agenda.through)}" aria-describedby="expiryRangeHelp expiryRangeError" aria-invalid="${Boolean(error)}"></label></fieldset></div><p class="expiry-range-help" id="expiryRangeHelp">O período inclui as duas datas. Equipamentos com apenas mês e ano são considerados durante todo o mês.</p><p class="expiry-range-error" id="expiryRangeError" data-expiry-range-error role="alert"${error ? '' : ' hidden'}>${h(error)}</p><div class="expiry-agenda-actions"><span data-expiry-selection role="status" aria-live="polite">${selected ? h(`${selected.tag} · ${selected.name} · ${selected.client}`) : 'Selecione um equipamento para abrir o cadastro.'}</span><button type="button" class="btn btn-primary" data-expiry-action="open-equipment" data-expiry-equipment-id="${h(selected?.id || '')}"${selected ? '' : ' disabled'}>Abrir equipamento</button></div><div class="table-scroll" data-expiry-table tabindex="0" role="region" aria-label="Equipamentos agrupados por empresa, com rolagem horizontal">${agendaTable(matches, items)}</div><div class="expiry-empty"${matches.length || error ? ' hidden' : ''}><strong>Nenhum equipamento encontrado.</strong><span>Revise a busca, a situação ou o período da próxima calibração.</span></div><div class="expiry-table-footer"><span data-expiry-result aria-live="polite">${matches.length} ${matches.length === 1 ? 'equipamento' : 'equipamentos'} · ${count} ${count === 1 ? 'empresa' : 'empresas'}</span><div class="expiry-footer-actions"><button type="button" class="expiry-text-button" data-expiry-action="toggle-all"${count ? '' : ' disabled'}>${companyGroups(matches).some(group => !agenda.collapsed.has(group.key)) ? 'Recolher empresas' : 'Expandir empresas'}</button><button type="button" class="expiry-text-button" data-expiry-action="reset">Limpar filtros</button></div></div></section><p class="expiry-data-note">Datas ilustrativas, salvas neste navegador. Equipamentos sem data não entram no filtro de período. O prazo da OS é acompanhado separadamente.</p>`;
  }
  function filterRows(control) {
    if (isPortal()) return;
    const panel = control.closest('.expiry-panel');
    if (!panel) return;
    agenda.query = panel.querySelector('.expiry-search').value;
    agenda.state = panel.querySelector('#calibrationExpiryFilter').value;
    agenda.from = panel.querySelector('#calibrationExpiryFrom').value;
    agenda.through = panel.querySelector('#calibrationExpiryThrough').value;
    agenda.invalidDate = ['#calibrationExpiryFrom', '#calibrationExpiryThrough'].some(selector => panel.querySelector(selector).validity?.badInput);
    refreshAgenda(panel);
  }
  function toggleCompany(control) {
    const panel = control.closest('.expiry-panel'), key = control.dataset.expiryGroupKey;
    if (isPortal() || !panel || !companyGroups(agendaMatches(agendaItems())).some(group => group.key === key)) return;
    agenda.collapsed.has(key) ? agenda.collapsed.delete(key) : agenda.collapsed.add(key);
    const expanded = !agenda.collapsed.has(key);
    const body = [...panel.querySelectorAll('[data-expiry-company-items]')].find(element => element.dataset.expiryCompanyItems === key);
    body.hidden = !expanded; control.setAttribute('aria-expanded', String(expanded));
    control.querySelector('.expiry-company-chevron').textContent = expanded ? '⌄' : '›';
    panel.querySelector('[data-expiry-action="toggle-all"]').textContent = companyGroups(agendaMatches(agendaItems())).some(group => !agenda.collapsed.has(group.key)) ? 'Recolher empresas' : 'Expandir empresas';
  }
  function openEquipment(control) {
    const panel = control.closest('.expiry-panel');
    if (isPortal() || !panel || control.disabled) return;
    const selected = agendaMatches(agendaItems()).find(item => item.id === agenda.selectedId);
    const equipment = selected && window.ancalEquipment?.get(selected.id);
    if (!equipment || equipment.incomplete || !window.ancalEquipmentWorkspace?.showDetail) {
      agenda.selectedId = ''; refreshAgenda(panel); showToast('Selecione um equipamento disponível para abrir o cadastro.'); return;
    }
    window.ancalEquipmentWorkspace.showDetail(equipment.id);
  }
  function consultCertificates(control) {
    const panel = control.closest('.expiry-panel');
    const row = control.closest('tr[data-expiry-equipment-id]');
    if (isPortal() || !panel || !row || control.disabled) return;
    const id = row.dataset.expiryEquipmentId;
    const match = agendaMatches(agendaItems()).find(item => item.id === id);
    const equipment = match && window.ancalEquipment?.get(id);
    if (!equipment || equipment.incomplete) return showToast('Equipamento indisponível para consulta.');
    const history = window.ancalEquipmentWorkspace?.getHistory(id);
    if (!history?.equipment || !window.ancalCertificatesUI?.open) return showToast('A consulta de certificados não está disponível.');
    const certificates = (history.certificates || []).map(item => window.ancalCertificates?.get(item.id)).filter(item => item && item.equipmentId === id && digits(item.cnpj) === digits(equipment.cnpj)).sort((a, b) => String(b.calibrationDateISO || '').localeCompare(String(a.calibrationDateISO || '')) || String(b.createdAt || '').localeCompare(String(a.createdAt || '')) || String(a.code).localeCompare(String(b.code), 'pt-BR'));
    if (certificates.length === 1) return window.ancalCertificatesUI.open(certificates[0].id);
    const statusLabels = { signed: 'Assinado', awaiting_signature: 'Aguardando assinatura', cancelled: 'Cancelado' };
    const content = certificates.length ? `<ul class="expiry-certificate-list">${certificates.map(certificate => `<li data-expiry-certificate-item="${h(certificate.id)}"><div><strong>${h(certificate.code)}</strong><span>${h(certificate.orderId)} · Calibração: ${formatDate(certificate.calibrationDateISO)}</span><small>${h(statusLabels[certificate.status] || 'Situação não informada')}</small></div><button type="button" class="btn expiry-certificate-button" data-certificate-open="${h(certificate.id)}" aria-label="Consultar certificado ${h(certificate.code)}">Consultar certificado</button></li>`).join('')}</ul>` : '<div class="expiry-modal-empty"><strong>Nenhum certificado cadastrado para este equipamento.</strong><span>Os certificados aparecerão aqui quando forem registrados.</span></div>';
    openModal('Certificados do equipamento', `${equipment.name} · ${equipment.tag} · ${equipment.client}`, `<div data-expiry-certificates-list>${content}</div><div class="modal-actions"><button type="button" class="btn" data-expiry-action="close">Fechar</button></div>`);
  }
  function hideTooltip() {
    if (!activeTooltip) return;
    const { button, tooltip } = activeTooltip;
    tooltip.classList.remove('is-floating', 'is-below');
    tooltip.style.left = ''; tooltip.style.top = '';
    if (button.isConnected) button.appendChild(tooltip); else tooltip.remove();
    activeTooltip = null;
  }
  function showTooltip(button) {
    if (activeTooltip?.button === button) return;
    hideTooltip();
    const tooltip = button.querySelector('.expiry-tooltip');
    if (!tooltip || typeof button.getBoundingClientRect !== 'function') return;
    const rect = button.getBoundingClientRect();
    // Mount in the document layer so table scrolling cannot clip the tooltip.
    document.body.appendChild(tooltip);
    tooltip.classList.add('is-floating');
    const bounds = tooltip.getBoundingClientRect();
    const width = bounds.width || 160, height = bounds.height || 30;
    const center = Math.max(width / 2 + 10, Math.min(window.innerWidth - width / 2 - 10, rect.left + rect.width / 2));
    const below = rect.top < height + 12;
    tooltip.style.left = center + 'px';
    tooltip.style.top = (below ? rect.bottom + 9 : rect.top - height - 9) + 'px';
    tooltip.classList.toggle('is-below', below);
    activeTooltip = { button, tooltip };
  }

  document.addEventListener('click', event => {
    const control = event.target.closest('[data-expiry-action]') || event.target.closest('[data-expiry-company]');
    if (!control) return;
    const cnpj = control.dataset.expiryCnpj || control.dataset.expiryCompany;
    switch (control.dataset.expiryAction || 'open') {
      case 'open': if (cnpj) openCompany(cnpj); else openAll(); break;
      case 'company': if (cnpj) companyDetail(cnpj); break;
      case 'close': closeModal(); break;
      case 'toggle-company': toggleCompany(control); break;
      case 'open-equipment': openEquipment(control); break;
      case 'certificates': consultCertificates(control); break;
      case 'toggle-all': {
        const panel = control.closest('.expiry-panel');
        if (isPortal() || !panel) return;
        const groups = companyGroups(agendaMatches(agendaItems()));
        const collapse = groups.some(group => !agenda.collapsed.has(group.key));
        groups.forEach(group => collapse ? agenda.collapsed.add(group.key) : agenda.collapsed.delete(group.key));
        refreshAgenda(panel); break;
      }
      case 'reset': {
        const panel = control.closest('.expiry-panel');
        if (isPortal() || !panel) return;
        Object.assign(agenda, { query: '', state: 'all', from: '', through: '', invalidDate: false, selectedId: '' });
        panel.querySelector('.expiry-search').value = '';
        panel.querySelector('#calibrationExpiryFilter').value = 'all';
        panel.querySelector('#calibrationExpiryFrom').value = '';
        panel.querySelector('#calibrationExpiryThrough').value = '';
        refreshAgenda(panel); break;
      }
    }
  });
  document.addEventListener('input', event => { if (event.target.matches('.expiry-search,#calibrationExpiryFrom,#calibrationExpiryThrough')) filterRows(event.target); });
  document.addEventListener('change', event => {
    if (isPortal()) return;
    if (event.target.matches('#calibrationExpiryFilter,#calibrationExpiryFrom,#calibrationExpiryThrough')) filterRows(event.target);
    if (event.target.matches('[data-expiry-select]')) {
      const panel = event.target.closest('.expiry-panel');
      if (!panel) return;
      const matches = agendaMatches(agendaItems());
      agenda.selectedId = event.target.checked && matches.some(item => item.id === event.target.value) ? event.target.value : '';
      selectionState(panel, matches);
    }
  });
  ['ancal-equipment-changed', 'ancal-access-changed'].forEach(name => document.addEventListener(name, () => {
    if (!isPortal()) refreshAgenda(document.querySelector('.expiry-panel'));
  }));
  document.addEventListener('pointerover', event => { const button = event.target.closest('.expiry-client-indicator'); if (button) showTooltip(button); });
  document.addEventListener('focusin', event => { const button = event.target.closest('.expiry-client-indicator'); if (button) showTooltip(button); });
  document.addEventListener('pointerout', event => {
    if (activeTooltip && !activeTooltip.button.contains(event.relatedTarget) && !activeTooltip.button.matches(':focus-visible')) hideTooltip();
  });
  document.addEventListener('focusout', event => { if (activeTooltip && !activeTooltip.button.contains(event.relatedTarget)) hideTooltip(); });
  window.addEventListener?.('scroll', hideTooltip, true);
  window.addEventListener?.('resize', hideTooltip);

  initialize();
  window.ancalExpiry = { todayISO, horizonISO, forCompany, all, scheduleFor, badge, banner, openCompany, openAll, companyDetail, devNote, renderCalibrations };
})();
