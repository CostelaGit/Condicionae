const app = document.querySelector("#app");
const pageTitle = document.querySelector("#page-title");
const toast = document.querySelector("#toast");
const titles = {
  dashboard:"Visão geral", maintainer:"Dados da mantenedora", users:"Usuários e técnicos", clients:"Clientes e instalações",
  equipment:"Equipamentos", scopes:"Tipos e escopos", plans:"Planos de manutenção",
  visits:"Visitas", documents:"Documentos"
};

async function api(path, options={}) {
  const response = await fetch(path, options);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Erro na requisição.");
  return data;
}

function showToast(message, error=false) {
  toast.textContent = message;
  toast.className = error ? "error" : "";
  toast.style.display = "block";
  setTimeout(() => toast.style.display="none", 3500);
}

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#039;" }[char]));
}

function formDataChecked(form, name) {
  return form.elements[name]?.checked ? 1 : 0;
}

function card(title, body) {
  return `<section class="card"><h2>${esc(title)}</h2>${body}</section>`;
}

async function renderDashboard() {
  const data = await api("/api/summary");
  app.innerHTML = `
    <div class="grid">
      ${Object.entries({Clientes:data.counts.clients,Instalações:data.counts.installations,Equipamentos:data.counts.equipment,Visitas:data.counts.visits}).map(([label,value]) => `<div class="card"><div>${label}</div><div class="metric">${value}</div></div>`).join("")}
    </div>
    ${card("Vencimentos atrasados", data.overdueTasks.length ? `<div class="table-wrap"><table><thead><tr><th>Vencimento</th><th>Instalação</th><th>TAG</th></tr></thead><tbody>${data.overdueTasks.map(t => `<tr><td><span class="badge overdue">${esc(t.due_date)}</span></td><td>${esc(t.installation_name)}</td><td>${esc(t.tag)}</td></tr>`).join("")}</tbody></table></div>` : "<p>Nenhum vencimento atrasado.</p>")}`;
}

async function renderMaintainer() {
  const [maintainers,responsibles] = await Promise.all([api("/api/maintainers"),api("/api/technical-responsibles")]);
  const m = maintainers[0] || {};
  app.innerHTML = `<div class="two-col">${card("Dados da mantenedora", `
    <form id="maintainer-form" class="form-grid">
      ${[
        ["Razão social","legal_name"],["Nome fantasia","trade_name"],["CNPJ","cnpj"],["Inscrição estadual","state_registration"],
        ["Endereço","address"],["Telefone","phone"],["E-mail","email"],["Nome da marca","brand_name"],["Código do formulário","document_code"],["Revisão","document_revision"]
      ].map(([label,name]) => `<label>${label}<input name="${name}" value="${esc(m[name]||"")}"></label>`).join("")}
      <div class="form-actions"><button class="btn" type="submit">Salvar mantenedora</button></div>
    </form>`)}
    ${card("Responsável técnico", `
      <form id="responsible-form" class="form-grid">
        <label>Nome<input name="name" required></label>
        <label>Registro profissional<input name="professional_record"></label>
        <label>Conselho<input name="council"></label>
        <div class="form-actions"><button class="btn" type="submit">Adicionar responsável</button></div>
      </form>
      ${responsibles.length ? `<div class="table-wrap"><table><thead><tr><th>Nome</th><th>Registro</th><th>Conselho</th><th>Status</th><th>Ações</th></tr></thead><tbody>${responsibles.map(r=>`<tr>
        <td>${esc(r.name)}</td><td>${esc(r.professional_record||"—")}</td><td>${esc(r.council||"—")}</td>
        <td><span class="badge ${r.active?"ok":"overdue"}">${r.active?"Ativo":"Inativo"}</span></td>
        <td><button class="btn secondary maintainer-responsible-status" data-id="${r.id}" data-active="${r.active?0:1}">${r.active?"Desativar":"Ativar"}</button>
        <button class="btn danger maintainer-responsible-delete" data-id="${r.id}">Excluir</button></td>
      </tr>`).join("")}</tbody></table></div>`:"<p>Nenhum responsável cadastrado.</p>"}
    `)}</div>`;
  document.querySelector("#maintainer-form").addEventListener("submit", async event => {
    event.preventDefault();
    const body = Object.fromEntries(new FormData(event.target));
    await api("/api/maintainers",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
    showToast("Mantenedora salva.");
  });
  document.querySelector("#responsible-form").addEventListener("submit", async event => {
    event.preventDefault();
    const body = Object.fromEntries(new FormData(event.target));
    await api("/api/technical-responsibles",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
    showToast("Responsável cadastrado.");
    renderMaintainer();
  });
  document.querySelectorAll(".maintainer-responsible-status").forEach(button => button.onclick = async () => {
    await api(`/api/technical-responsibles/${button.dataset.id}/status`, {
      method:"PATCH",
      headers:{"Content-Type":"application/json"},
      body:JSON.stringify({active:Number(button.dataset.active)})
    });
    showToast(Number(button.dataset.active) ? "Responsável ativado." : "Responsável desativado.");
    renderMaintainer();
  });
  document.querySelectorAll(".maintainer-responsible-delete").forEach(button => button.onclick = async () => {
    if (!confirm("Excluir este responsável técnico?")) return;
    await api(`/api/technical-responsibles/${button.dataset.id}`, {method:"DELETE"});
    showToast("Responsável excluído.");
    renderMaintainer();
  });
}

async function renderUsers() {
  const [users,responsibles] = await Promise.all([
    api("/api/users"),
    api("/api/technical-responsibles")
  ]);
  const roleLabels = {
    admin:"Administrador",
    technician:"Técnico",
    technical_responsible:"Responsável técnico"
  };
  app.innerHTML = `<div class="two-col">
    ${card("Adicionar usuário ou técnico", `
      <form id="user-form" class="form-grid">
        <label>Nome completo<input name="name" required></label>
        <label>E-mail<input type="email" name="email" required></label>
        <label>Senha inicial<input type="password" name="password" minlength="6" required></label>
        <label>Perfil
          <select name="role" required>
            <option value="technician">Técnico</option>
            <option value="admin">Administrador</option>
            <option value="technical_responsible">Responsável técnico</option>
          </select>
        </label>
        <div class="form-actions"><button class="btn" type="submit">Cadastrar usuário</button></div>
      </form>
    `)}
    ${card("Usuários cadastrados", users.length ? `
      <div class="table-wrap"><table>
        <thead><tr><th>Nome</th><th>E-mail</th><th>Perfil</th><th>Status</th><th>Ações</th></tr></thead>
        <tbody>${users.map(user => `
          <tr>
            <td><strong>${esc(user.name)}</strong></td>
            <td>${esc(user.email)}</td>
            <td>${esc(roleLabels[user.role] || user.role)}</td>
            <td><span class="badge ${user.active ? "ok" : "overdue"}">${user.active ? "Ativo" : "Inativo"}</span></td>
            <td>
              <button class="btn secondary user-status" data-id="${user.id}" data-active="${user.active ? 0 : 1}">${user.active ? "Desativar" : "Ativar"}</button>
              <button class="btn danger user-delete" data-id="${user.id}">Excluir</button>
            </td>
          </tr>`).join("")}</tbody>
      </table></div>
    ` : "<p>Nenhum usuário cadastrado.</p>")}
  </div>
  ${card("Responsáveis técnicos cadastrados", responsibles.length ? `
    <div class="table-wrap"><table><thead><tr><th>Nome</th><th>Registro profissional</th><th>Conselho</th><th>Status</th><th>Ações</th></tr></thead>
    <tbody>${responsibles.map(item => `<tr>
      <td>${esc(item.name)}</td>
      <td>${esc(item.professional_record||"—")}</td>
      <td>${esc(item.council||"—")}</td>
      <td><span class="badge ${item.active?"ok":"overdue"}">${item.active?"Ativo":"Inativo"}</span></td>
      <td>
        <button class="btn secondary responsible-status" data-id="${item.id}" data-active="${item.active?0:1}">${item.active?"Desativar":"Ativar"}</button>
        <button class="btn danger responsible-delete" data-id="${item.id}">Excluir</button>
      </td>
    </tr>`).join("")}</tbody></table></div>
  ` : "<p>Responsáveis técnicos também podem ser cadastrados em Mantenedora.</p>")}`;

  document.querySelector("#user-form").addEventListener("submit", async event => {
    event.preventDefault();
    const body = Object.fromEntries(new FormData(event.target));
    await api("/api/users", {
      method:"POST",
      headers:{"Content-Type":"application/json"},
      body:JSON.stringify(body)
    });
    showToast("Usuário ou técnico cadastrado.");
    renderUsers();
  });
  document.querySelectorAll(".user-status").forEach(button => button.onclick = async () => {
    await api(`/api/users/${button.dataset.id}/status`, {
      method:"PATCH",
      headers:{"Content-Type":"application/json"},
      body:JSON.stringify({active:Number(button.dataset.active)})
    });
    showToast(Number(button.dataset.active) ? "Usuário ativado." : "Usuário desativado.");
    renderUsers();
  });
  document.querySelectorAll(".user-delete").forEach(button => button.onclick = async () => {
    if (!confirm("Excluir este usuário?")) return;
    try {
      await api(`/api/users/${button.dataset.id}`, {method:"DELETE"});
      showToast("Usuário excluído.");
      renderUsers();
    } catch (error) {
      showToast(error.message, true);
    }
  });
  document.querySelectorAll(".responsible-status").forEach(button => button.onclick = async () => {
    await api(`/api/technical-responsibles/${button.dataset.id}/status`, {
      method:"PATCH",
      headers:{"Content-Type":"application/json"},
      body:JSON.stringify({active:Number(button.dataset.active)})
    });
    showToast(Number(button.dataset.active) ? "Responsável ativado." : "Responsável desativado.");
    renderUsers();
  });
  document.querySelectorAll(".responsible-delete").forEach(button => button.onclick = async () => {
    if (!confirm("Excluir este responsável técnico?")) return;
    await api(`/api/technical-responsibles/${button.dataset.id}`, {method:"DELETE"});
    showToast("Responsável excluído.");
    renderUsers();
  });
}

async function renderClients() {
  const [clients,installations] = await Promise.all([api("/api/clients"),api("/api/installations")]);
  app.innerHTML = `<div class="two-col">
    ${card("Novo cliente", `<form id="client-form" class="form-grid">
      <label>Nome / razão social<input name="name" required></label>
      <label>CNPJ / documento<input name="cnpj"></label>
      <label>Inscrição estadual<input name="state_registration"></label>
      <label>Telefone<input name="phone"></label>
      <label>E-mail<input name="email"></label>
      <label>Observações<textarea name="notes"></textarea></label>
      <label>Logo do cliente (opcional)<input type="file" name="logo" accept="image/png,image/jpeg,image/webp"></label>
      <div class="form-actions"><button class="btn" type="submit">Cadastrar cliente</button></div>
    </form>`)}
    ${card("Nova instalação", `<form id="installation-form" class="form-grid">
      <label>Cliente<select name="client_id" required>${clients.map(c=>`<option value="${c.id}">${esc(c.name)}</option>`).join("")}</select></label>
      <label>Nome da unidade<input name="name" required></label>
      <label>Endereço<input name="address"></label>
      <label>Bairro<input name="neighborhood"></label>
      <label>Cidade<input name="city"></label>
      <label>UF<input name="state" maxlength="2"></label>
      <label>CEP<input name="zip_code"></label>
      <label>Contato<input name="contact_name"></label>
      <label>Telefone<input name="phone"></label>
      <label>E-mail<input name="email"></label>
      <div class="form-actions"><button class="btn" type="submit">Cadastrar instalação</button></div>
    </form>`)}
  </div>
  ${card("Clientes cadastrados", `<div class="table-wrap"><table><thead><tr><th>Logo</th><th>Cliente</th><th>CNPJ</th><th>Contato</th><th>Status</th><th>Ações</th></tr></thead><tbody>${clients.map(client=>`<tr>
    <td>${client.logo_url?`<img class="client-logo" src="${esc(client.logo_url)}" alt="Logo de ${esc(client.name)}">`:"—"}</td>
    <td><strong>${esc(client.name)}</strong></td><td>${esc(client.cnpj||"—")}</td><td>${esc(client.phone||client.email||"—")}</td>
    <td><span class="badge ${client.active?"ok":"overdue"}">${client.active?"Ativo":"Inativo"}</span></td>
    <td>
      <form class="client-logo-form" data-id="${client.id}"><input type="file" name="logo" accept="image/png,image/jpeg,image/webp" required aria-label="Selecionar logo para ${esc(client.name)}"><button class="btn secondary" type="submit">${client.logo_url?"Alterar logo":"Adicionar logo"}</button></form>
      <button class="btn secondary client-status" data-id="${client.id}" data-active="${client.active?0:1}">${client.active?"Desativar":"Ativar"}</button>
      <button class="btn danger client-delete" data-id="${client.id}">Excluir</button>
    </td></tr>`).join("")||'<tr><td colspan="6">Nenhum cliente cadastrado.</td></tr>'}</tbody></table></div>`)}
  ${card("Instalações", `<div class="table-wrap"><table><thead><tr><th>Cliente</th><th>Instalação</th><th>Cidade/UF</th><th>Contato</th></tr></thead><tbody>${installations.map(i=>`<tr><td>${esc(i.client_name)}</td><td>${esc(i.name)}</td><td>${esc([i.city,i.state].filter(Boolean).join(" / "))}</td><td>${esc(i.phone||i.email||"—")}</td></tr>`).join("")||'<tr><td colspan="4">Nenhuma instalação cadastrada.</td></tr>'}</tbody></table></div>`)}`;
  document.querySelector("#client-form").addEventListener("submit", async event => {
    event.preventDefault();
    await api("/api/clients",{method:"POST",body:new FormData(event.target)});
    showToast("Cliente cadastrado."); renderClients();
  });
  document.querySelectorAll(".client-logo-form").forEach(form => form.onsubmit = async event => {
    event.preventDefault();
    try {
      await api(`/api/clients/${form.dataset.id}/logo`,{method:"POST",body:new FormData(form)});
      showToast("Logo do cliente salvo.");
      renderClients();
    } catch(error) {
      showToast(error.message,true);
    }
  });
  document.querySelector("#installation-form").onsubmit = async event => {
    event.preventDefault();
    await api("/api/installations",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(Object.fromEntries(new FormData(event.target)))});
    showToast("Instalação cadastrada."); renderClients();
  };
  document.querySelectorAll(".client-status").forEach(button => button.onclick = async () => {
    await api(`/api/clients/${button.dataset.id}/status`, {
      method:"PATCH",
      headers:{"Content-Type":"application/json"},
      body:JSON.stringify({active:Number(button.dataset.active)})
    });
    showToast(Number(button.dataset.active) ? "Cliente ativado." : "Cliente desativado.");
    renderClients();
  });
  document.querySelectorAll(".client-delete").forEach(button => button.onclick = async () => {
    if (!confirm("Excluir este cliente? Esta ação só é permitida sem instalações ou histórico.")) return;
    try {
      await api(`/api/clients/${button.dataset.id}`, {method:"DELETE"});
      showToast("Cliente excluído.");
      renderClients();
    } catch (error) {
      showToast(error.message, true);
    }
  });
}

async function renderEquipment() {
  const [equipment,installations,types] = await Promise.all([api("/api/equipment"),api("/api/installations"),api("/api/equipment-types")]);
  app.innerHTML = `<div class="two-col">
    ${card("Novo equipamento", `<form id="equipment-form" class="form-grid">
      <label>Instalação<select name="installation_id" required>${installations.map(i=>`<option value="${i.id}">${esc(i.client_name)} — ${esc(i.name)}</option>`).join("")}</select></label>
      <label>Tipo<select name="equipment_type_id" required>${types.map(t=>`<option value="${t.id}">${esc(t.name)}</option>`).join("")}</select></label>
      <label>TAG / código<input name="tag" required></label>
      <label>Ambiente / localização<input name="environment"></label>
      <label>Modelo<input name="model"></label>
      <label>Fabricante<input name="manufacturer"></label>
      <label>Capacidade<input name="capacity"></label>
      <label>Fluido refrigerante<input name="refrigerant"></label>
      <label>Data de instalação<input type="date" name="installed_at"></label>
      <label>Observações<textarea name="observations"></textarea></label>
      <div class="form-actions"><button class="btn" type="submit">Cadastrar equipamento</button></div>
    </form>`)}
    ${card("Equipamentos", `<div class="table-wrap"><table><thead><tr><th>TAG</th><th>Tipo</th><th>Instalação</th><th>Modelo</th><th>Status</th><th>Ações</th></tr></thead><tbody>${equipment.map(e=>`<tr><td><strong>${esc(e.tag)}</strong></td><td>${esc(e.type_name)}</td><td>${esc(e.installation_name)}</td><td>${esc(e.model||"—")}</td><td><span class="badge ${e.active?"ok":"overdue"}">${e.active?"Ativo":"Inativo"}</span></td><td><button class="btn secondary equipment-status" data-id="${e.id}" data-active="${e.active?0:1}">${e.active?"Desativar":"Ativar"}</button> <button class="btn danger equipment-delete" data-id="${e.id}">Excluir</button></td></tr>`).join("")||'<tr><td colspan="6">Nenhum equipamento cadastrado.</td></tr>'}</tbody></table></div>`) }
  </div>`;
  document.querySelector("#equipment-form").onsubmit = async event => {
    event.preventDefault();
    await api("/api/equipment",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(Object.fromEntries(new FormData(event.target)))});
    showToast("Equipamento cadastrado."); renderEquipment();
  };
  document.querySelectorAll(".equipment-status").forEach(button => button.onclick = async () => {
    await api(`/api/equipment/${button.dataset.id}/status`,{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({active:Number(button.dataset.active)})});
    showToast(Number(button.dataset.active)?"Equipamento ativado.":"Equipamento desativado."); renderEquipment();
  });
  document.querySelectorAll(".equipment-delete").forEach(button => button.onclick = async () => {
    if (!confirm("Excluir este equipamento?")) return;
    try {
      await api(`/api/equipment/${button.dataset.id}`,{method:"DELETE"});
      showToast("Equipamento excluído."); renderEquipment();
    } catch(error){ showToast(error.message,true); }
  });
}

async function renderScopes() {
  const [types,periods,scopes] = await Promise.all([api("/api/equipment-types"),api("/api/periods"),api("/api/scopes")]);
  app.innerHTML = `<div class="three-col">
    ${card("Tipo de equipamento", `<form id="type-form" class="form-grid"><label>Nome<input name="name" required></label><label>Descrição<input name="description"></label><div class="form-actions"><button class="btn" type="submit">Adicionar</button></div></form><hr>${types.map(t=>`<div><strong>${esc(t.name)}</strong></div>`).join("")}`)}
    ${card("Periodicidade", `<form id="period-form" class="form-grid"><label>Nome<input name="name" required></label><label>Intervalo<input name="interval_value" type="number" min="1"></label><label>Unidade<select name="interval_unit"><option value="day">Dias</option><option value="week">Semanas</option><option value="month">Meses</option><option value="year">Anos</option></select></label><div class="form-actions"><button class="btn" type="submit">Adicionar</button></div></form><hr>${periods.map(p=>`<div><strong>${esc(p.name)}</strong> — ${p.interval_value?`${p.interval_value} ${esc(p.interval_unit)}`:"intervalo não definido"}</div>`).join("")}`)}
    ${card("Novo escopo", `<form id="scope-form" class="form-grid"><label>Tipo<select name="equipment_type_id" required>${types.map(t=>`<option value="${t.id}">${esc(t.name)}</option>`).join("")}</select></label><label>Periodicidade<select name="period_id" required>${periods.map(p=>`<option value="${p.id}">${esc(p.name)}</option>`).join("")}</select></label><label>Nome<input name="name"></label><label>Vigência inicial<input type="date" name="valid_from" value="${new Date().toISOString().slice(0,10)}" required></label><div class="form-actions"><button class="btn" type="submit">Criar escopo</button></div></form>`)}
  </div>
  ${card("Ações dos escopos", scopes.length ? scopes.map(scope=>`
    <div class="checklist">
      <div class="checklist-header">${esc(scope.equipment_type_name)} — ${esc(scope.period_name)} — ${esc(scope.name||"")}
        <button class="btn danger clear-scope-actions" data-scope="${scope.id}" style="float:right">Apagar todas as ações</button>
      </div>
      ${scope.actions.length ? scope.actions.map(a=>`
        <form class="action-row action-edit-form" data-action="${a.id}">
          <input type="hidden" name="active" value="${a.active}">
          <div>
            <input name="name" value="${esc(a.name)}" required>
            <textarea name="instruction" placeholder="Instrução opcional">${esc(a.instruction||"")}</textarea>
          </div>
          <input name="category" value="${esc(a.category)}" aria-label="Categoria">
          <div>
            <input name="measurement_unit" value="${esc(a.measurement_unit||"")}" placeholder="Unidade da medição">
            <label><input type="checkbox" name="requires_measurement" ${a.requires_measurement?"checked":""}> Exige medição</label>
            <label><input type="checkbox" name="allow_na" ${a.allow_na?"checked":""}> Permite N/A</label>
          </div>
          <div>
            <input name="display_order" type="number" value="${a.display_order}" aria-label="Ordem">
            <span class="badge ${a.active?"ok":"overdue"}">${a.active?"Ativa":"Inativa"}</span>
            <button class="btn secondary" type="submit">Salvar</button>
            <button class="btn secondary action-status" type="button" data-id="${a.id}" data-active="${a.active?0:1}">${a.active?"Desativar":"Ativar"}</button>
            <button class="btn danger action-delete" type="button" data-id="${a.id}">Excluir</button>
          </div>
        </form>`).join("") : '<div class="action-row"><div>Nenhuma ação cadastrada neste escopo.</div></div>'}
      <form class="action-form form-grid" data-scope="${scope.id}">
        <input name="name" placeholder="Nova ação" required>
        <input name="instruction" placeholder="Instrução opcional">
        <input name="category" placeholder="Categoria" value="Geral">
        <input name="measurement_unit" placeholder="Unidade da medição">
        <label><input type="checkbox" name="requires_measurement"> Exige medição</label>
        <label><input type="checkbox" name="allow_na" checked> Permite N/A</label>
        <div class="form-actions"><button class="btn secondary" type="submit">Adicionar ação</button></div>
      </form>
    </div>`).join("") : "<p>Nenhum escopo cadastrado.</p>")}`;
  for (const [id, path] of [["type-form","/api/equipment-types"],["period-form","/api/periods"],["scope-form","/api/scopes"]]) {
    document.querySelector(`#${id}`).onsubmit = async event => {
      event.preventDefault();
      await api(path,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(Object.fromEntries(new FormData(event.target)))});
      showToast("Cadastro salvo."); renderScopes();
    };
  }
  document.queryForAll?.(".action-form");
  document.querySelectorAll(".action-form").forEach(form => form.onsubmit = async event => {
    event.preventDefault();
    const body = Object.fromEntries(new FormData(event.target));
    body.requires_measurement = formDataChecked(form, "requires_measurement");
    body.allow_na = formDataChecked(form, "allow_na");
    body.display_order = Number(body.display_order || 0);
    await api(`/api/scopes/${form.dataset.scope}/actions`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
    showToast("Ação adicionada."); renderScopes();
  });
  document.querySelectorAll(".action-edit-form").forEach(form => form.onsubmit = async event => {
    event.preventDefault();
    const body = Object.fromEntries(new FormData(event.target));
    body.requires_measurement = formDataChecked(form, "requires_measurement");
    body.allow_na = formDataChecked(form, "allow_na");
    body.display_order = Number(body.display_order || 0);
    body.active = Number(body.active || 0);
    await api(`/api/actions/${form.dataset.action}`,{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
    showToast("Ação atualizada."); renderScopes();
  });
  document.querySelectorAll(".action-status").forEach(button => button.onclick = async () => {
    await api(`/api/actions/${button.dataset.id}/status`,{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({active:Number(button.dataset.active)})});
    showToast(Number(button.dataset.active) ? "Ação ativada." : "Ação desativada."); renderScopes();
  });
  document.querySelectorAll(".action-delete").forEach(button => button.onclick = async () => {
    if (!confirm("Excluir esta ação do escopo?")) return;
    try {
      await api(`/api/actions/${button.dataset.id}`,{method:"DELETE"});
      showToast("Ação excluída."); renderScopes();
    } catch (error) { showToast(error.message, true); }
  });
  document.querySelectorAll(".clear-scope-actions").forEach(button => button.onclick = async () => {
    if (!confirm("Apagar todas as ações deste escopo?")) return;
    try {
      await api(`/api/scopes/${button.dataset.scope}/actions`,{method:"DELETE"});
      showToast("Todas as ações foram removidas."); renderScopes();
    } catch (error) { showToast(error.message, true); }
  });
}

async function renderPlans() {
  const [plans,installations,periods] = await Promise.all([api("/api/plans"),api("/api/installations"),api("/api/periods")]);
  app.innerHTML = `<div class="two-col">
    ${card("Novo plano", `<form id="plan-form" class="form-grid"><label>Instalação<select name="installation_id" required>${installations.map(i=>`<option value="${i.id}">${esc(i.client_name)} — ${esc(i.name)}</option>`).join("")}</select></label><label>Nome do plano<input name="name" required></label><label>Vigência inicial<input type="date" name="valid_from" required></label><label>Vigência final<input type="date" name="valid_until"></label><label>Data inicial do calendário<input type="date" name="initial_visit_date" required></label><div class="form-actions"><button class="btn" type="submit">Criar plano e calendário</button></div></form>`)}
    ${card("Planos", `<div class="table-wrap"><table><thead><tr><th>Plano</th><th>Cliente / instalação</th><th>Vigência</th><th>Status</th><th>Ações</th></tr></thead><tbody>${plans.map(p=>`<tr><td>${esc(p.name)}</td><td>${esc(p.client_name)} — ${esc(p.installation_name)}</td><td>${esc(p.valid_from)} a ${esc(p.valid_until||"indefinida")}</td><td><span class="badge ${p.active?"ok":"overdue"}">${p.active?"Ativo":"Inativo"}</span></td><td><button class="btn secondary view-plan" data-id="${p.id}">Vencimentos</button> <button class="btn secondary plan-status" data-id="${p.id}" data-active="${p.active?0:1}">${p.active?"Desativar":"Ativar"}</button> <button class="btn danger plan-delete" data-id="${p.id}">Excluir</button></td></tr>`).join("")||'<tr><td colspan="5">Nenhum plano criado.</td></tr>'}</tbody></table></div>`)}
  </div><div id="plan-details"></div>`;
  document.querySelector("#plan-form").onsubmit = async event => {
    event.preventDefault();
    await api("/api/plans",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(Object.fromEntries(new FormData(event.target)))});
    showToast("Plano criado."); renderPlans();
  };
  document.querySelectorAll(".view-plan").forEach(button => button.onclick = async () => {
    const tasks = await api(`/api/plans/${button.dataset.id}/tasks`);
    const today = new Date().toISOString().slice(0,10);
    document.querySelector("#plan-details").innerHTML = card("Calendário", `<div class="table-wrap"><table><thead><tr><th>Data</th><th>TAG</th><th>Tipo</th><th>Período</th><th>Status</th></tr></thead><tbody>${tasks.map(t=>`<tr><td>${esc(t.due_date)}</td><td>${esc(t.tag)}</td><td>${esc(t.equipment_type)}</td><td>${esc(t.period_name)}</td><td><span class="badge ${t.status==="pending"&&t.due_date<today?"overdue":""}">${t.status==="pending"&&(t.due_date<today)?"Atrasada":esc(t.status)}</span></td></tr>`).join("")||'<tr><td colspan="5">Nenhuma tarefa prevista.</td></tr>'}</tbody></table></div>`);
  });
  document.querySelectorAll(".plan-status").forEach(button => button.onclick = async () => {
    await api(`/api/plans/${button.dataset.id}/status`,{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({active:Number(button.dataset.active)})});
    showToast(Number(button.dataset.active)?"Plano ativado.":"Plano desativado."); renderPlans();
  });
  document.querySelectorAll(".plan-delete").forEach(button => button.onclick = async () => {
    if (!confirm("Excluir este plano?")) return;
    try {
      await api(`/api/plans/${button.dataset.id}`,{method:"DELETE"});
      showToast("Plano excluído."); renderPlans();
    } catch(error){ showToast(error.message,true); }
  });
}

async function renderVisits() {
  const [visits,installations,equipment,plans,users] = await Promise.all([api("/api/visits"),api("/api/installations"),api("/api/equipment"),api("/api/plans"),api("/api/users")]);
  app.innerHTML = `<div class="two-col">
    ${card("Nova visita", `<form id="visit-form" class="form-grid"><label>Plano<select name="plan_id"><option value="">Sem plano associado</option>${plans.map(p=>`<option value="${p.id}">${esc(p.name)}</option>`).join("")}</select></label><label>Instalação<select id="visit-installation" name="installation_id" required>${installations.map(i=>`<option value="${i.id}">${esc(i.client_name)} — ${esc(i.name)}</option>`).join("")}</select></label><label>Data da visita<input type="date" name="visit_date" value="${new Date().toISOString().slice(0,10)}" required></label><label>Técnico<select name="technician_id"><option value="">Não informado</option>${users.map(u=>`<option value="${u.id}">${esc(u.name)}</option>`).join("")}</select></label><label>Equipamentos atendidos<select id="visit-equipment" name="equipment_ids" multiple size="6"></select></label><label>Observações<textarea name="notes"></textarea></label><div class="form-actions"><button class="btn" type="submit">Abrir rascunho</button></div></form>`)}
    ${card("Visitas", `<div class="table-wrap"><table><thead><tr><th>Data</th><th>Cliente / instalação</th><th>Técnico</th><th>Status</th><th>Cadastro</th><th>Ações</th></tr></thead><tbody>${visits.map(v=>`<tr><td>${esc(v.visit_date)}</td><td>${esc(v.client_name)} — ${esc(v.installation_name)}</td><td>${esc(v.technician_name||"—")}</td><td><span class="badge">${esc(v.status)}</span></td><td><span class="badge ${v.active?"ok":"overdue"}">${v.active?"Ativa":"Inativa"}</span></td><td><button class="btn secondary open-visit" data-id="${v.id}">Preencher</button> <button class="btn secondary visit-status" data-id="${v.id}" data-active="${v.active?0:1}">${v.active?"Desativar":"Ativar"}</button> <button class="btn danger visit-delete" data-id="${v.id}">Excluir</button></td></tr>`).join("")||'<tr><td colspan="6">Nenhuma visita aberta.</td></tr>'}</tbody></table></div>`)}
  </div><div id="visit-details"></div>`;
  const installSelect = document.querySelector("#visit-installation");
  const equipmentSelect = document.querySelector("#visit-equipment");
  function loadEquipment() {
    const filtered = equipment.filter(e => String(e.installation_id)==String(installSelect.value));
    equipmentSelect.innerHTML = filtered.map(e=>`<option value="${e.id}">${esc(e.tag)} — ${esc(e.type_name)}</option>`).join("");
  }
  installSelect.onchange = loadEquipment; loadEquipment();
  document.querySelector("#visit-form").onsubmit = async event => {
    event.preventDefault();
    const formData = new FormData(event.target);
    const body = Object.fromEntries([...formData.entries()].filter(([key])=>key!=="equipment_ids"));
    body.equipment_ids = formData.getAll("equipment_ids").map(Number);
    await api("/api/visits",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
    showToast("Visita criada como rascunho."); renderVisits();
  };
  document.querySelectorAll(".open-visit").forEach(button => button.onclick=()=>openVisit(button.dataset.id));
  document.querySelectorAll(".visit-status").forEach(button => button.onclick = async () => {
    await api(`/api/visits/${button.dataset.id}/status`,{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({active:Number(button.dataset.active)})});
    showToast(Number(button.dataset.active)?"Visita ativada.":"Visita desativada."); renderVisits();
  });
  document.querySelectorAll(".visit-delete").forEach(button => button.onclick = async () => {
    if (!confirm("Excluir esta visita?")) return;
    try {
      await api(`/api/visits/${button.dataset.id}`,{method:"DELETE"});
      showToast("Visita excluída."); renderVisits();
    } catch(error){ showToast(error.message,true); }
  });
}

async function openVisit(id) {
  const data = await api(`/api/visits/${id}/applicable`);
  const container = document.querySelector("#visit-details");
  container.innerHTML = card("Checklist da visita", data.equipment.map(eq=>`<div class="checklist"><div class="checklist-header">${esc(eq.tag)} — ${esc(eq.type_name)} — ${esc(eq.environment||"Ambiente não informado")}</div>${eq.scopes.map(scope=>scope.actions.map(action=>`<div class="action-row" data-equipment="${eq.id}" data-action="${action.id}"><div><strong>${esc(action.category)} — ${esc(action.name)}</strong><br><small>${esc(action.instruction||"")}</small></div><select class="answer"><option value="">Não respondido</option><option value="yes">Sim</option><option value="no">Não</option>${action.allow_na?'<option value="na">N/A</option>':''}</select>${action.requires_measurement?`<input class="measurement" placeholder="${esc(action.measurement_unit||"Medição")}">`:'<input class="measurement" placeholder="Sem medição" disabled>'}<textarea class="observation" placeholder="Observação ou justificativa"></textarea></div>`).join("")).join("") || '<div class="action-row"><div>Nenhuma ação aplicável nesta data.</div></div>'}</div>`).join("")+`
    <form id="photo-form" class="form-grid"><label>Foto<input type="file" name="photo" accept="image/*" required></label><label>Equipamento<select name="equipment_id">${data.equipment.map(e=>`<option value="${e.id}">${esc(e.tag)}</option>`).join("")}</select></label><label>Legenda<input name="caption"></label><div class="form-actions"><button class="btn secondary" type="submit">Anexar foto</button></div></form>
    <div class="form-actions"><button id="save-responses" class="btn secondary">Salvar rascunho</button><button id="complete-visit" class="btn">Concluir visita</button></div>`);
  document.querySelector("#save-responses").onclick=async()=>{
    const responses=[...document.querySelectorAll(".action-row[data-action]")].map(row=>({equipment_id:Number(row.dataset.equipment),action_id:Number(row.dataset.action),answer:row.querySelector(".answer").value||null,measurement:row.querySelector(".measurement").value||null,observation:row.querySelector(".observation").value||null}));
    await api(`/api/visits/${id}/responses`,{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({responses})});
    showToast("Rascunho salvo.");
  };
  document.querySelector("#complete-visit").onclick=async()=>{
    await document.querySelector("#save-responses").click();
    try { await api(`/api/visits/${id}/complete`,{method:"POST"}); showToast("Visita concluída."); renderVisits(); } catch(error){ showToast(error.message,true); }
  };
  document.querySelector("#photo-form").onsubmit=async event=>{
    event.preventDefault();
    const formData=new FormData(event.target);
    await fetch(`/api/visits/${id}/photos`,{method:"POST",body:formData}).then(async r=>{const d=await r.json();if(!r.ok)throw new Error(d.error||"Erro ao anexar foto.");});
    showToast("Foto anexada."); openVisit(id);
  };
}

async function renderDocuments() {
  const [documents,plans,visits] = await Promise.all([api("/api/documents"),api("/api/plans"),api("/api/visits")]);
  app.innerHTML = `<div class="two-col">
    ${card("Emitir documento", `<form id="document-form" class="form-grid"><label>Tipo<select name="document_type"><option value="pmoc">PMOC</option><option value="maintenance_report">Relatório de manutenção</option></select></label><label>Plano<select name="pmoc_reference">${plans.map(p=>`<option value="${p.id}">${esc(p.name)}</option>`).join("")}</select></label><label>Visita concluída<select name="visit_reference">${visits.map(v=>`<option value="${v.id}">${esc(v.visit_date)} — ${esc(v.installation_name)}</option>`).join("")}</select></label><div class="form-actions"><button class="btn" type="submit">Emitir PDF</button></div></form>`)}
    ${card("Documentos emitidos", `<div class="table-wrap"><table><thead><tr><th>Tipo</th><th>Revisão</th><th>Emissão</th><th>Status</th><th>Ações</th></tr></thead><tbody>${documents.map(d=>`<tr><td>${d.document_type==="pmoc"?"PMOC":"Relatório"}</td><td>${d.revision}</td><td>${esc(d.emitted_at)}</td><td><span class="badge ${d.active?"ok":"overdue"}">${d.active?"Ativo":"Inativo"}</span></td><td>${d.active?`<a class="btn secondary" href="/api/documents/${d.id}/download">Baixar</a>`:""} <button class="btn secondary document-status" data-id="${d.id}" data-active="${d.active?0:1}">${d.active?"Desativar":"Ativar"}</button> <button class="btn danger document-delete" data-id="${d.id}">Excluir</button></td></tr>`).join("")||'<tr><td colspan="5">Nenhum documento emitido.</td></tr>'}</tbody></table></div>`)}
  </div>`;
  document.querySelector("#document-form").onsubmit=async event=>{
    event.preventDefault();
    const formData=new FormData(event.target);
    const type=formData.get("document_type");
    const body={document_type:type,reference_id:Number(type==="pmoc"?formData.get("pmoc_reference"):formData.get("visit_reference"))};
    await api("/api/documents/emit",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
    showToast("Documento emitido."); renderDocuments();
  };
  document.querySelectorAll(".document-status").forEach(button => button.onclick = async () => {
    await api(`/api/documents/${button.dataset.id}/status`,{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({active:Number(button.dataset.active)})});
    showToast(Number(button.dataset.active)?"Documento ativado.":"Documento desativado."); renderDocuments();
  });
  document.querySelectorAll(".document-delete").forEach(button => button.onclick = async () => {
    if (!confirm("Excluir definitivamente este documento e o PDF emitido?")) return;
    await api(`/api/documents/${button.dataset.id}`,{method:"DELETE"});
    showToast("Documento excluído."); renderDocuments();
  });
}

async function navigate(view) {
  pageTitle.textContent=titles[view]||view;
  document.querySelectorAll(".nav-link").forEach(button=>button.classList.toggle("active",button.dataset.view===view));
  document.querySelector(".sidebar").classList.remove("open");
  try {
    if(view==="dashboard")await renderDashboard();
    if(view==="maintainer")await renderMaintainer();
    if(view==="users")await renderUsers();
    if(view==="clients")await renderClients();
    if(view==="equipment")await renderEquipment();
    if(view==="scopes")await renderScopes();
    if(view==="plans")await renderPlans();
    if(view==="visits")await renderVisits();
    if(view==="documents")await renderDocuments();
  } catch(error){ app.innerHTML=card("Erro",esc(error.message)); showToast(error.message,true); }
}

document.querySelectorAll(".nav-link").forEach(button=>button.onclick=()=>navigate(button.dataset.view));
document.querySelector("#menu-button").onclick=()=>document.querySelector(".sidebar").classList.toggle("open");
navigate("dashboard");
